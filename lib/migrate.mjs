/*
 * migrate — the user interface of a classic ABAP report as an abap-cloud-gui
 * report class, by report2UI5 (abap2UI5-addons/abap-cloud-gui,
 * tools/report2ui5; tools/report2cloud in its release 1.0.0). It converts the
 * selection screen, the event blocks, the list, the ALV, the messages and the
 * popups, and copies the logic of the report as it is.
 *
 * report2UI5 is not on npm: it lives in the abap-cloud-gui repository, next
 * to the report runtime (src/01) whose API it writes against, and it parses
 * with the @abaplint/core of that checkout's node_modules - the version its
 * own gates lint the generated classes with. So it is read the way every
 * other sibling is read here (lib/repos.mjs resolveCloudGui: ABAP_CLOUD_GUI_HOME,
 * else ../abap-cloud-gui) and imported in-process from there - never copied,
 * never a second implementation. A checkout without `npm ci` is reported as
 * such (the import of @abaplint/core fails), not as a converter error.
 *
 * The converter's contract (tools/report2ui5/lib/*.mjs, the compatibility
 * surface, docs/agents/compatibility.md): `convert(source, { file, className, textpool })`
 * answers { ok, className, programName, files, draft, refusals, todos,
 * notes }, `parseTextpool(xml)` reads the .prog.xml text pool and
 * `migrationReport(result, { source, texts })` writes the markdown report.
 *
 * deployFiles( ) is the deploy half of `migrate_report { deploy: true }`: a
 * converted class inherits from a class of the report runtime
 * (z2ui5_cl_cgui_classic, z2ui5_cl_cgui_report), so it is written into the
 * dev sandbox together with src/01 of the checkout - its classes, interfaces,
 * tables and data elements - and with what that runtime takes from
 * abap2UI5-addons/ui-toolkit ("ui-kit"): the utilities of its src/00 and the
 * popups and stores the addon's own scripts/ui-kit.mjs lists - every file of
 * each object, as abap2ui5-unit writes them. uiKitOf( ) finds that checkout
 * and reads that list.
 */
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import { resolveCloudGui } from './repos.mjs';
import { resolvedInside, writeNoFollow } from './contain.mjs';
import { ensureGitLibrary } from './npm-backend.mjs';

/** Where the converter lives in a checkout, newest first: report2UI5, and
 *  report2cloud - its name in abap-cloud-gui 1.0.0. */
export const CONVERTER_DIRS = ['tools/report2ui5/lib', 'tools/report2cloud/lib'];
/** The converter's modules, relative to one of CONVERTER_DIRS. */
export const CONVERTER_MODULES = {
  convert: 'convert.mjs',
  textpool: 'textpool.mjs',
  report: 'report.mjs',
};

/*
 * What the report runtime needs beside its own src/01, and where it is
 * written down: abap-cloud-gui's scripts/ui-kit.mjs. Its builds (the unit
 * run, the runtime tests of report2UI5, the playground) copy src/00 of
 * ui-toolkit and the objects `UI_KIT_OBJECTS` names, at the commit
 * .github/deps.json pins. A list kept HERE went stale without a word when
 * the runtime moved from the popups addon to ui-toolkit - so the addon's
 * list is read, from the checkout the converter is loaded from, never copied.
 */
export const UI_KIT_SCRIPT = 'scripts/ui-kit.mjs';
/** The repository the addon calls ui-kit, and the key of its pin in .github/deps.json. */
export const UI_KIT_REPOSITORY = 'abap2UI5-addons/ui-toolkit';
/** The file that proves a directory is a ui-toolkit checkout: the utility class src/01 of the addon calls most. */
export const UI_KIT_PROBE = 'src/00/z2ui5_cl_utk_util_context.clas.abap';
/** One entry of UI_KIT_OBJECTS: an object below ui-toolkit's src/, without its file extensions. */
const UI_KIT_OBJECT = /^[a-z0-9_]+(?:\/[a-z0-9_]+)*\/[a-z0-9_]+\.(?:clas|intf|tabl|dtel)$/i;

/** Raised for a setup problem (checkout missing, npm ci not run) - the tool
 *  answers it as the setup message it is. */
export class SetupError extends Error {}

/** The program name of a report source: REPORT / PROGRAM <name>, or null. Pure. */
export function programNameOf(source) {
  const m = /^\s*(?:REPORT|PROGRAM)\s+([\w/]+)/im.exec(String(source || '').replace(/^\s*\*.*$/gm, ''));
  return m ? m[1].toLowerCase() : null;
}

/** A class name report2UI5 may be given: the ABAP name rules, 30 chars. Pure. */
export function validTargetClass(name) {
  return typeof name === 'string' && /^[a-z/][a-z0-9_/]*$/i.test(name) && name.length <= 30;
}

/** Raised when the report carries the transpiler's code escape - the tool
 *  refuses it (transpilerHazards). */
export class KernelEscapeError extends Error {}

/** One line of ABAP with its comment removed: a `*` in column 1 is a whole
 *  line of comment, a `"` outside a literal starts one. The three literal
 *  kinds ('...', `...`, |...|) are skipped so a quote inside one is no
 *  comment; '' and `` are their escaped quotes, and both run back into the
 *  same literal. Pure. */
export function codeOfLine(line) {
  if (line.startsWith('*')) return '';
  let quote = null;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (quote) {
      if (c === '\\' && quote === '|') i += 1;
      else if (c === quote) quote = null;
    } else if (c === '"') {
      return line.slice(0, i);
    } else if (c === "'" || c === '`' || c === '|') {
      quote = c;
    }
  }
  return line;
}

/**
 * The places a report would run as JavaScript once transpiled, by line.
 *
 * `kernel`: a character literal that starts with `@KERNEL ` - open-abap's
 * escape. The transpiler copies the rest of `WRITE '@KERNEL <js>'.` into the
 * generated module VERBATIM, as code: on an SAP system the statement writes
 * a line of text, on the backend it is JavaScript with this user's
 * privileges. No classic report has a reason to write that text, so one
 * that does was written for the transpiled target - and migrate_report
 * refuses it. report2UI5 happens to rewrite a plain WRITE into a method
 * call (the literal becomes harmless data), but it copies a refused
 * statement into `partial`'s draft as it is, and local classes verbatim:
 * the escape survives there, and a later deploy runs it. Matched
 * case-insensitively and with any blank after it, in every literal outside
 * comments - wider than the transpiler's exact `'@KERNEL ` on purpose.
 *
 * `dynamicWhere`: `LOOP AT ... WHERE (<condition>)`. @abaplint/runtime
 * evaluates a dynamic WHERE condition with eval() after rewriting the
 * comparisons it recognises - whatever else the string holds runs as
 * JavaScript (`table_line EQ table_line OR (globalThis.x=1)` sets x). It is
 * ordinary ABAP, so it is flagged, not refused: a condition built from a
 * selection-screen field is code injection on the backend that runs the
 * migrated app. Pure.
 */
export function transpilerHazards(source) {
  const lines = String(source || '').split(/\r?\n/);
  const code = lines.map(codeOfLine);
  const kernel = [];
  code.forEach((l, i) => {
    for (const m of l.matchAll(/'@KERNEL\s/gi)) kernel.push({ row: i + 1, col: m.index + 1, text: lines[i].trim().slice(0, 120) });
  });
  const joined = code.join('\n');
  const dynamicWhere = [];
  for (const m of joined.matchAll(/\bLOOP\s+AT\s[^.]*?\bWHERE\s*\(/gi)) {
    const before = joined.slice(0, m.index);
    const row = before.split('\n').length;
    dynamicWhere.push({ row, col: m.index - before.lastIndexOf('\n'), text: lines[row - 1].trim().slice(0, 120) });
  }
  return { kernel, dynamicWhere };
}

/** The refusal for `@KERNEL` literals at `places` of `file`. */
function kernelRefusal(file, places, where = 'the report') {
  return new KernelEscapeError(`refusing to convert: ${where} contains open-abap's @KERNEL escape - `
    + places.slice(0, 5).map((p) => `${p.file || file}:${p.row}:${p.col} ${p.text}`).join('; ')
    + (places.length > 5 ? ` (+${places.length - 5} more)` : '')
    + '. On an SAP system `WRITE \'@KERNEL ...\'` writes a line of text; transpiled for the backend it runs the rest of the literal as '
    + 'JavaScript with your user\'s privileges, and no classic report has a reason to contain it. Nothing was converted or written. '
    + 'Remove the statement - or, if the text itself is wanted, split the literal (\'@\' && \'KERNEL ...\') so it is data again.');
}

/** The converter's modules from the checkout, or a SetupError naming the fix. */
export async function loadConverter(dir = resolveCloudGui()) {
  if (!dir) throw new SetupError('abap-cloud-gui checkout not found');
  const lib = CONVERTER_DIRS.find((d) => Object.values(CONVERTER_MODULES).every((m) => fs.existsSync(path.join(dir, d, m))));
  if (!lib) {
    throw new SetupError(`the abap-cloud-gui checkout at ${dir} has no ${CONVERTER_DIRS[0]}/${CONVERTER_MODULES.convert} - the converter arrived with its release 1.0.0; git pull there`);
  }
  const mods = {};
  for (const [k, name] of Object.entries(CONVERTER_MODULES)) {
    const file = path.join(dir, lib, name);
    try {
      mods[k] = await import(pathToFileURL(file).href);
    } catch (e) {
      if (e && e.code === 'ERR_MODULE_NOT_FOUND') {
        throw new SetupError(`the converter in ${dir} cannot load its dependencies (${String(e.message).split('\n')[0]}) - run \`npm ci\` in ${dir}`);
      }
      throw e;
    }
  }
  if (typeof mods.convert.convert !== 'function' || typeof mods.textpool.parseTextpool !== 'function' || typeof mods.report.migrationReport !== 'function') {
    throw new SetupError(`the converter in ${dir} does not export convert / parseTextpool / migrationReport - its contract changed; update mcp-server or the checkout`);
  }
  return { dir, ...mods.convert, ...mods.textpool, ...mods.report };
}

/**
 * Convert a report. `source` the .prog.abap text, `textsXml` its .prog.xml
 * (the text pool: selection texts, text symbols, title), `className` the
 * target class (default: the converter's, zcl_ + the report name).
 * Resolves { ok, className, program, file, files, report, refusals, todos,
 * notes, warnings, draft? }; `files` is empty when refused -
 * `partial` hands the draft over then, with the refused statements marked.
 * Throws a KernelEscapeError for a report that carries open-abap's code
 * escape (transpilerHazards) - before the converter runs.
 */
export async function migrateReport({ source, textsXml, className, partial = false, dir } = {}) {
  const program = programNameOf(source);
  const file = `${program || 'zreport'}.prog.abap`;
  /* refused before the converter runs: nothing is converted, nothing written */
  const hazards = transpilerHazards(source);
  if (hazards.kernel.length) throw kernelRefusal(file, hazards.kernel);
  const r2c = await loadConverter(dir);
  const textpool = textsXml ? r2c.parseTextpool(textsXml) : undefined;
  const result = r2c.convert(source, { file, ...(className ? { className } : {}), ...(textpool ? { textpool } : {}) });
  /* and the converter's output, the files and the draft alike - whatever a
   * converter rule may assemble, no escape leaves this tool */
  const produced = Object.entries({ ...(result.files || {}), ...(result.draft || {}) })
    .flatMap(([name, text]) => transpilerHazards(text).kernel.map((k) => ({ ...k, file: name })));
  if (produced.length) throw kernelRefusal(file, produced, 'the converter\'s output');
  const report = r2c.migrationReport(result, { source: file, ...(textsXml ? { texts: `${program || 'zreport'}.prog.xml` } : {}) });
  const at = (x) => `${file}:${x.row}:${x.col}`;
  return {
    ok: result.ok,
    className: result.className,
    program: result.programName,
    file,
    converter: r2c.dir,
    files: result.files,
    ...(partial && !result.ok ? { draft: result.draft } : {}),
    report,
    refusals: result.refusals.map((x) => ({ at: at(x), message: x.message })),
    todos: result.todos.map((x) => ({ ...(x.row ? { at: at(x) } : {}), message: x.message })),
    notes: result.notes,
    warnings: hazards.dynamicWhere.map((x) => ({
      at: `${file}:${x.row}:${x.col}`,
      message: `${x.text} - a dynamic WHERE condition is evaluated as JavaScript by the transpiled runtime (@abaplint/runtime eval()s what it does not rewrite): `
        + 'built from a selection-screen field or any other input, it is code injection on the backend that runs this app. '
        + 'Build the condition from fixed field names, or replace it with a static WHERE.',
    })),
  };
}

/** The ui-toolkit checkout: UI_KIT_HOME (the addon's own variable,
 *  authoritative when set), else .deps/ui-kit of the abap-cloud-gui checkout
 *  (where its scripts fetch it, at its pin), else ../ui-toolkit beside that
 *  checkout. Null when none is there. */
export function resolveUiKit(cloudGui = resolveCloudGui(), env = process.env) {
  const probe = (d) => d && fs.existsSync(path.join(d, UI_KIT_PROBE));
  if (env.UI_KIT_HOME) return probe(env.UI_KIT_HOME) ? path.resolve(env.UI_KIT_HOME) : null;
  const cands = cloudGui
    ? [path.join(cloudGui, '.deps', 'ui-kit'), path.join(cloudGui, '..', 'ui-toolkit')]
    : [];
  return cands.find(probe) ? path.resolve(cands.find(probe)) : null;
}

/** The commit of ui-toolkit the abap-cloud-gui checkout pins (.github/deps.json), or null. */
export function uiKitPin(cloudGui) {
  try {
    const deps = JSON.parse(fs.readFileSync(path.join(cloudGui, '.github', 'deps.json'), 'utf8'));
    const sha = deps?.[UI_KIT_REPOSITORY]?.sha;
    return typeof sha === 'string' && /^[0-9a-f]{40}$/i.test(sha) ? sha.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** The commit a checkout is at, read from its .git without running git (a
 *  detached HEAD, a branch's ref file, packed-refs) - or null when it cannot
 *  be told (a worktree, a copy without .git). */
export function headCommit(dir) {
  const sha = (s) => (/^[0-9a-f]{40}$/i.test(String(s).trim()) ? String(s).trim().toLowerCase() : null);
  try {
    const git = path.join(dir, '.git');
    const head = fs.readFileSync(path.join(git, 'HEAD'), 'utf8').trim();
    const ref = /^ref:\s*(refs\/[\w./-]+)$/.exec(head);
    if (!ref) return sha(head);
    if (ref[1].includes('..')) return null;
    if (fs.existsSync(path.join(git, ref[1]))) return sha(fs.readFileSync(path.join(git, ref[1]), 'utf8'));
    const packed = fs.readFileSync(path.join(git, 'packed-refs'), 'utf8').split('\n').find((l) => l.endsWith(` ${ref[1]}`));
    return packed ? sha(packed.split(' ')[0]) : null;
  } catch {
    return null;
  }
}

/** ui-toolkit at one commit, in the workspace (`<workspace>/ui-toolkit/<sha>`):
 *  the fetch open-abap-core is fetched with (ensureGitLibrary - by the exact
 *  commit, verified, never half there, shared by every deploy on that pin). */
export function fetchUiKit({ sha, signal, onLine } = {}) {
  return ensureGitLibrary({ name: 'ui-toolkit', url: `https://github.com/${UI_KIT_REPOSITORY}`, sha, source: "abap-cloud-gui's pin", signal, onLine });
}

/** The sentence for a ui-toolkit checkout that is not at the addon's pin, or
 *  null when it is (or when either commit cannot be told). */
export function uiKitMismatch(pinned, commit) {
  if (!pinned || !commit || pinned === commit) return null;
  return `the ui-toolkit checkout is at ${commit.slice(0, 12)}, the abap-cloud-gui checkout pins ${pinned.slice(0, 12)} `
    + '(.github/deps.json) - a build or start that fails on a z2ui5_*_utk_* class is most likely this; check ui-toolkit out at the pin';
}

/** What setup_status says of `deploy: true` for an abap-cloud-gui checkout -
 *  uiKitPlan in the words of a status report: `{ ready, uiKit?, hint? }`. */
export function deployReadiness(cloudGui, env = process.env) {
  const plan = uiKitPlan(cloudGui, env);
  if (plan.how === 'none') return { ready: false, hint: plan.reason };
  if (plan.how === 'fetch') return { ready: true, uiKit: `no checkout - fetched at the commit the addon pins (${plan.pinned.slice(0, 12)}) on the first deploy` };
  const off = uiKitMismatch(plan.pinned, plan.commit);
  return { ready: true, uiKit: plan.dir, ...(off ? { hint: off } : {}) };
}

/** The deploy stage of `deploy: true` once the files are written: what was
 *  deployed and from where, said with it what a later stage's failure is
 *  most likely about. Pure. */
export function deployStage({ className, support, dir, kit }) {
  const off = uiKitMismatch(kit.pinned, kit.commit);
  return {
    ok: true,
    deployed: className,
    with: support,
    dir,
    uiKit: kit.dir,
    ...(kit.fetched ? { uiKitFetched: `no ui-toolkit checkout was found, so it was fetched at the commit the addon pins (${kit.pinned.slice(0, 12)}) into the workspace` } : {}),
    /* said with the deploy, so that a build failing on a ui-toolkit class is
     * read with it: the addon is written against ONE commit of ui-toolkit */
    ...(off ? { uiKitWarning: off } : {}),
    note: 'the local backend has only the tables of abap2UI5 and the addon: the selection screen runs, a run that reads '
      + 'a table of the report fails - and a class typed with its fields may not start at all',
  };
}

/**
 * Where `deploy: true` gets ui-toolkit from for the abap-cloud-gui checkout
 * `cloudGui`, decided without the network and without running anything of
 * the checkout - so that setup_status says BEFORE a deploy what the deploy
 * will say, from the same lines: `{ how, dir?, pinned, commit?, reason? }`.
 *
 *   how 'checkout'  a ui-toolkit checkout is there (resolveUiKit): `dir`, `commit`
 *   how 'fetch'     none is, and the addon pins a commit: fetched at it
 *   how 'none'      deploy is refused, `reason` the sentence with the fix -
 *                   an addon from before it used ui-toolkit, a UI_KIT_HOME
 *                   that is no checkout (authoritative: reported, never
 *                   fetched around), no pin to fetch by, A2UI5_MCP_OFFLINE
 */
export function uiKitPlan(cloudGui, env = process.env) {
  if (!fs.existsSync(path.join(cloudGui, UI_KIT_SCRIPT))) {
    return {
      how: 'none',
      pinned: null,
      reason: `the abap-cloud-gui checkout at ${cloudGui} has no ${UI_KIT_SCRIPT} - deploy: true needs the addon from its release 1.153.0 on, `
        + `where it names what its runtime takes from ${UI_KIT_REPOSITORY}; git pull there (the conversion itself works with this checkout)`,
    };
  }
  const pinned = uiKitPin(cloudGui);
  const dir = resolveUiKit(cloudGui, env);
  if (dir) return { how: 'checkout', dir, pinned, commit: headCommit(dir) };
  if (env.UI_KIT_HOME) {
    return { how: 'none', pinned, reason: `UI_KIT_HOME is set to ${env.UI_KIT_HOME}, which is no ui-toolkit checkout (no ${UI_KIT_PROBE}) - fix the path, or unset it` };
  }
  const byHand = `clone https://github.com/${UI_KIT_REPOSITORY} `
    + `into ${path.join(cloudGui, '.deps', 'ui-kit')} (where abap-cloud-gui's own scripts fetch it) or beside the addon as ui-toolkit`
    + `${pinned ? `, at the commit the addon pins (${pinned})` : ''}, or point UI_KIT_HOME at a checkout`;
  if (!pinned) {
    return {
      how: 'none',
      pinned,
      reason: `ui-toolkit checkout not found - the report runtime calls ${UI_KIT_REPOSITORY}, and the abap-cloud-gui checkout pins no commit of it `
        + `(.github/deps.json) that could be fetched: ${byHand}`,
    };
  }
  if (env.A2UI5_MCP_OFFLINE) {
    return {
      how: 'none',
      pinned,
      reason: `ui-toolkit checkout not found - the report runtime calls ${UI_KIT_REPOSITORY}, and A2UI5_MCP_OFFLINE is set, so it is not fetched: ${byHand}`,
    };
  }
  return { how: 'fetch', pinned, byHand };
}

/**
 * What `deploy: true` takes from ui-toolkit for the abap-cloud-gui checkout
 * `cloudGui`: `{ dir, objects, pinned, commit, fetched }` - the ui-toolkit
 * checkout, the addon's UI_KIT_OBJECTS, the commit the addon pins and the
 * commit the checkout is at (either null when it cannot be read).
 *
 * Where no checkout is there it is FETCHED (uiKitPlan says when), at the
 * commit the addon pins, into this server's workspace (`fetched: true`): the
 * pin is the one commit the addon is written against, so the fetch is the
 * right checkout by construction - and a person who wants to try a converted
 * report has cloned one repository, not two. Never into the addon checkout.
 *
 * Throws a SetupError that names the fix: uiKitPlan's reasons, a list that is
 * not the list any more, a fetch that failed.
 */
export async function uiKitOf(cloudGui, env = process.env, { fetchKit = fetchUiKit, signal, onLine } = {}) {
  const plan = uiKitPlan(cloudGui, env);
  const script = path.join(cloudGui, UI_KIT_SCRIPT);
  if (!fs.existsSync(script)) throw new SetupError(plan.reason);
  let objects;
  try {
    /* by its modification time: the module cache would otherwise hand out
     * the list of the checkout as it was when the server started */
    ({ UI_KIT_OBJECTS: objects } = await import(`${pathToFileURL(script).href}?v=${fs.statSync(script).mtimeMs}`));
  } catch (e) {
    throw new SetupError(`${UI_KIT_SCRIPT} of the abap-cloud-gui checkout at ${cloudGui} cannot be loaded (${String((e && e.message) || e).split('\n')[0]})`);
  }
  if (!Array.isArray(objects) || !objects.length || !objects.every((o) => typeof o === 'string' && UI_KIT_OBJECT.test(o))) {
    throw new SetupError(`${UI_KIT_SCRIPT} of the abap-cloud-gui checkout at ${cloudGui} does not export UI_KIT_OBJECTS as a list of <folder>/<name>.<clas|intf|tabl|dtel> - `
      + 'its contract changed; update mcp-server or the checkout');
  }
  const { pinned } = plan;
  if (plan.how === 'checkout') return { dir: plan.dir, objects, pinned, commit: plan.commit, fetched: false };
  if (plan.how === 'none') throw new SetupError(plan.reason);
  const got = await fetchKit({ sha: pinned, signal, onLine });
  if (!got.ok) {
    throw new SetupError(`ui-toolkit could not be fetched at the commit the addon pins (${got.aborted ? 'cancelled' : got.reason}) - ${plan.byHand}`);
  }
  if (!fs.existsSync(path.join(got.dir, UI_KIT_PROBE))) {
    throw new SetupError(`${UI_KIT_REPOSITORY} at the commit the addon pins (${pinned}) has no ${UI_KIT_PROBE} - its layout changed; update mcp-server`);
  }
  return { dir: got.dir, objects, pinned, commit: pinned, fetched: true };
}

/* Classes, interfaces - and tables and data elements (the table of
 * ui-toolkit's variant and layout stores, z2ui5_utk1): the backend creates
 * the sandbox's tables at boot. */
const OBJECT_FILE = /^[a-z0-9_]+\.(clas|intf|tabl|dtel)(\.[a-z_]+)?\.(abap|xml)$/i;

/** Every file of the objects under `p` - a directory (its subfolders too:
 *  ui-toolkit's src/00 keeps packages of its own), or an object named without
 *  its extensions (`.../z2ui5_cl_x.clas`: the source, the sidecar and the
 *  includes) - test includes left out, and anything that resolves outside
 *  `root` (the checkout it is read from) through a symbolic link: copied into
 *  the sandbox, a link's target would be served back by read_app and
 *  transpiled as an app (lib/contain.mjs). */
function objectFiles(p, root) {
  const inside = (f) => resolvedInside(root, f);
  const wanted = (f) => OBJECT_FILE.test(f) && !f.endsWith('.testclasses.abap');
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) {
    if (!inside(p)) return [];
    return fs.readdirSync(p, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)).flatMap((e) => {
      const at = path.join(p, e.name);
      if (e.isDirectory()) return objectFiles(at, root);
      return wanted(e.name) && inside(at) ? [at] : [];
    });
  }
  const folder = path.dirname(p);
  if (!fs.existsSync(folder) || !inside(folder)) return [];
  return fs.readdirSync(folder).sort()
    .filter((f) => f.startsWith(`${path.basename(p)}.`) && wanted(f))
    .map((f) => path.join(folder, f))
    .filter(inside);
}

/**
 * Write a converted class (`files`: { name: text }) into the sandbox
 * directory `dir`, with src/01 of the checkout `cloudGui` and what it takes
 * from the ui-toolkit checkout `uiKit`: its src/00 and `objects` (the addon's
 * UI_KIT_OBJECTS, uiKitOf). `classNameOf` is the sandbox's name gate.
 * Returns { written, support }. An object of the list that the ui-toolkit
 * checkout does not have is refused before anything is written: a build
 * without it fails on a class that IS there, with an error about one that is
 * not.
 */
export function deployFiles({ files, dir, cloudGui, uiKit, objects, classNameOf }) {
  const listed = objects.map((o) => [o, objectFiles(path.join(uiKit, 'src', ...o.split('/')), uiKit)]);
  const absent = listed.filter(([, found]) => !found.length).map(([o]) => `src/${o}`);
  if (absent.length) {
    throw new Error(`the ui-toolkit checkout at ${uiKit} has no ${absent.join(', ')} - the abap-cloud-gui checkout lists ${absent.length === 1 ? 'it' : 'them'} `
      + `(${UI_KIT_SCRIPT}); check ui-toolkit out at the commit the addon pins (.github/deps.json)`);
  }
  const support = [
    ...objectFiles(path.join(cloudGui, 'src', '01'), cloudGui),
    ...objectFiles(path.join(uiKit, 'src', '00'), uiKit),
    ...listed.flatMap(([, found]) => found),
  ];
  /* every name through the gate before the first file is written: a class
   * name the sandbox refuses (a namespaced /abc/cl_x, which the converter
   * accepts) used to throw only after the support classes were copied in -
   * a refused deploy that still left the next build's input changed */
  for (const f of support) classNameOf(path.basename(f).split('.')[0]);
  for (const name of Object.keys(files)) classNameOf(name.split('.')[0]);
  fs.mkdirSync(dir, { recursive: true });
  /* every target stays inside the sandbox: the names passed classNameOf, but
   * a symbolic link already in the sandbox (a checkout is untrusted content)
   * would make copyFileSync/writeFileSync clobber the file it points at
   * (lib/remote.mjs resolvedInside) */
  const dst = (name) => {
    const at = path.join(dir, name);
    if (!resolvedInside(dir, at)) {
      throw new Error(`refusing to write ${name} - it resolves, through a symbolic link, outside the dev sandbox ${dir}`);
    }
    return at;
  };
  const written = [];
  /* written with O_NOFOLLOW (writeNoFollow): a link in the last component
   * - dangling, or there since the check - fails instead of redirecting */
  for (const f of support) {
    const at = dst(path.basename(f));
    writeNoFollow(at, fs.readFileSync(f));
    written.push(at);
  }
  for (const [name, text] of Object.entries(files)) {
    const at = dst(name);
    writeNoFollow(at, text);
    written.push(at);
  }
  return { written, support: [...new Set(support.map((f) => path.basename(f).split('.')[0]))] };
}
