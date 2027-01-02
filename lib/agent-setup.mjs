/* add_agent_setup - the agent setup of abap2UI5/app-template, added to a
 * project that already exists.
 *
 * scaffold_app answers "what does a NEW project look like" and writes nothing:
 * the agent writes the files it hands back. Most abap2UI5 projects never
 * started from the template, though - they are an abapGit repository with a
 * src/ folder - and the template's agent setup (AGENTS.md, the four skills,
 * the MCP registration, the permission allowlist) plus the two gates and the
 * CI job it tells an agent to run are worth as much there. Adding them is a
 * MERGE with what the project has, which needs the project's files, so this
 * one reads and writes the project directory itself.
 *
 * WHAT is added is not decided here. app-template's `template.json` says it
 * under `agentSetup`: the files, which two of them are merged rather than
 * copied, and which text in them names the source folder. This module
 * executes that key exactly as the template's own executor does -
 * `npm create abap2ui5-app -- --agent-setup`, create/agent-setup.mjs - so an
 * agent asking this server gets what a human running that command gets.
 * test/agent-setup.test.mjs holds the two planners against each other when an
 * app-template checkout is beside this repository. The three rules that make
 * writing into somebody's repository safe are that file's, carried over:
 *
 *   a file the project has is NEVER overwritten. It is skipped and named;
 *   a second run over a finished setup changes nothing.
 *
 *   the files under `agentSetup.merge` (package.json, .gitignore) only ever
 *   GAIN entries; every entry the project has keeps its value, and each one
 *   kept on a value that differs from the template's is named.
 *
 *   src/ is the template's folder, not necessarily the project's: the
 *   project's .abapgit.xml STARTING_FOLDER decides, and the files
 *   `agentSetup.sourceFolder` names are pointed there.
 *
 * And the server's own, on top, because the paths come from a file in another
 * repository (a checkout, or the GitHub mirror) and the directory from an
 * agent: every path passes the mirror's whitelist (`safeRelPath`), must be a
 * file the template lists as shared and none it lists as named, must not lie
 * in the project's source folder, and must not leave the project through a
 * symbolic link. Everything is decided before anything is written, so a
 * refusal leaves the project as it was.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'url';
import { safeRelPath } from './remote.mjs';
import { resolvedInside, writeNoFollow } from './contain.mjs';

/** `<STARTING_FOLDER>/abap/src/</STARTING_FOLDER>` -> `abap/src`; '' for the
 *  repository root; null when the file says nothing. */
export function startingFolder(abapgitXml) {
  const m = /<STARTING_FOLDER>([^<]*)<\/STARTING_FOLDER>/.exec(abapgitXml || '');
  if (!m) return null;
  return m[1].trim().replace(/^\/+|\/+$/g, '');
}

/** One file's text with the template's source folder replaced by the
 *  project's, inside the first occurrence of each edit's `text` only. */
export function adaptSourceFolder(rel, text, sourceFolder, folder) {
  if (!sourceFolder || folder === sourceFolder.placeholder) return text;
  let out = text;
  for (const edit of sourceFolder.edits || []) {
    if (edit.file !== rel) continue;
    const at = out.indexOf(edit.text);
    if (at === -1) continue;
    const replaced = edit.text.replace(sourceFolder.placeholder, () => folder);
    out = out.slice(0, at) + replaced + out.slice(at + edit.text.length);
  }
  return out;
}

/** The indentation a JSON file is written with, so a merge does not reformat
 *  somebody's package.json from four spaces to two. */
function indentOf(text) {
  return /^([ \t]+)"/m.exec(text)?.[1] ?? '  ';
}

/* The textual package.json merge below is app-template's create/agent-setup.mjs,
 * taken as it is: the two executors of agentSetup must write the same bytes,
 * which test/agent-setup.test.mjs compares against that file. */
/* ------------------------------------------------ JSON, edited as text */

const skipWs = (t, i) => {
  while (i < t.length && /\s/.test(t[i])) i++;
  return i;
};

/** The offset after the string that starts at `i` (t[i] is the quote). */
function stringEnd(t, i) {
  i++;
  while (i < t.length && t[i] !== '"') i += t[i] === '\\' ? 2 : 1;
  return i + 1;
}

/** The offset after the JSON value that starts at `i`. */
function valueEnd(t, i) {
  if (t[i] === '"') return stringEnd(t, i);
  if (t[i] === '{' || t[i] === '[') {
    let depth = 0;
    for (; i < t.length; i++) {
      if (t[i] === '"') i = stringEnd(t, i) - 1;
      else if (t[i] === '{' || t[i] === '[') depth++;
      else if (t[i] === '}' || t[i] === ']') {
        depth--;
        if (!depth) return i + 1;
      }
    }
    return t.length;
  }
  while (i < t.length && !/[\s,}\]]/.test(t[i])) i++;
  return i;
}

/** The members of the object whose `{` is at `open` - each key with the
 *  offsets of key and value - and the offset of its `}`. `t` is valid JSON. */
function objectMembers(t, open) {
  const members = [];
  let i = skipWs(t, open + 1);
  while (t[i] === '"') {
    const keyEnd = stringEnd(t, i);
    const valueStart = skipWs(t, skipWs(t, keyEnd) + 1);
    const end = valueEnd(t, valueStart);
    members.push({ key: JSON.parse(t.slice(i, keyEnd)), keyStart: i, keyEnd, valueStart, valueEnd: end });
    i = skipWs(t, end);
    if (t[i] === ',') i = skipWs(t, i + 1);
  }
  return { members, close: i };
}

/** The indentation of the line `at` is on, and whether only it precedes `at`. */
function lineIndent(t, at) {
  const start = t.lastIndexOf('\n', at - 1) + 1;
  const indent = /^[ \t]*/.exec(t.slice(start, at))[0];
  return { indent, first: start + indent.length === at };
}

/**
 * `entries` ([name, value] pairs) added at the end of the object whose `{` is
 * at `open` - written the way its members already are (each on its own line
 * at their indentation, or all on one line), in the file's line endings. The
 * rest of the text is not touched.
 */
function insertMembers(t, open, entries, unit, eol) {
  const { members, close } = objectMembers(t, open);
  if (members.length) {
    const first = members[0];
    const last = members.at(-1);
    const between = t.slice(first.keyEnd, first.valueStart);
    const colon = between.includes('\n') ? ': ' : between.trim() === ':' ? between.replace(/^\s+/, '') : ': ';
    const { indent, first: ownLine } = lineIndent(t, first.keyStart);
    let add;
    if (ownLine) {
      const render = ([k, v]) => `${JSON.stringify(k)}${colon}${JSON.stringify(v, null, unit).split('\n').join(eol + indent)}`;
      add = entries.map((e) => `,${eol}${indent}${render(e)}`).join('');
    } else {
      const sep = members.length > 1 ? t.slice(members[0].valueEnd, members[1].keyStart) : `,${colon.endsWith(' ') ? ' ' : ''}`;
      add = entries.map(([k, v]) => `${sep}${JSON.stringify(k)}${colon}${JSON.stringify(v)}`).join('');
    }
    return t.slice(0, last.valueEnd) + add + t.slice(last.valueEnd);
  }
  // an empty object: on lines of its own when the file has more than one line
  if (/\n/.test(t.trim())) {
    const outer = lineIndent(t, open).indent;
    const inner = outer + unit;
    const body = entries.map(([k, v]) => `${inner}${JSON.stringify(k)}: ${JSON.stringify(v, null, unit).split('\n').join(eol + inner)}`).join(`,${eol}`);
    return `${t.slice(0, open + 1)}${eol}${body}${eol}${outer}${t.slice(close)}`;
  }
  return `${t.slice(0, open + 1)}${entries.map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',')}${t.slice(close)}`;
}

/**
 * package.json, merged: every entry under `keys` the project lacks is added,
 * every entry it has keeps its value. Returns the new text (null when nothing
 * was added), what was added, and what was kept on a value that differs from
 * the template's. Throws when the project's package.json is not JSON - the
 * caller refuses before writing anything.
 *
 * The entries are inserted into the project's text, not by serialising the
 * parsed object again: its key order, its formatting, its line endings, a
 * number written as `1.0`, everything the project wrote stays as it was.
 */
export function mergePackageJson(existingText, templateText, keys) {
  const tpl = JSON.parse(templateText);
  const pkg = JSON.parse(existingText);
  if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) throw new Error('package.json is not a JSON object');
  const added = [];
  const kept = [];
  const missing = new Map(); // key -> [[name, value]]
  for (const key of keys) {
    const want = tpl[key];
    if (!want || typeof want !== 'object') continue;
    for (const [name, value] of Object.entries(want)) {
      // a gate the project already depends on at runtime is a gate it has
      const have = pkg[key]?.[name] ?? (key === 'devDependencies' ? pkg.dependencies?.[name] : undefined);
      if (have === undefined) {
        if (!missing.has(key)) missing.set(key, []);
        missing.get(key).push([name, value]);
        added.push(`${key}.${name}`);
      } else if (have !== value) {
        kept.push({ entry: `${key}.${name}`, have, want: value });
      }
    }
  }
  if (!added.length) return { text: null, added, kept };
  const eol = existingText.includes('\r\n') ? '\r\n' : '\n';
  const unit = indentOf(existingText);
  const root = skipWs(existingText, 0);
  let text = existingText;
  for (const [key, entries] of missing) {
    // the last occurrence of a key is the one JSON.parse kept
    const member = objectMembers(text, root).members.filter((m) => m.key === key).at(-1);
    if (member && text[member.valueStart] === '{') text = insertMembers(text, member.valueStart, entries, unit, eol);
    else if (!member) text = insertMembers(text, root, [[key, Object.fromEntries(entries)]], unit, eol);
    else throw new Error(`package.json's ${key} is not an object`);
  }
  return { text, added, kept };
}

/** `node_modules`, `/node_modules`, `node_modules/` - one pattern to a reader. */
const normalisePattern = (line) => line.trim().replace(/^\/+|\/+$/g, '');

/**
 * .gitignore, merged: the template's patterns the project does not ignore yet
 * are appended, each block with the comment lines above it in the template.
 * Returns the new text (null when nothing was missing) and the patterns added.
 */
export function mergeLines(existingText, templateText) {
  const have = new Set(existingText.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('#')).map(normalisePattern));
  const out = [];
  const added = [];
  let comments = [];
  let fresh = true;
  for (const line of templateText.split(/\r?\n/)) {
    if (!line.trim()) {
      comments = [];
      fresh = true;
      continue;
    }
    if (line.trim().startsWith('#')) {
      comments.push(line);
      continue;
    }
    if (have.has(normalisePattern(line))) continue;
    if (fresh && out.length) out.push('');
    out.push(...comments, line);
    comments = [];
    fresh = false;
    added.push(line.trim());
  }
  if (!added.length) return { text: null, added };
  let text = existingText;
  if (text.length && !text.endsWith('\n')) text += '\n';
  if (text.length) text += '\n';
  return { text: `${text}${out.join('\n')}\n`, added };
}

/** The npm package name a project without a package.json gets: the
 *  directory's, in the characters npm accepts. */
export function packageNameFor(dir) {
  return path.basename(path.resolve(dir)).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[._-]+/, '') || 'abap2ui5-app';
}

/** Where the project's classes are, and how that was decided. */
export function sourceFolderOf(dir, placeholder) {
  const xmlPath = path.join(dir, '.abapgit.xml');
  if (!fs.existsSync(xmlPath)) {
    return { folder: placeholder, from: `no .abapgit.xml - assuming ${placeholder}/` };
  }
  const folder = startingFolder(fs.readFileSync(xmlPath, 'utf8'));
  if (folder === null) return { folder: placeholder, from: `.abapgit.xml names no STARTING_FOLDER - assuming ${placeholder}/` };
  return { folder, from: '.abapgit.xml STARTING_FOLDER' };
}

/**
 * Is `child` the directory `parent` or inside it? Both absolute, both in the
 * form `p` writes (`path`, or `path.win32` to test the Windows semantics on
 * any machine). Windows file systems compare names case-insensitively, and
 * neither `fs.realpathSync` nor `os.homedir()` hands back one canonical case
 * there (`C:\Users\Me` and `c:\users\me` are one directory) - so under
 * the win32 semantics both sides are folded before they are compared. A
 * case-sensitive comparison let `add_agent_setup` write into the home
 * directory or this server's installation by spelling it in another case.
 */
export function pathWithin(parent, child, p = path) {
  const fold = p.sep === '\\' ? (s) => s.toLowerCase() : (s) => s;
  // a trailing separator is the same directory (`C:\Users\Me\`), except the root's own
  const bare = (s) => {
    const n = p.normalize(s);
    const root = p.parse(n).root;
    return n.length > root.length && n.endsWith(p.sep) ? n.slice(0, -1) : n;
  };
  const a = fold(bare(parent));
  const b = fold(bare(child));
  return b === a || b.startsWith(a.endsWith(p.sep) ? a : a + p.sep);
}
const within = (parent, child) => pathWithin(parent, child);

const lexists = (p) => {
  try {
    fs.lstatSync(p);
    return true;
  } catch {
    return false;
  }
};

/* The file system and path flavour agentTargetProblem asks - Node's; a test
 * hands in path.win32 and a fake Windows disk. */
const NODE_HOST = {
  path,
  exists: (p) => fs.existsSync(p),
  isDirectory: (p) => fs.statSync(p).isDirectory(),
  realpath: (p) => fs.realpathSync(p),
  homedir: () => os.homedir(),
  lexists,
};

/**
 * Why `dir` is not a directory this tool may write into - or null.
 *
 * An existing directory only (a new project is scaffold_app's), never the
 * file system root or the home directory itself (a package.json and a .claude/
 * there configure every project below it), never this server's own
 * installation, the template it reads from or the mirror cache. A directory
 * the agent did not NAME - the server's working directory, the default - has
 * to look like a project as well: an MCP client may start the server
 * anywhere, and "set up this project" must not land in whatever that was.
 */
export function agentTargetProblem(dir, { defaulted = false, forbidden = [], host = NODE_HOST } = {}) {
  const p = host.path;
  if (!host.exists(dir)) return `${dir} does not exist - add_agent_setup adds to an existing project; for a new one call scaffold_app`;
  if (!host.isDirectory(dir)) return `${dir} exists and is not a directory`;
  const real = host.realpath(dir);
  if (real === p.parse(real).root) return `${dir} is the file system root - pass the project's directory as project_dir`;
  let home = null;
  try {
    home = host.realpath(host.homedir());
  } catch { /* no home directory */ }
  // the same directory, whatever the case of either spelling on Windows (pathWithin)
  if (home && pathWithin(home, real, p) && pathWithin(real, home, p)) {
    return `${dir} is the home directory, not a project - pass the project's directory as project_dir`;
  }
  for (const { dir: other, what } of forbidden) {
    if (!other || !host.exists(other)) continue;
    if (pathWithin(host.realpath(other), real, p)) return `${dir} is ${what}, not a project - pass the project's directory as project_dir`;
  }
  if (defaulted && !['.git', '.abapgit.xml', 'package.json'].some((m) => host.lexists(p.join(dir, m)))) {
    return `the server's working directory ${dir} does not look like a project (no .git, .abapgit.xml or package.json) - `
      + 'pass the project\'s directory as project_dir';
  }
  return null;
}

/**
 * The paths `agentSetup.files` names, checked before anything is read or
 * written. A path that fails is a template this server will not execute -
 * thrown, so the whole call refuses and the project stays untouched.
 */
export function checkSetupPaths(spec, folder) {
  const shared = new Set(spec.files?.shared || []);
  const named = new Set(spec.files?.named || []);
  for (const rel of Object.keys(spec.agentSetup.files)) {
    if (safeRelPath(rel) !== rel) {
      throw new Error(`template.json's agentSetup names '${String(rel).slice(0, 120)}', which is not a plain path inside the project`);
    }
    if (named.has(rel) || !shared.has(rel)) {
      throw new Error(`template.json's agentSetup names ${rel}, which is not one of the template's shared files - `
        + 'an agent setup takes shared files only');
    }
    if (folder && (rel === folder || rel.startsWith(folder + '/'))) {
      throw new Error(`template.json's agentSetup names ${rel}, inside the project's source folder ${folder}/ - `
        + 'this tool never writes there');
    }
  }
}

/** Does writing `rel` stay inside `dir` - the nearest existing ancestor of
 *  the target, symbolic links resolved, still under the project? */
function staysInside(dir, rel) {
  const root = fs.realpathSync(dir);
  let at = path.dirname(path.join(dir, rel));
  while (!fs.existsSync(at)) at = path.dirname(at);
  return within(root, fs.realpathSync(at));
}

/**
 * The whole agent setup for `dir`, decided and not written: one action per
 * file - `add` (bytes to write), `merge` (bytes to write over the project's,
 * with what was added), `skip` (the project has it, or has everything the
 * merge would add) - plus the warnings. `read(rel)` answers the template
 * file's bytes. The same shape and decisions as create/agent-setup.mjs'
 * planAgentSetup, plus the path checks above.
 */
export async function planAgentSetup(spec, read, dir) {
  const setup = spec.agentSetup;
  const placeholder = setup.sourceFolder?.placeholder ?? 'src';
  const warnings = [];
  let { folder, from } = sourceFolderOf(dir, placeholder);
  const declared = folder;
  if (folder === '') {
    warnings.push(`.abapgit.xml's STARTING_FOLDER is the repository root - the gates were left pointing at ${placeholder}/; `
      + 'set abaplint.jsonc\'s global.files and abap2ui5lint.jsonc\'s paths to your classes by hand');
    folder = placeholder;
  }
  if (!fs.existsSync(path.join(dir, folder))) {
    warnings.push(`${folder}/ does not exist - the gates are configured for it and will find no classes there`);
  }
  checkSetupPaths(spec, declared);

  const actions = [];
  for (const rel of Object.keys(setup.files)) {
    const target = path.join(dir, rel);
    const merge = setup.merge?.[rel];
    if (lexists(target) && fs.lstatSync(target).isSymbolicLink()) {
      actions.push({ path: rel, kind: 'skip', detail: 'a symbolic link - left as it is' });
      if (merge) warnings.push(`${rel} is a symbolic link - not merged; add the template's ${merge.how === 'json' ? 'entries' : 'patterns'} by hand`);
      continue;
    }
    if (!staysInside(dir, rel)) {
      actions.push({ path: rel, kind: 'skip', detail: 'its folder leads outside the project through a symbolic link - left alone' });
      warnings.push(`${rel} was not written: a folder on its way is a symbolic link out of the project`);
      continue;
    }
    const exists = fs.existsSync(target);
    if (exists && !merge) {
      actions.push({ path: rel, kind: 'skip', detail: 'already there - left as it is' });
      continue;
    }
    const bytes = await read(rel);
    const adapted = adaptSourceFolder(rel, bytes.toString('utf8'), setup.sourceFolder, folder);
    const changed = adapted !== bytes.toString('utf8');
    const folderNote = changed ? `sources: ${folder}/` : '';

    if (!exists && merge?.how === 'json') {
      // the entries a merge would add, under the project's own name - not the
      // template's file, whose license and description are the template's
      const base = `${JSON.stringify({ name: packageNameFor(dir), private: true }, null, 2)}\n`;
      const result = mergePackageJson(base, adapted, merge.keys);
      actions.push({ path: rel, kind: 'add', bytes: Buffer.from(result.text ?? base, 'utf8'), detail: folderNote });
      continue;
    }
    if (!exists) {
      actions.push({ path: rel, kind: 'add', bytes: changed ? Buffer.from(adapted, 'utf8') : bytes, detail: folderNote });
      continue;
    }

    const existing = fs.readFileSync(target, 'utf8');
    if (merge.how === 'json') {
      let result;
      try {
        result = mergePackageJson(existing, adapted, merge.keys);
      } catch (err) {
        throw new Error(`${rel} is not valid JSON (${err.message}) - fix it, or move it aside and re-run`);
      }
      for (const k of result.kept) {
        warnings.push(`${rel}: kept your ${k.entry} ${JSON.stringify(k.have)} - the template has ${JSON.stringify(k.want)}`);
      }
      if (!result.text) {
        actions.push({ path: rel, kind: 'skip', detail: `already has every entry of ${merge.keys.join(', ')}` });
      } else {
        const counts = merge.keys
          .map((key) => [key, result.added.filter((a) => a.startsWith(`${key}.`)).length])
          .filter(([, n]) => n)
          .map(([key, n]) => `+${n} ${key}`);
        actions.push({ path: rel, kind: 'merge', bytes: Buffer.from(result.text, 'utf8'), detail: counts.join(', '), added: result.added });
      }
    } else if (merge.how === 'lines') {
      const result = mergeLines(existing, adapted);
      if (!result.text) actions.push({ path: rel, kind: 'skip', detail: 'already ignores everything the template does' });
      else actions.push({ path: rel, kind: 'merge', bytes: Buffer.from(result.text, 'utf8'), detail: `+ ${result.added.join(' ')}`, added: result.added });
    } else {
      throw new Error(`template.json's agentSetup.merge asks for "${merge.how}" on ${rel}, which this server cannot do - update it`);
    }
  }

  for (const [rel, variants] of Object.entries(setup.existingVariants?.files ?? {})) {
    for (const v of variants) {
      if (fs.existsSync(path.join(dir, v)) && actions.find((a) => a.path === rel)?.kind === 'add') {
        warnings.push(`this project has ${v}, and now ${rel} as well - \`npm run check:abap\` and the pin check read ${rel}; `
          + `move your rules into it and delete ${v}, or keep both on purpose`);
      }
    }
  }
  return { folder, from, actions, warnings };
}

/**
 * What a file the project kept takes away from the setup beside it. A skipped
 * file read as done ("already there"), and with these two the setup then
 * reaches nobody: Claude Code starts from CLAUDE.md, so an AGENTS.md it does
 * not name is not read, and an .mcp.json without this server registers none
 * for the next session. Said, never edited in. A link is left alone (CLAUDE.md
 * is often one to AGENTS.md). This server's own, not in the template's
 * executor, so it is beside the plan and not in it.
 */
export function keptWarnings(dir, actions) {
  const kept = (rel, word) => {
    const at = path.join(dir, rel);
    return actions.some((a) => a.path === rel && a.kind === 'skip')
      && fs.lstatSync(at, { throwIfNoEntry: false })?.isFile()
      && !fs.readFileSync(at, 'utf8').toLowerCase().includes(word);
  };
  const warnings = [];
  if (actions.some((a) => a.path === 'AGENTS.md') && kept('CLAUDE.md', 'agents.md')) {
    warnings.push('CLAUDE.md is the project\'s own and does not name AGENTS.md - Claude Code starts from CLAUDE.md, so add the line `@AGENTS.md` to it, '
      + 'or what AGENTS.md says about building an app is not read');
  }
  if (kept('.mcp.json', 'abap2ui5')) {
    warnings.push('.mcp.json is the project\'s own and registers no abap2UI5 server - add under its "mcpServers": '
      + '"abap2ui5": { "command": "npx", "args": ["--yes", "-p", "@abap2ui5/mcp-server", "abap2ui5-mcp"] }');
  }
  return warnings;
}

/** Writes the plan's `add` and `merge` actions - and nothing outside `dir`,
 *  whatever a path says (the last line of defence behind checkSetupPaths). */
export function writePlan(dir, actions) {
  const root = path.resolve(dir);
  for (const a of actions) {
    if (a.kind === 'skip') continue;
    const at = path.resolve(root, a.path);
    if (!within(root, at) || at === root) throw new Error(`refusing to write '${a.path}' outside ${root}`);
    fs.mkdirSync(path.dirname(at), { recursive: true });
    // never through a link put in place since the plan looked (lib/contain.mjs)
    writeNoFollow(at, a.bytes);
  }
}

/**
 * The offline half of `npm run check:pin` over the finished project, by the
 * template checkout's own scripts/check-pin.mjs - only when the project's
 * copy is byte for byte that file (never somebody else's code), and only from
 * a LOCAL checkout: code is imported from a checkout here, never from the
 * mirror. A project that kept its own AGENTS.md or abaplint.jsonc usually
 * names no pin there, and check.yml's first step would fail on its first push.
 */
export async function pinProblems(dir, templateRoot) {
  const mine = path.join(dir, 'scripts/check-pin.mjs');
  const theirs = path.join(templateRoot, 'scripts/check-pin.mjs');
  try {
    /* the template's file is IMPORTED - code from that checkout runs here -
     * so it must be the checkout's own, not a link to a module elsewhere */
    if (!fs.existsSync(mine) || !fs.existsSync(theirs) || !resolvedInside(templateRoot, theirs)) return [];
    if (!fs.readFileSync(mine).equals(fs.readFileSync(theirs))) return [];
    const url = `${pathToFileURL(theirs).href}?mtime=${fs.statSync(theirs).mtimeMs}`;
    const { readPinSites } = await import(url);
    return readPinSites(dir).problems;
  } catch {
    return [];
  }
}

/** The pin problems as the one warning the create package prints. */
export function pinWarning(problems, ownsCheckPin) {
  const who = ownsCheckPin
    ? '`npm run check:pin` (the first step of check.yml) and `npm run doctor` would fail as things stand:'
    : '`npm run doctor` would report the framework pin as FAIL (your own check:pin script is not affected):';
  return `${who} ${problems.map((p) => p.replace(/\s*\n\s*/g, ' ')).join('; ')} - abaplint.jsonc's "branch" is the framework pin `
    + '(a release tag such as "1.145.0", not a branch) and every other place that names a release has to agree with it; '
    + 'scripts/check-pin.mjs lists the places';
}

/** What to do after the files are there - the create package's next steps,
 *  as lines an agent can run. */
export function agentSetupNextSteps({ folder, wroteAgents }) {
  const next = [
    'npm install - both gates; it writes package-lock.json: commit it, check.yml runs npm ci',
    'npx playwright install chromium - once; only the render gate needs a browser',
    `npm run check - abaplint + abap2UI5-linter over ${folder}/`,
    'npm run doctor - when something above does not look right',
  ];
  if (wroteAgents) {
    next.push('AGENTS.md\'s first part ("This repository", and docs/project.md, its long form) describes a project made '
      + 'from the template - zcl_app_001 in src/. Rewrite it for this project and keep the block between the two '
      + 'guide-essentials marker lines: it is cut out of the framework\'s app-building guide, which is '
      + '.claude/skills/build-an-app/references/building-apps.md, and it is the same for every abap2UI5 app.');
  }
  return next;
}
