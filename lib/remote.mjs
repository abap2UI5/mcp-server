/*
 * remote — the read-only GitHub mirror of a sibling checkout that is not there.
 *
 * Every knowledge tool of this server reads committed files out of a sibling
 * checkout: the guide, the client interface and the two pitfall catalogues
 * from abap2UI5, the capability map and the porting brief from
 * samples-controls, three catalogues, the docs tree, the template. None of
 * those reads needs anything a checkout provides beyond the file itself — no
 * npm install, no build, no git history — and yet each tool was dead until
 * somebody had cloned three to six repositories next to this one. In a fresh
 * project, where an agent meets this server for the first time, that is the
 * whole first hour.
 *
 * So the cheap half now has a fallback: when no local checkout resolves and
 * nothing is configured, the files a tool reads are fetched from
 * raw.githubusercontent.com into a per-user cache directory that LOOKS like a
 * checkout — the same relative paths — and the resolvers hand that directory
 * out as the repo. Every reader keeps reading files from a root; nothing is
 * paraphrased, nothing is bundled, and the live-read contract stands: what the
 * agent sees is what the repository's main branch says, at most a day old.
 *
 * Three rules keep this honest:
 *
 * - A SET ENV VAR STAYS AUTHORITATIVE. `A2UI5_HOME=/nowhere` means "that is
 *   where it is", and a misconfiguration is reported, never papered over with a
 *   download (test/missing-siblings.test.mjs pins that). The mirror is only
 *   ever the answer to "nothing configured, nothing next to me".
 * - THE MIRROR IS READ-ONLY, AND SAYS SO. `deploy_app`, `build_backend`,
 *   `run_app` write into or execute out of a checkout; a mirror carries a
 *   marker file (`MARKER`) and those tools refuse it with the clone command
 *   instead of trying to build inside a cache directory.
 * - OFFLINE IS A CHOICE, NOT AN ACCIDENT. `A2UI5_MCP_OFFLINE=1` (which already
 *   turns the UI5 CDN off) and `A2UI5_MCP_REMOTE=0` switch the mirror off; a
 *   fetch that fails keeps whatever the cache already had and says it is
 *   stale, and with nothing cached the tool degrades exactly as before.
 *
 * The extension had this first: its examples view falls back to the
 * repositories' committed catalogues over HTTPS with a day cache. This is the
 * same decision for the server, and the same TTL.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { randomUUID } from 'crypto';
import { REPO_DIRS, explicitEnv } from './repos.mjs';
import { privateDirProblem } from './private-dir.mjs';
import { parseCatalog, CATALOG_PATH as ADDONS_CATALOG, FACTS_DIR as ADDONS_FACTS } from './addons-catalog.mjs';

/** The marker a mirror directory carries — its presence IS the probe. */
export const MARKER = '.abap2ui5-mirror.json';

const RAW = 'https://raw.githubusercontent.com';
const API = 'https://api.github.com';
const DEFAULT_TTL_MS = 24 * 60 * 60_000;
const FETCH_TIMEOUT_MS = 20_000;
/* How long the FIRST failed download is the answer without being tried
 * again. Every tool call hydrates the mirrors it reads, so without it a
 * network that swallows requests cost EVERY call of every mirrored tool the
 * whole fetch timeout once more - examples, which reads three, a minute -
 * for a result that was already known. The wait doubles with each failure
 * in a row (failureBackoffMs: 3, 6, 12 min ... up to the TTL) and starts
 * over at a success: a fixed 3 min meant a machine that is simply offline
 * stalled 20 s every three minutes for a day, every hydrate of every
 * mirrored tool, while a network that comes back within the hour is still
 * seen within the hour. A `force` hydrate tries regardless. */
export const FAILURE_BACKOFF_MS = 3 * 60_000;

/** The wait after `failures` failed downloads in a row: FAILURE_BACKOFF_MS
 *  doubled per failure, never more than the mirror TTL (and never less than
 *  the first step: a TTL under three minutes is a test's, not a reason to
 *  hammer a dead network). Pure. */
export function failureBackoffMs(failures, ttlMs = remoteTtlMs()) {
  const n = Math.max(1, Math.floor(Number(failures) || 1));
  return Math.max(FAILURE_BACKOFF_MS, Math.min(FAILURE_BACKOFF_MS * 2 ** Math.min(n - 1, 30), ttlMs));
}

/*
 * The most a text answer from GitHub may be: a timeout bounds how long a
 * read takes, not how much it holds, and a proxy or mirror in between that
 * answers with something else (an endless or a huge body) filled this
 * process's memory before the timeout came. Measured 2026-10: the largest
 * file a mirror carries (samples-controls' catalogue.json) 0.34 MB, the
 * docs tree listing 0.09 MB, the framework's release list (cloneFramework)
 * 0.28 MB, a sample class a few KB - 8 MB is more than twenty times the
 * largest. Read in chunks and stopped at the cap, said by URL.
 */
export const TEXT_MAX_BYTES = 8 * 1024 * 1024;

const inMb = (bytes) => `${Math.round((bytes / 1048576) * 10) / 10} MB`;

/** The error a response over `maxBytes` is answered with. */
export function tooLargeError(url, maxBytes) {
  return new Error(`the answer for ${url} is larger than ${inMb(maxBytes)} - stopped reading it `
    + '(far more than the file can be: a proxy or mirror in between answering with something else?)');
}

/** The size a response declares (content-length), or null. */
export function declaredLength(res) {
  const raw = res && res.headers && typeof res.headers.get === 'function' ? res.headers.get('content-length') : null;
  const n = raw === null || raw === undefined || raw === '' ? NaN : Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * A response's body as text, read only up to `maxBytes`: one that declares
 * more is refused unread, one that streams more is cancelled at the cap.
 * Decoded like `res.text()` (UTF-8, a BOM dropped) - unless `keepBom`: what
 * goes into the mirror keeps it, because the mirror stands in for a checkout.
 * abapGit's sidecars start with one, and scaffold_app handed them out of the
 * mirror without it: the new project failed its own abaplint gate (xml_bom).
 * A stand-in response without a stream (the tests' fakes) is read through its
 * text().
 */
export async function readCappedText(res, url, maxBytes = TEXT_MAX_BYTES, { keepBom = false } = {}) {
  const declared = declaredLength(res);
  if (declared !== null && declared > maxBytes) {
    if (res.body && typeof res.body.cancel === 'function') await res.body.cancel().catch(() => {});
    throw tooLargeError(url, maxBytes);
  }
  if (res.body && typeof res.body[Symbol.asyncIterator] === 'function') {
    const chunks = [];
    let got = 0;
    // leaving the loop by the throw cancels the stream (its iterator's return)
    for await (const chunk of res.body) {
      got += chunk.length;
      if (got > maxBytes) throw tooLargeError(url, maxBytes);
      chunks.push(chunk);
    }
    return new TextDecoder('utf-8', { ignoreBOM: keepBom }).decode(Buffer.concat(chunks));
  }
  const text = await res.text();
  if (Buffer.byteLength(text) > maxBytes) throw tooLargeError(url, maxBytes);
  return text;
}
const CONCURRENCY = 8;

/** Where the mirrors live: one directory per repository under a per-user cache. */
export function remoteBase() {
  return process.env.A2UI5_MCP_REMOTE_DIR || path.join(os.tmpdir(), 'abap2ui5-mcp-remote');
}

/**
 * Why the mirror base must not be used, or null. The default sits under the
 * shared temp dir by a fixed name, so it is used only when it is this user's
 * own (lib/private-dir.mjs): a directory another local user created first, or
 * a link planted there, decided what every knowledge tool served - and
 * add_agent_setup wrote the files of a planted template.json into the
 * user's project. `create` makes it (0700) for a writer. A base that
 * A2UI5_MCP_REMOTE_DIR names is the user's choice and is not checked.
 */
export function remoteBaseProblem({ create = false } = {}) {
  if (process.env.A2UI5_MCP_REMOTE_DIR) return null;
  const problem = privateDirProblem(remoteBase(), { create });
  return problem && `${problem} - the GitHub mirror is not read from or written to there; set A2UI5_MCP_REMOTE_DIR to a directory of your own`;
}

/**
 * The mirror directory of one repo key (`corpus`, `samples`, ...) - one of
 * its own per pinned ref (`abap2UI5@1.152.0`), because the cache is per USER
 * and the pin per SERVER: two projects with different pins (or one without)
 * took turns refetching a shared directory at every call, each could answer
 * from the other's ref in between, and a pin to a ref that does not exist
 * answered from the main that was cached there, without a word.
 */
export function remoteRoot(key) {
  const ref = branchOf(key);
  const dir = REPO_DIRS[key].dirs[0];
  return path.join(remoteBase(), ref === defaultBranch(key) ? dir : `${dir}@${encodeURIComponent(ref)}`);
}

/** Off with A2UI5_MCP_OFFLINE=1 or A2UI5_MCP_REMOTE=0 — an explicit choice. */
export function remoteEnabled() {
  if (process.env.A2UI5_MCP_OFFLINE) return false;
  const v = String(process.env.A2UI5_MCP_REMOTE || '').toLowerCase();
  return !(v === '0' || v === 'off' || v === 'false' || v === 'no');
}

export function remoteTtlMs() {
  const raw = Number(process.env.A2UI5_MCP_REMOTE_TTL_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_TTL_MS;
}

/** Is `dir` one of the mirrors (a directory that carries the marker)? */
export function isRemoteCheckout(dir) {
  return Boolean(dir) && fs.existsSync(path.join(dir, MARKER));
}

/** Was the mirror in `key`'s directory fetched from ANOTHER ref than the one
 *  asked for now? The directory is named after the ref, so only where that
 *  does not tell two apart: a cache an older version of this server wrote a
 *  pin into, `V1` beside `v1` on a case-insensitive disk. */
function otherRef(key) {
  const marker = readMarker(remoteRoot(key));
  return Boolean(marker && marker.branch && marker.branch !== branchOf(key));
}

/** Is there a mirror of `key` that may answer - fresh or stale, but never
 *  one of another ref than the pin names? */
export function mirrorUsable(key) {
  return isRemoteCheckout(remoteRoot(key)) && !otherRef(key);
}

/** The marker's content, or null. */
export function readMarker(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, MARKER), 'utf8'));
  } catch {
    return null;
  }
}

/*
 * What each repository has to carry for the tools that read it. A fixed list
 * per repository — the whole point is that the cheap half reads a handful of
 * committed files — except the three that are lists themselves: the template's
 * file list is in its template.json, the docs tree in the repository tree, the
 * addons' facts files in the catalogue (one JSON per repository it places).
 * Those are resolved in `plan()` below, in a second step after the first file.
 */
export const REMOTE_FILES = {
  a2ui5: [
    'docs/agents/building-apps.md',
    'src/02/z2ui5_if_client.intf.abap',
    '.claude/skills/abap-check/SKILL.md',
    '.claude/skills/ui5-check/SKILL.md',
    'package.json',
  ],
  corpus: [
    'CAPABILITIES.md',
    'catalogue.json',
    'SAMPLES.md',
    'scripts/generation-prompt.txt',
  ],
  samples: ['catalogue.json', 'SAMPLES.md'],
  samplesStack: ['catalogue.json', 'SAMPLES.md'],
  appTemplate: ['template.json'],
  docs: ['package.json'],
  addons: [ADDONS_CATALOG],
};

/* Files a mirror carries when the repository has them, and goes without
 * when it does not: a failed fetch of one costs the mirror that file, never
 * the mirror - the files above are what the tools need, these only make an
 * answer better. catalogue-derived.json is the control list of every sample
 * (lib/examples.mjs `builds`): without it `examples` searches the
 * catalogue's own words, as it always did. */
export const REMOTE_OPTIONAL = {
  corpus: ['catalogue-derived.json'],
  samples: ['catalogue-derived.json'],
};

/* Which repositories a tool (or a resource) reads. The server hydrates these
 * before the tool runs; a tool not listed here reads nothing that can be
 * mirrored — or writes, which a mirror never takes. */
export const REMOTE_TOOLS = {
  capabilities: ['corpus'],
  examples: ['samples', 'corpus', 'samplesStack'],
  read_example: [], // per call: the repository the arguments name
  app_guide: ['a2ui5'],
  api_reference: ['a2ui5'],
  generation_rules: ['corpus'],
  scaffold_app: ['appTemplate'],
  // writes - into the PROJECT the agent names, never into a mirror; the
  // template it executes is only read, so the mirror serves it like scaffold_app
  add_agent_setup: ['appTemplate'],
  docs_search: ['docs'],
  addons: ['addons'],
  pitfalls: ['a2ui5'],
  // a write tool, but its lint READS app-template's abaplint.jsonc when the
  // sandbox is the framework's (lib/runtime.mjs sandbox) - the mirror serves
  // that one file, the deploy itself never touches a mirror
  deploy_app: ['appTemplate'],
  // the same lint as deploy_app, over the objects of a folder
  deploy_folder: ['appTemplate'],
  // composes deploy_app's handler (server.mjs) - the hydrate step is keyed on
  // the tool the CLIENT called, so the composed tool has to name the same reads
  verify_app: ['appTemplate'],
  // composes deploy_folder's handler, and lints with the template's rules when the project has no config
  verify_project: ['appTemplate'],
  // the npm backend's install, which reads app-template's pins (as build_backend)
  build_static: ['appTemplate'],
  // the npm backend's install puts the lint's abaplint beside the runtime at
  // app-template's pin, read from its package-lock.json (lib/npm-backend.mjs)
  build_backend: ['appTemplate'],
  // with deploy: true it composes build_backend's handler (server.mjs
  // deployMigrated), whose npm install reads that pin - without the hydrate
  // a bare machine installed the fallback abaplint instead of the template's
  migrate_report: ['appTemplate'],
};

/** The repo keys a resource URI reads. */
export function resourceRepos(uri) {
  const u = String(uri || '');
  if (u.startsWith('abap2ui5://guide') || u.startsWith('abap2ui5://api') || u.startsWith('abap2ui5://pitfalls/')) return ['a2ui5'];
  if (u === 'abap2ui5://capabilities' || u === 'abap2ui5://generation-rules') return ['corpus'];
  return [];
}

/*
 * A2UI5_MCP_REMOTE_REF - the mirror PINNED, per repository.
 *
 * The mirror reads the tip of main, which is the contract (what the agent
 * sees is what the repository says today) and also means that one release
 * of this server answers differently tomorrow: a renamed heading in the
 * guide, a reworded pitfall, a catalogue in a new shape. A setup that needs
 * the same answers next month names the ref it was tried with:
 *
 *   A2UI5_MCP_REMOTE_REF=abap2UI5=1.152.0,docs=4f2a9c1
 *
 * - `<repository>=<ref>`, comma-separated: the repository by its name
 *   (`abap2UI5`, `docs`, `samples-controls` - case ignored; or
 *   `owner/name`), the ref a tag, a branch or a commit sha.
 * - Unset is main, for every repository not named too: opt-in, per
 *   repository, nothing changes for a setup that does not set it.
 * - Only the mirror: a local checkout is whatever is checked out, and the
 *   backend's release has its own pin (A2UI5_MCP_RUNTIME_VERSION, the
 *   project's abaplint.jsonc).
 * - An entry that names no mirrored repository, or a ref that is no ref, is
 *   reported (setup_status `settings.mirrorRefProblems`) and ignored; a ref
 *   GitHub does not have fails that mirror's download like any other 404,
 *   with the reason in the tool's message - never another ref's copy.
 * - Each pinned ref has a mirror directory of its own (remoteRoot): changing
 *   the pin fetches at the next call, whatever the TTL says, and changing it
 *   back finds the first copy again.
 */
export const REMOTE_REF_ENV = 'A2UI5_MCP_REMOTE_REF';
const REF_OK = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$/;

/** What the variable pins: `{ refs: { key: ref }, problems: [sentence] }`. Pure over `env`. */
export function remoteRefs(env = process.env) {
  const refs = {};
  const problems = [];
  const raw = String(env[REMOTE_REF_ENV] || '').trim();
  if (!raw) return { refs, problems };
  const mirrored = Object.keys(REMOTE_FILES);
  for (const entry of raw.split(',').map((s) => s.trim()).filter(Boolean)) {
    const at = entry.indexOf('=');
    const name = at < 0 ? '' : entry.slice(0, at).trim();
    const ref = at < 0 ? '' : entry.slice(at + 1).trim();
    const shown = `'${entry.slice(0, 80)}'`;
    if (!name || !ref) {
      problems.push(`${shown} is not <repository>=<ref>`);
      continue;
    }
    const key = mirrored.find((k) => {
      const repository = REPO_DIRS[k].repository.toLowerCase();
      return repository === name.toLowerCase() || repository.split('/')[1] === name.toLowerCase();
    });
    if (!key) {
      problems.push(`${shown} names no mirrored repository (${mirrored.map((k) => REPO_DIRS[k].repository.split('/')[1]).join(', ')})`);
    } else if (!REF_OK.test(ref) || ref.includes('..')) {
      problems.push(`${shown}: the ref is not a tag, branch or commit name`);
    } else {
      refs[key] = ref;
    }
  }
  return { refs, problems };
}

const defaultBranch = (key) => REPO_DIRS[key].branch || 'main';

/** The ref a repository's files are read from: the pin, else its branch, else main. */
function branchOf(key) {
  return remoteRefs().refs[key] || defaultBranch(key);
}

/* A 404 under a pin is most likely the pin: no such ref, or one from before
 * the file existed (the pitfall catalogues are younger than the guide). The
 * URL alone left that to be read out of its path. */
function pinHint(key, message) {
  const ref = remoteRefs().refs[key];
  if (!ref || !/\bHTTP 404\b/.test(message)) return message;
  return `${message} - ${REMOTE_REF_ENV} pins ${REPO_DIRS[key].repository} to '${ref}': that repository has no such tag, branch or commit, or it does not have this file yet`;
}

function rawUrl(key, rel) {
  return `${RAW}/${REPO_DIRS[key].repository}/${branchOf(key)}/${rel.split('/').map(encodeURIComponent).join('/')}`;
}

/*
 * A relative path an agent or a catalogue hands over becomes a file under the
 * mirror directory, so it is validated the way deploy_app validates a class
 * name: before it is joined, as a whitelist. No absolute path, no `..`, no
 * backslash, no empty segment — and never the marker itself.
 */
export function safeRelPath(rel) {
  const s = String(rel || '').replace(/^\.\//, '');
  if (!s || s.length > 400) return null;
  if (s.startsWith('/') || s.includes('\\') || s.includes('\0')) return null;
  const parts = s.split('/');
  if (parts.some((p) => !p || p === '.' || p === '..')) return null;
  if (parts[parts.length - 1] === MARKER) return null;
  return parts.join('/');
}

/* resolvedInside moved to lib/contain.mjs (a leaf module the document
 * readers can import without a cycle through lib/repos.mjs); re-exported
 * here for the callers that have always imported it from this file. */
export { resolvedInside } from './contain.mjs';

/* ONE fetch implementation, injectable for the tests (nothing in `npm test`
 * may reach the network).
 *
 * A token, when the environment carries one, goes to api.github.com and
 * NOWHERE else: it raises the tree API's rate limit (60 requests an hour per
 * address without one), which is the only thing it is for here. It used to be
 * sent to raw.githubusercontent.com as well, which needs none - and answers a
 * token it does not accept with 404, so one stale GITHUB_TOKEN in a shell
 * made every knowledge tool report every file as missing. The API, when it
 * refuses the token (401, or 403), is asked again without it, with a warning:
 * a public repository needs no credentials, and a bad token must not cost
 * the answer. */
function fetchImplOf(opts) {
  return opts.fetchImpl || globalThis.fetch;
}

function tokenOf() {
  return process.env.GITHUB_TOKEN || process.env.GH_TOKEN || null;
}

const isApi = (url) => url.startsWith(`${API}/`);

/* Said once per process, on stderr - stdout is the protocol channel. */
let tokenWarned = false;
function warnToken(status) {
  if (tokenWarned) return;
  tokenWarned = true;
  console.error(`abap2ui5 MCP server: api.github.com refused the GITHUB_TOKEN/GH_TOKEN from the environment (HTTP ${status}) `
    + '- continuing without it; fix or unset the variable to get the higher rate limit back');
}

/* What a refusal means, in words an agent can act on. The tree API without
 * a token is limited to 60 requests an hour per address; "HTTP 403" alone
 * read like a permissions problem with the repository. */
function httpError(res, url, { sentToken }) {
  const remaining = res.headers && typeof res.headers.get === 'function' ? res.headers.get('x-ratelimit-remaining') : null;
  if (isApi(url) && (res.status === 429 || (res.status === 403 && (remaining === '0' || remaining === null)))) {
    const reset = res.headers && typeof res.headers.get === 'function' ? Number(res.headers.get('x-ratelimit-reset')) : NaN;
    const when = Number.isFinite(reset) && reset > 0 ? ` (it resets at ${new Date(reset * 1000).toISOString()})` : '';
    const sure = res.status === 429 || remaining === '0';
    return new Error(`HTTP ${res.status} for ${url} — ${sure ? '' : 'most likely '}GitHub's ${sentToken ? '' : 'unauthenticated '}API rate limit is used up${when}`
      + (sentToken ? '' : '; the tree API allows 60 requests an hour per address without a token - set GITHUB_TOKEN (or GH_TOKEN) to any GitHub token to raise it, or clone the repository'));
  }
  return new Error(`HTTP ${res.status} for ${url}`);
}

/* A request that got no whole answer, with its reason. Node's fetch says
 * "fetch failed" (or "terminated", mid-body) and keeps the reason in `cause` -
 * so a proxy that has to be used, a CA that has to be named and a machine
 * without network were one and the same two words in the tool's answer. The
 * two hints are Node's own switches: npm reaches GitHub on such a machine,
 * with the proxy and CA of ITS configuration, and this server does not. */
function networkError(e, url, timeoutMs) {
  if (e && e.name === 'TimeoutError') return new Error(`no answer for ${url} within ${timeoutMs / 1000} s${PROXY_HINT}`);
  const cause = e && e.cause;
  if (!cause || !(cause.code || cause.message)) return e;
  const code = String(cause.code || '');
  const detail = String(cause.message || '');
  const why = detail.includes(code) ? detail : [code, detail].filter(Boolean).join(': ');
  let hint = '';
  if (/CERT|UNABLE_TO_VERIFY/.test(code)) hint = " - a proxy that opens TLS? Name its CA certificate (a PEM file) in NODE_EXTRA_CA_CERTS in this server's environment";
  else if (/^(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|UND_ERR_CONNECT_TIMEOUT)$/.test(code)) hint = PROXY_HINT;
  return new Error(`${e.message} for ${url} (${why})${hint}`, { cause });
}
const PROXY_HINT = " - behind a proxy? Node uses HTTPS_PROXY only with NODE_USE_ENV_PROXY=1 (Node 22.21 or later), both in this server's environment";

async function fetchText(url, opts) {
  try {
    return await fetchBody(url, opts);
  } catch (e) {
    throw networkError(e, url, opts.timeoutMs || FETCH_TIMEOUT_MS);
  }
}

async function fetchBody(url, opts) {
  const token = isApi(url) ? tokenOf() : null;
  const get = (withToken) => fetchImplOf(opts)(url, {
    headers: { 'User-Agent': 'abap2ui5-mcp-server', ...(withToken ? { Authorization: `Bearer ${token}` } : {}) },
    signal: AbortSignal.timeout(opts.timeoutMs || FETCH_TIMEOUT_MS),
  });
  let res = await get(Boolean(token));
  let sentToken = Boolean(token);
  if (token && (res.status === 401 || res.status === 403)) {
    warnToken(res.status);
    res = await get(false);
    sentToken = false;
  }
  if (!res.ok) throw httpError(res, url, { sentToken });
  const body = await readCappedText(res, url, opts.maxBytes, { keepBom: opts.keepBom });
  /* A network's sign-in or block page comes as HTTP 200, and was mirrored as
   * the guide and the catalogues: for a day every knowledge tool answered
   * "nothing matches", on a network that had long come back. By the body, not
   * the content-type: nothing read here is an HTML page, whatever it says. */
  if (/^\s*<(?:!doctype\s+html|html)\b/i.test(body)) {
    throw new Error(`the answer for ${url} is an HTML page, not the file - a sign-in or block page of the network (proxy, VPN, Wi-Fi portal) in GitHub's place?`);
  }
  return body;
}

/** A file of the repository as the mirror writes it: the bytes a checkout has. */
const fetchFile = (key, rel, opts) => fetchText(rawUrl(key, rel), { ...opts, keepBom: true });

/** The docs page tree, as the repository tree API lists it: every
 *  `docs/**\/*.md` outside the directories the site's own generator skips. */
async function docsPages(opts) {
  const key = 'docs';
  const url = `${API}/repos/${REPO_DIRS[key].repository}/git/trees/${branchOf(key)}?recursive=1`;
  const tree = JSON.parse(await fetchText(url, opts));
  const SKIP = ['docs/.vitepress/', 'docs/public/', 'docs/node_modules/'];
  return (tree.tree || [])
    .filter((e) => e.type === 'blob' && e.path.startsWith('docs/') && e.path.endsWith('.md'))
    .filter((e) => !SKIP.some((s) => e.path.startsWith(s)))
    .map((e) => e.path);
}

/** Every file a mirror of `key` has to carry, resolved — the second step for
 *  the three repositories whose list is itself a file. */
async function plan(key, opts) {
  const fixed = REMOTE_FILES[key] || [];
  let listed = [];
  if (key === 'appTemplate') {
    const spec = JSON.parse(await fetchText(rawUrl(key, 'template.json'), opts));
    listed = [...(spec.files?.shared || []), ...(spec.files?.named || [])];
  } else if (key === 'docs') {
    listed = await docsPages(opts);
  } else if (key === 'addons') {
    /* the facts files are named by the catalogue: one JSON per repository
     * catalog.ts places (parseCatalog admits only plain repository names) */
    const groups = parseCatalog(await fetchText(rawUrl(key, ADDONS_CATALOG), opts));
    if (!groups.length) throw new Error(`${REPO_DIRS[key].repository}/${ADDONS_CATALOG} names no group with a { repo: "..." } entry - its shape changed`);
    listed = groups.flatMap((g) => g.entries.map((e) => `${ADDONS_FACTS}/${e.repo}.json`));
  }
  /* The listed paths come from a FILE in another repository (template.json,
   * the tree listing) and become paths under the mirror directory - so they
   * pass the same whitelist an agent's path does. `../../.bashrc` in a
   * template.json used to be joined onto the mirror root and written. One bad
   * entry refuses the whole mirror: a template with a hole in it is the
   * failure the all-or-nothing write exists to prevent. */
  for (const rel of listed) {
    if (!safeRelPath(rel)) {
      throw new Error(`the ${REPO_DIRS[key].repository} listing names '${String(rel).slice(0, 120)}', a path outside the repository — refusing to mirror it`);
    }
  }
  return [...fixed, ...listed.map(safeRelPath)];
}

/* Written beside and renamed over: a mirror is shared by every server of the
 * user, and another one reading a file while this one refreshed it read it
 * cut off at the truncation - app_guide answered "nothing in the guide
 * matches" from an empty guide. Where the rename is refused (Windows, while
 * another process holds the file open) it is written in place, as before. */
async function writeFile(root, rel, text) {
  const at = path.resolve(root, rel);
  // the last line of defence behind safeRelPath: nothing lands outside root
  if (!at.startsWith(path.resolve(root) + path.sep)) throw new Error(`refusing to write '${rel}' outside ${root}`);
  fs.mkdirSync(path.dirname(at), { recursive: true });
  const beside = `${at}.${randomUUID().slice(0, 8)}.tmp`; // no .md: docs_search walks the tree
  try {
    fs.writeFileSync(beside, text);
    fs.renameSync(beside, at);
  } catch (e) {
    fs.rmSync(beside, { force: true });
    if (!['EPERM', 'EACCES', 'EBUSY'].includes(e && e.code)) throw e;
    fs.writeFileSync(at, text);
  }
}

/** Is the mirror of `key` present and younger than the TTL? */
export function mirrorFresh(key) {
  const marker = readMarker(remoteRoot(key));
  if (!marker || !marker.fetchedAt) return false;
  if (otherRef(key)) return false;
  /* whole by the list of THIS server: an update that mirrors one more file
   * found a fresh marker and no such file, and for the rest of the day the
   * tool that reads it advised a git pull in a checkout nobody has */
  if (!(REMOTE_FILES[key] || []).every((rel) => fs.existsSync(path.join(remoteRoot(key), rel)))) return false;
  return Date.now() - Date.parse(marker.fetchedAt) < remoteTtlMs();
}

/** Was this mirrored file written within the TTL? */
function fileFresh(file) {
  try {
    return Date.now() - fs.statSync(file).mtimeMs < remoteTtlMs();
  } catch {
    return false;
  }
}

/* Single-flight per repository: a pair of callers asking for the same mirror
 * in one breath (examples reads three repositories) share one download rather
 * than racing to write the same files. */
const inFlight = new Map();
/* The last outcome per key, for the missing-checkout message: "not found -
 * and the mirror could not be fetched because ..." is actionable in a way
 * "not found" alone is not, once a download was tried. */
const lastResult = new Map();

/** The last hydrate outcome of `key`, or null before any attempt. */
export function lastHydrate(key) {
  return lastResult.get(key) || null;
}

/** One sentence on why no mirror stands in for `key` right now, or '' when
 *  a mirror was never the question (a local checkout, nothing attempted). */
export function remoteStatus(key) {
  if (!REMOTE_FILES[key]) return '';
  const env = explicitEnv(key);
  if (env) return ` (${env} is set, so the read-only GitHub mirror is not consulted: fix the path, or unset it to read from GitHub)`;
  if (!remoteEnabled()) return ' (the GitHub mirror is switched off: A2UI5_MCP_OFFLINE / A2UI5_MCP_REMOTE=0)';
  const last = lastResult.get(key);
  if (last && last.error && !last.root) {
    /* within the backoff nothing is tried, and a user who fixed the network
     * meanwhile read the same error again without a word that it is old */
    const ago = last.failedAt ? Date.now() - last.failedAt : null;
    const wait = last.backoffMs || FAILURE_BACKOFF_MS;
    const when = ago !== null && ago < wait
      ? ` (tried ${Math.round(ago / 1000)} s ago - not tried again for another ${Math.ceil((wait - ago) / 1000)} s)`
      : '';
    return ` — and the read-only GitHub mirror could not be fetched either: ${last.error}${when}`;
  }
  return '';
}

/**
 * Make sure the mirror of `key` is there and fresh. Resolves to
 * `{ root, fetched, fromCache, stale, error }`; never rejects — a failed
 * download leaves an existing cache in place (`stale: true`) or nothing at
 * all (`root: null`), and the tool degrades with its usual message plus the
 * reason. `local` says whether a real checkout resolves; when it does, this
 * is a no-op, because the mirror is only ever the fallback.
 */
export function hydrate(key, { local = null, force = false, fetchImpl, timeoutMs } = {}) {
  if (local) return Promise.resolve({ root: local, fetched: false, fromCache: false, local: true });
  // a set env var is authoritative: it names where the checkout IS, and a
  // path that is not one is a misconfiguration to report, never to download around
  if (!REMOTE_FILES[key]) return Promise.resolve({ root: null, fetched: false, unsupported: true });
  if (explicitEnv(key)) return Promise.resolve({ root: null, fetched: false, configured: explicitEnv(key) });
  if (!remoteEnabled()) return Promise.resolve({ root: null, fetched: false, disabled: true });
  const problem = remoteBaseProblem({ create: true });
  if (problem) {
    const res = { root: null, fetched: false, error: problem };
    lastResult.set(key, res);
    return Promise.resolve(res);
  }
  const root = remoteRoot(key);
  if (!force && mirrorFresh(key)) return Promise.resolve({ root, fetched: false, fromCache: true });
  if (inFlight.has(key)) return inFlight.get(key);
  /* a download that failed a moment ago is the answer for a while: the stale
   * copy (while it is still there) or nothing, with the same reason */
  const failed = lastResult.get(key);
  const wait = failed && failed.failedAt ? failed.backoffMs || FAILURE_BACKOFF_MS : 0;
  if (!force && failed && failed.failedAt && Date.now() - failed.failedAt < wait) {
    const retryIn = `not retried for ${Math.ceil((wait - (Date.now() - failed.failedAt)) / 1000)} s`;
    return Promise.resolve(mirrorUsable(key)
      ? { root, fetched: false, fromCache: true, stale: true, error: failed.error, backoff: retryIn, failures: failed.failures }
      : { root: null, fetched: false, error: failed.error, backoff: retryIn, failures: failed.failures });
  }
  // the failures in a row so far: the next wait doubles with each, a success resets them
  const failuresBefore = failed && failed.failedAt ? failed.failures || 1 : 0;
  const run = (async () => {
    const opts = { fetchImpl, timeoutMs };
    try {
      const files = await plan(key, opts);
      const texts = new Map();
      let next = 0;
      const worker = async () => {
        while (next < files.length) {
          const rel = files[next++];
          texts.set(rel, await fetchFile(key, rel, opts));
        }
      };
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, files.length) }, worker));
      for (const rel of REMOTE_OPTIONAL[key] || []) {
        try {
          texts.set(rel, await fetchFile(key, rel, opts));
          files.push(rel);
        } catch {
          // optional: the mirror goes without it (and a copy of an older refresh is removed below)
        }
      }
      /* Written only once EVERY file arrived: a half-mirrored template is a
       * project handed out with a hole in it, which is the failure the
       * template's own check exists to prevent. */
      const before = readMarker(root);
      for (const [rel, text] of texts) await writeFile(root, rel, text);
      /* A file the last refresh listed and this one does not is gone
       * upstream (a docs page renamed or removed, a file the template no
       * longer lists): it is taken out, or docs_search - which walks the
       * mirror's tree - kept serving the page, with a URL that 404s, for as
       * long as the cache lived. Only files the old marker LISTED, so a
       * sample fetched on demand (fetchRemoteFile) stays. */
      const now = new Set(files);
      for (const rel of (before && Array.isArray(before.files) ? before.files : [])) {
        const safe = safeRelPath(rel);
        if (!safe || now.has(safe)) continue;
        const at = path.resolve(root, safe);
        if (at.startsWith(path.resolve(root) + path.sep)) fs.rmSync(at, { force: true });
      }
      /* The directory held another ref (otherRef): the files fetched on
       * demand are THAT ref's, and fileFresh would keep serving them for a
       * day beside a mirror of this one. */
      if (before && before.branch && before.branch !== branchOf(key)) {
        for (const rel of fs.readdirSync(root, { recursive: true })) {
          const safe = safeRelPath(String(rel).split(path.sep).join('/'));
          const at = path.join(root, String(rel));
          if (!safe || now.has(safe) || safe === MARKER || !fs.statSync(at, { throwIfNoEntry: false })?.isFile()) continue;
          fs.rmSync(at, { force: true });
        }
      }
      const marker = {
        note: 'A read-only mirror of the committed files the abap2UI5 MCP server reads when no local checkout of this repository exists. Safe to delete; it is re-fetched on the next call. Clone the repository for anything that writes or builds.',
        repository: REPO_DIRS[key].repository,
        branch: branchOf(key),
        fetchedAt: new Date().toISOString(),
        files,
      };
      await writeFile(root, MARKER, JSON.stringify(marker, null, 2) + '\n');
      return { root, fetched: true, fromCache: false, files: files.length };
    } catch (e) {
      const message = pinHint(key, String((e && e.message) || e));
      const failedAt = Date.now();
      const failures = failuresBefore + 1;
      const backoffMs = failureBackoffMs(failures);
      if (mirrorUsable(key)) return { root, fetched: false, fromCache: true, stale: true, error: message, failedAt, failures, backoffMs };
      return { root: null, fetched: false, error: message, failedAt, failures, backoffMs };
    }
  })();
  inFlight.set(key, run);
  const clear = (res) => {
    if (res && typeof res === 'object') lastResult.set(key, res);
    if (inFlight.get(key) === run) inFlight.delete(key);
  };
  run.then(clear, clear);
  return run;
}

/**
 * One file of a repository, on demand — for a path a catalogue names and the
 * fixed list does not carry (a sample's class source). Resolves to the local
 * path of the file, from the cache when the mirror is fresh and has it,
 * fetched otherwise. Throws on a path outside the whitelist or a fetch that
 * fails with nothing cached.
 */
export async function fetchRemoteFile(key, rel, { fetchImpl, timeoutMs } = {}) {
  const safe = safeRelPath(rel);
  if (!safe) throw new Error(`refusing path '${rel}' — a relative path inside the repository, no '..'`);
  const env = explicitEnv(key);
  if (env) throw new Error(`${env} is set and does not point at a checkout that has the file — fix the path, or unset it so the read-only GitHub mirror is consulted`);
  if (!remoteEnabled()) throw new Error('the GitHub mirror is switched off (A2UI5_MCP_OFFLINE / A2UI5_MCP_REMOTE=0) — clone the repository or switch it on');
  const problem = remoteBaseProblem({ create: true });
  if (problem) throw new Error(problem);
  const root = remoteRoot(key);
  const at = path.join(root, safe);
  /* The FILE's own age too, not only the marker's: hydrate rewrites the
   * files of its list and the marker, never a file fetched here on demand -
   * so a sample read once kept being served from that first fetch for as
   * long as some tool refreshed the mirror every day, against "at most a
   * day old". */
  if (fs.existsSync(at) && mirrorFresh(key) && fileFresh(at)) return at;
  try {
    const text = await fetchFile(key, safe, { fetchImpl, timeoutMs });
    await writeFile(root, safe, text);
    return at;
  } catch (e) {
    if (fs.existsSync(at) && !otherRef(key)) return at; // stale beats nothing
    throw new Error(`could not fetch ${REPO_DIRS[key].repository}/${safe} from GitHub: ${pinHint(key, String((e && e.message) || e))}`);
  }
}

/** Test hook: forget the in-flight downloads. */
export function resetRemote() {
  inFlight.clear();
  lastResult.clear();
  tokenWarned = false;
}
