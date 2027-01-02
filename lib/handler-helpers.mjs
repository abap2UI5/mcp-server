/*
 * handler-helpers - what the tool handlers (lib/handlers-*.mjs) share: the
 * answer shapes (text, toolError), the missing-checkout refusals, the mirror
 * step, progress, the paging of lines and lists, the app client and the
 * snapshot answer, the flow replay.
 *
 * Nothing here knows a tool by name or the MCP server object: a handler
 * gets what belongs to one request through its `ctx`.
 */
import path from 'path';
import fs from 'fs';
import { saveShots } from './screenshot.mjs';
import { importViewCheck, resolveKey } from './repos.mjs';
import { ANSWER_BUDGET, takeWithin, fitSnapshot } from './budget.mjs';
import { runFlow, parseFlow, flowFiles, flowsDirOf, FLOW_SUFFIX } from './flow.mjs';
import { missingSiblingMessage, missingLocalSiblingMessage } from './siblings.mjs';
import { hydrate } from './remote.mjs';
import { boundedInt, startParams } from './args.mjs';
import { startBackend, buildStanding, sandbox, backendKind, backendBaseUrl, backendGeneration } from './runtime.mjs';
import { createAppClient, AgentError } from './appclient.mjs';
import { appCard, cardContent } from './adaptive-card.mjs';

export function text(s) {
  return { content: [{ type: 'text', text: typeof s === 'string' ? s : JSON.stringify(s, null, 2) }] };
}

/** `saved` of an answer whose call named `save_to`: the pictures written into that folder (lib/screenshot.mjs
 *  saveShots), under the name they have in the screenshot dir - or `<class>-<n>` for one that was not saved there. */
export function savedTo(dir, cls, shots) {
  if (dir === undefined || dir === null || dir === '') return {};
  const named = shots.filter((x) => x && x.base64).map((x, i) => ({
    name: x.path ? path.basename(x.path) : `${cls}-${x.step !== undefined ? `step${x.step}` : i + 1}.png`,
    base64: x.base64,
  }));
  try {
    return { saved: saveShots(dir, named) };
  } catch (e) {
    return { savedProblem: String((e && e.message) || e) };
  }
}

/** `readFrom` (and `testclassesFrom`, `includesFrom`) of an answer whose source came from `file` (lib/source-file.mjs). */
export function readFrom(ctx) {
  const f = ctx && ctx.sourceFile;
  if (!f || !f.path) return {};
  return { readFrom: f.path, ...(f.testclassesFrom ? { testclassesFrom: f.testclassesFrom } : {}), ...(f.includesFrom ? { includesFrom: f.includesFrom } : {}) };
}

export function toolError(message) {
  return { content: [{ type: 'text', text: message }], isError: true };
}

/* Every tool that reads a sibling checkout degrades to the same clear,
 * actionable error when the checkout is missing (instead of a TypeError from
 * path.join(null, ...)): which repo is absent, how to clone it, which env var
 * points at an existing checkout. The server itself always starts. The table
 * of repos and hints lives in lib/siblings.mjs, shared with the resource
 * reads, so both surfaces degrade with the same words. */
export function missingSibling(...repos) {
  const msg = missingSiblingMessage(...repos);
  return msg ? toolError(msg) : null;
}

/* The same for a tool that WRITES into or BUILDS out of a checkout: the
 * read-only GitHub mirror (lib/remote.mjs) that serves the knowledge tools
 * is refused here, with the clone command, rather than written into. */
export function missingLocalSibling(...repos) {
  const msg = missingLocalSiblingMessage(...repos);
  return msg ? toolError(msg) : null;
}

/* The backend a boot, a test run or `backend start` needs: a framework
 * checkout, or the npm backend - which needs no checkout at all and is the
 * default without one (lib/runtime.mjs backendKind). What is left to refuse
 * is an A2UI5_HOME that points nowhere (reported as the missing checkout it
 * names, never built around) and A2UI5_MCP_BACKEND=clone before the clone. */
export function missingBackend() {
  const kind = backendKind();
  if (kind === 'checkout' || kind === 'npm') return null;
  const msg = missingLocalSiblingMessage('abap2UI5')
    || `no backend: ${kind === 'clone' ? 'the framework is not cloned yet' : 'A2UI5_HOME points at no checkout'}`;
  return toolError(msg + (kind === 'clone'
    ? ' - A2UI5_MCP_BACKEND=clone: run build_backend first, it clones the release (or unset it to run on @abap2ui5/node-runtime)'
    : ' - or unset it: without a checkout the backend runs on the npm package @abap2ui5/node-runtime'));
}

/** A class the built backend does not hold, as the tool error that says what
 *  to run - or null when it can be started (lib/backend-process.mjs). */
export function missingFromBuild(className) {
  const standing = buildStanding(className);
  return standing && standing.state !== 'changed' ? toolError(standing.message) : null;
}

/** What an answer about a started class gains when the build is older than
 *  its last deploy: `{ staleBuild }`, or {}. Asked before the start. */
export function staleBuildNote(className) {
  const standing = buildStanding(className);
  return standing && standing.state === 'changed' ? { staleBuild: standing.message } : {};
}

/* The dev sandbox - the corpus' src/zz_dev, the framework's node/zz_dev when
 * there is no corpus, the npm backend's workspace sandbox when there is no
 * framework checkout either (lib/runtime.mjs sandbox) - as a tool error when
 * none of them is there. */
export function missingSandbox() {
  try {
    sandbox();
    return null;
  } catch (e) {
    return toolError(String(e.message));
  }
}

/* The mirror step: before a knowledge tool (or a resource read) runs, make
 * sure every repository it reads is there - a local checkout, or the mirror
 * fetched into the cache when nothing local resolves and nothing is
 * configured. Never throws: a failed download leaves the tool to degrade with
 * its usual message, which then also names the reason (lib/siblings.mjs). */
export async function hydrateRepos(keys) {
  await Promise.all((keys || []).map((key) => hydrate(key, { local: resolveKey(key, { local: true }) })));
}

/* Throttled MCP progress from a long child's output: one
 * notifications/progress per second at most, carrying the latest line as the
 * message and the number of lines seen so far as the (open-ended) progress
 * counter. Only wired up when the client asked for progress by sending a
 * progressToken (the MCP contract); notification failures never fail the
 * build.
 *
 * The counter belongs to the REQUEST, not to the reporter: verify_app hands
 * its one ctx to every stage's handler, and each stage makes a reporter of
 * its own - with a counter per reporter the progress of one progressToken
 * went 1, 3 (the deploy lint), then 1 again (the build), and the spec says
 * the value MUST increase with each notification. */
const progressCounters = new WeakMap();
export function progressReporter(ctx) {
  const { progressToken, sendNotification } = ctx;
  if (progressToken === undefined || progressToken === null || !sendNotification) return undefined;
  let state = progressCounters.get(ctx);
  if (!state) {
    state = { lines: 0, lastSent: 0 };
    progressCounters.set(ctx, state);
  }
  // `force` skips the throttle for the milestones a caller must not lose -
  // the start/end marks around a phase, which are the whole progress story
  // for a child that prints little (abaplint answers in one JSON blob)
  return (line, force = false) => {
    state.lines += 1;
    const now = Date.now();
    if (!force && now - state.lastSent < 1000) return;
    state.lastSent = now;
    Promise.resolve(
      sendNotification({
        method: 'notifications/progress',
        params: { progressToken, progress: state.lines, message: String(line).slice(0, 300) },
      }),
    ).catch(() => {});
  };
}

/*
 * What the rules that fired actually MEAN, keyed by rule id.
 *
 * A finding is `{ type: 'binding-to-reference', message: <one terminal line> }`.
 * The message has to fit a terminal, so the paragraph explaining why the defect
 * matters and what the fix looks like lives elsewhere — until now, only on the
 * published rules page, i.e. behind a web fetch an agent has to make mid-task
 * and may not be able to make at all.
 *
 * Keyed by the DISTINCT ids rather than attached per finding: a run reports the
 * same rule many times over, and the explanation is a property of the rule.
 * Twelve findings of one type cost one paragraph, not twelve.
 *
 * `summary` (one line) always, `detail` only on request. That split is the
 * whole size argument: a first run on an unfamiliar class can hit a dozen
 * distinct rules, and a dozen paragraphs would crowd out the findings they are
 * about — while a dozen one-line summaries is the table of contents an agent
 * needs to decide which one it does not understand. `explain: true` then
 * returns the paragraphs.
 *
 * Degrades to nothing at all. The linter is resolved as an UNPINNED sibling
 * checkout, so `./rule-docs` may simply not be in an older one's exports map —
 * that must cost the agent an explanation, never the findings.
 */
export async function explainRules(findings, withDetail) {
  const ids = [...new Set((findings || []).map((f) => f.type).filter(Boolean))];
  if (!ids.length) return null;
  let RULE_DOCS;
  try {
    ({ RULE_DOCS } = await importViewCheck('./rule-docs'));
  } catch {
    return null; // an older linter checkout: findings still stand on their own
  }
  const out = {};
  for (const id of ids) {
    const doc = RULE_DOCS && RULE_DOCS[id];
    if (!doc) continue; // a rule newer than this checkout's prose
    out[id] = withDetail
      ? { summary: doc.summary, detail: doc.detail, ...(doc.example ? { example: doc.example } : {}) }
      : { summary: doc.summary };
  }
  return Object.keys(out).length ? out : null;
}

/* fixable: true on every finding that carries mechanical fixes — the flag
 * that says fix_view can clear it. Feature-detected: an older linter without
 * the ./fix export costs the agent the flag and nothing else, never the
 * findings. */
export async function flagFixable(findings) {
  let isFixable;
  try {
    ({ isFixable } = await importViewCheck('./fix'));
  } catch {
    return findings;
  }
  if (typeof isFixable !== 'function') return findings;
  return findings.map((f) => (isFixable(f) ? { ...f, fixable: true } : f));
}

/* The app_* tools' protocol client (lib/appclient.mjs): one per server, its
 * sessions in memory - app_describe answers from them without a roundtrip.
 * The linter's UI5 control snapshot, when a linter resolves, refines how an
 * unmapped control is classified; without one the snapshot's own table is
 * the whole knowledge (it never needs the linter). */
let appClient = null;
let uiMetadata;
export async function loadUiMetadata() {
  if (uiMetadata === undefined) {
    try {
      const { loadSnapshot } = await importViewCheck('./properties');
      uiMetadata = typeof loadSnapshot === 'function' ? loadSnapshot() : null;
    } catch {
      uiMetadata = null;
    }
  }
}
/** The linter's UI5 metadata as loadUiMetadata left it (null without a linter). */
export function currentUiMetadata() {
  return uiMetadata;
}
export async function agentClient() {
  await loadUiMetadata();
  if (!appClient) {
    appClient = createAppClient({ baseUrl: backendBaseUrl(), generation: backendGeneration, metadata: () => uiMetadata });
  }
  return appClient;
}

/* An image block's limits: the Claude API takes no side over 8000 px, and
 * the base64 of every picture in one answer stays under IMAGE_BUDGET. */
export const MAX_IMAGE_EDGE = 8000;

/** A PNG's width and height from its IHDR chunk, or null. */
export function pngSize(png) {
  const buf = png && (Buffer.isBuffer(png) ? png : Buffer.from(png));
  if (!buf || buf.length < 24 || buf.readUInt32BE(12) !== 0x49484452) return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

/* A snapshot as the tool answer: compact JSON - the shape is the token
 * budget's friend, indentation is not. A refusal (AgentError) is an error
 * result naming what is allowed; anything else propagates to the handler's
 * catch like every other tool's failure. */
export async function snapshotAnswer(run, { format = 'snapshot', client = null } = {}) {
  try {
    // fitted to one answer: a 120 KB TextArea or 200 wide rows went over the
    // client's cap by default, and the agent saw nothing. With room for the
    // note below: over the budget the answer is cut a second time (guardAnswer),
    // past what the note says
    const { snapshot: snap, notes } = fitSnapshot(await run(), ANSWER_BUDGET - 2000);
    const answer = text(JSON.stringify(snap));
    if (notes.length) answer.content.push({ type: 'text', text: `cut to fit one answer: ${notes.join('; ')}` });
    /* format "adaptive-card": the same screen as an Adaptive Card 1.5, an
     * embedded resource after the unchanged snapshot (lib/adaptive-card.mjs).
     * A card that cannot be rendered costs the card, never the act: the
     * snapshot is the answer, and the reason is said beside it. */
    if (format === 'adaptive-card' && client && snap && snap.session) {
      try {
        const card = cardContent(appCard(client.screen(snap.session), snap.session, snap).card, snap.session);
        // the card goes into the same result as the snapshot: one over the
        // budget would cost the snapshot too
        const total = answer.content[0].text.length + card.resource.text.length;
        if (total > ANSWER_BUDGET) throw new Error(`the card would make the answer ${total} characters, more than a tool answer holds - the snapshot alone describes the screen`);
        answer.content.push(card);
      } catch (e) {
        answer.content.push({ type: 'text', text: `no Adaptive Card for this screen: ${(e && e.message) || e}` });
      }
    }
    return answer;
  } catch (e) {
    if (e instanceof AgentError) return toolError(e.message);
    throw e;
  }
}

/* A source as its lines, and whether it ended with a line break. The break
 * after the last line opens no line of its own: split('\n') answered one
 * more, empty, line for every file that ends with a newline - which every
 * abapGit file does - so `lines` counted one too many, and a from_line past
 * the end showed that empty "last line" under a pastEnd that promised the
 * file's last line. `eol` puts the break back on the page that ends the file,
 * so the pages still join to the file's exact text. */
export function sourceLines(text) {
  const all = String(text).split('\n');
  const eol = all.length > 1 && all[all.length - 1] === '';
  if (eol) all.pop();
  return { all, eol };
}

/* The whole lines from `fromLine` (1-based) that fit one answer: `{ from,
 * to, page }`. Each line is measured as the answer writes it - JSON-escaped,
 * its line break a `\n` - not raw: a class of JSON string templates went
 * out ~35% over. At least one line, however long. */
export function linePage(all, fromLine) {
  const asked = boundedInt(fromLine, { name: 'from_line', dflt: 1, min: 1 });
  const from = Math.min(asked, Math.max(1, all.length));
  const page = [];
  let used = 0;
  for (let i = from - 1; i < all.length; i += 1) {
    // the escaped line between its quotes, plus the two characters of `\n`
    const n = JSON.stringify(all[i]).length;
    if (page.length && used + n > ANSWER_BUDGET - 5000) break;
    page.push(all[i]);
    used += n;
  }
  /* a from_line past the end used to be clamped without a word: the last
   * line came back - usually the empty one after the final newline - and
   * read as an empty file */
  return {
    from,
    to: from + page.length - 1,
    page,
    ...(asked > all.length ? { pastEnd: `from_line ${asked} is past the end - the file has ${all.length} lines; its last line is shown` } : {}),
  };
}

/* One page of `items` for a tool that pages by `offset` and `limit` (no
 * limit: every match that fits), cut at the answer budget like examples and
 * pitfalls. `taken` is the page; `notes` the answer's paging fields - where
 * it starts, how many it carries, and the exact arguments that fetch the
 * rest (`more`, absent when nothing is left; `same` names the arguments to
 * repeat). */
export function pageWithin(items, args, same) {
  const offset = boundedInt(args.offset, { name: 'offset', dflt: 0, min: 0 });
  const limit = boundedInt(args.limit, { name: 'limit', dflt: 'every match that fits one answer', min: 1 });
  const slice = items.slice(offset, typeof limit === 'number' ? offset + limit : undefined);
  // entries sit two levels deep: { entries: [ ... ] }, { methods: [ ... ] }
  const { taken } = takeWithin(slice, ANSWER_BUDGET - 5000, { depth: 2 });
  const next = offset + taken.length;
  return {
    taken,
    notes: {
      ...(offset ? { offset } : {}),
      returned: taken.length,
      ...(next < items.length ? { more: `${items.length - next} more - call again with offset: ${next} ${same}` } : {}),
    },
  };
}

/* Replay flow files (lib/flow.mjs) on the local backend: each one parsed,
 * started with its params and walked. `onlyApps` (upper-case class names)
 * keeps the flows of those apps. Answers { ok, flows, skipped }. */
export async function replayFlows(files, { onlyApps = null, signal } = {}) {
  await startBackend();
  const client = await agentClient();
  const flows = [];
  const skipped = [];
  for (const file of files) {
    let flow;
    try {
      flow = parseFlow(fs.readFileSync(file, 'utf8'), file);
    } catch (e) {
      flows.push({ file, ok: false, error: String((e && e.message) || e) });
      continue;
    }
    if (onlyApps && !onlyApps.includes(flow.app.toUpperCase())) {
      skipped.push({ file, app: flow.app });
      continue;
    }
    const standing = buildStanding(flow.app);
    if (standing && standing.state !== 'changed') {
      flows.push({ file, ...(flow.name ? { name: flow.name } : {}), app: flow.app, ok: false, error: standing.message });
      continue;
    }
    const res = await runFlow(client, flow, { signal, query: startParams(flow.params) });
    flows.push({ file, ...(flow.name ? { name: flow.name } : {}), ...res, ...(standing ? { staleBuild: standing.message } : {}) });
  }
  return { ok: flows.every((f) => f.ok), flows, ...(skipped.length ? { skipped } : {}) };
}

/* The verify stage over the flows of a project folder: none found is a skip. */
export async function flowStage(from, apps, signal) {
  const dir = from ? flowsDirOf(from) : null;
  const files = dir ? flowFiles(dir) : [];
  if (!files.length) return { skipped: dir ? `no *${FLOW_SUFFIX} in ${dir}` : 'no flows folder at or above the project (flow_record writes one)' };
  const res = await replayFlows(files, { onlyApps: apps.map((a) => a.toUpperCase()), signal });
  if (!res.flows.length) return { skipped: `no flow in ${dir} is for ${apps.join(', ')}` };
  return { dir, ...res };
}
