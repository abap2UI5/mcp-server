/*
 * deploy - an app class into the dev sandbox and out of it again (split out
 * of lib/runtime.mjs, which re-exports it): the class-name gate, deployApp /
 * removeApp, the dev copies a framework checkout's sandbox carries, the
 * fingerprint that lets an unchanged checkout build answer at once, and the
 * readers of what is deployed (readAppSource, listDevApps).
 */
import { rowsFileOf } from './test-data.mjs';
import fs from 'fs';
import path from 'path';
import { devObjects, downportDir, buildFingerprint, installedVersion } from './npm-backend.mjs';
import { LOCAL_INCLUDES } from './source-file.mjs';
import { resolvedInside, writeNoFollow } from './contain.mjs';
import { a2Local, backendKind, npmRuntimeDir, sandbox, devDir } from './sandbox.mjs';
import { builtMarkerFile, builtAsOf } from './build.mjs';

// ---------------------------------------------------------------- deploy ----

/*
 * What a deployable app class may be called: a plain ABAP class name in the
 * CUSTOMER namespace, at most the 30 characters ABAP allows.
 *
 * It used to be `^z2ui5_cl_[a-z0-9_]+$`, which is the naming convention of the
 * demo-kit PORTS - and this server exists for an agent building its OWN app.
 * The ecosystem's own starting point, abap2UI5/app-template, ships
 * `zcl_app_001`; every tool here refused it, so an agent that followed the
 * recommended path could not deploy, build or look at the thing it had just
 * been told to write. `z`/`y` is the real rule (SAP reserves everything else),
 * and it is what the repo's abaplint config is relaxed to in devLintConfig( ).
 *
 * The safety property the regex carries is unchanged and is the reason it is a
 * whitelist rather than a blacklist: every caller-supplied name becomes a PATH
 * under the dev sandbox, and this is validated BEFORE it is joined. The
 * character class admits no `/`, `\`, `.`, null byte or space, so
 * `../../src/01/z2ui5_cl_x` is rejected as a name rather than escaping
 * src/zz_dev as a path. Shared by deploy and remove - the write path and the
 * delete path must not disagree about what a legal name is.
 */
const CLASS_RE = /^[zy][a-z0-9_]*$/;
const CLASS_MAX = 30;

/* Exported for abap2ui5-unit, which puts a project's classes and interfaces
 * into a sandbox under the same gate: a name that is a path is refused. */
export function classNameOf(className) {
  const cls = String(className || '').toLowerCase();
  if (!CLASS_RE.test(cls) || cls.length > CLASS_MAX) {
    throw new Error(
      `invalid class name '${String(className ?? '').slice(0, 80)}' — must be a plain ABAP class name in the customer namespace: `
      + `${CLASS_RE} (letters, digits and underscores only, starting z or y) and <= ${CLASS_MAX} chars. `
      + 'e.g. zcl_my_app, z2ui5_cl_my_app',
    );
  }
  return cls;
}

/*
 * Where the objects a dev app must not share its name with are defined, per
 * sandbox home. The customer namespace classNameOf( ) admits is not the dev
 * apps' alone: the framework's own z2ui5_* classes are in it, and so is the
 * ICF handler every host boots (zcl_sicf, in node/srv). A dev app of such a
 * name is no app of its own - the build puts it beside the original, where
 * the second copy either fails the transpile or quietly replaces the
 * framework's class in the output the host serves. So the name is refused at
 * deploy, where the reason can still be said:
 *
 *   npm        the release's downport/ - the ABAP its output was transpiled
 *              from, node/srv folded in
 *   framework  src/ and node/srv/ of the checkout
 *   corpus     the corpus' own src/ (zz_dev, the sandbox itself, aside) and
 *              the framework checkout beside it, when one resolves
 */
function ownObjectRoots(box) {
  const framework = (a2) => [
    { owner: 'the framework\'s', dir: path.join(a2, 'src') },
    { owner: 'the framework\'s', dir: path.join(a2, 'node', 'srv') },
  ];
  if (box.kind === 'npm') {
    const runtime = npmRuntimeDir();
    return runtime ? [{ owner: 'the framework\'s', dir: downportDir(runtime) }] : [];
  }
  if (box.kind === 'framework') return framework(box.root);
  const a2 = a2Local();
  return [{ owner: 'samples-controls\'', dir: path.join(box.root, 'src') }, ...(a2 ? framework(a2) : [])];
}

/** The file that already defines `cls` as a class or an interface, or null. */
function ownObjectOf(cls, box) {
  const names = new Map([[`${cls}.clas.abap`, 'class'], [`${cls}.intf.abap`, 'interface']]);
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return null; // a root that is not there defines nothing
    }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (p === box.dir || e.name === 'node_modules' || e.name.startsWith('.')) continue;
        const hit = walk(p);
        if (hit) return hit;
      } else if (names.has(e.name)) {
        return { file: p, type: names.get(e.name) };
      }
    }
    return null;
  };
  for (const root of ownObjectRoots(box)) {
    const hit = walk(root.dir);
    if (hit) return { ...hit, owner: root.owner };
  }
  return null;
}

/**
 * The global class a source defines - the name of its first `CLASS x
 * DEFINITION` that is no `DEFERRED` and no `LOCAL FRIENDS` statement - or
 * null. deploy_app and verify_app take it when class_name is left out: the
 * name is in the source already, and asking for it twice answered "invalid
 * class name ''" to an agent that had only sent the source. Pure.
 */
export function classNameFromSource(source) {
  const re = /^[ \t]*CLASS[ \t]+([\w/]+)[ \t]+DEFINITION\b([^.]*)\./gim;
  for (const m of String(source || '').matchAll(re)) {
    if (/\b(DEFERRED|LOCAL\s+FRIENDS)\b/i.test(m[2])) continue;
    return m[1].toLowerCase();
  }
  return null;
}

/**
 * `includes` is what the class file had beside it ({ locals_imp: source, ... },
 * lib/source-file.mjs) and replaces what the sandbox holds of them; left out -
 * the source came as text, which says nothing about them - they stay as they
 * are.
 */
export function deployApp({ className, source, description, testclasses, includes }) {
  const cls = classNameOf(className);
  if (!/z2ui5_if_app/i.test(source)) {
    // an app on a base class of its own names the interface nowhere - and is nothing without that class
    const { parent } = classFacts(source);
    if (parent) {
      throw new Error(`source does not name z2ui5_if_app itself - it inherits from ${parent}. One class is deployed without its superclass: `
        + 'deploy the folder that holds both (deploy_folder, or verify_project to check it in one call)');
    }
    throw new Error('source does not implement z2ui5_if_app — an abap2UI5 app is a class with `INTERFACES z2ui5_if_app.`');
  }
  if (!new RegExp(`class\\s+${cls}\\s+definition`, 'i').test(source)) {
    throw new Error(`source does not define CLASS ${cls} DEFINITION — class name and file must match`);
  }
  /* The local test classes, optional: the `.clas.testclasses.abap` include
   * abapGit keeps beside the class. Judged the way the class is - it has to
   * contain a test class - so a pasted main source does not land in the
   * include and fail three steps later inside the transpile. */
  const withTests = typeof testclasses === 'string' && testclasses.trim().length > 0;
  if (testclasses !== undefined && testclasses !== null && typeof testclasses !== 'string') {
    throw new Error('testclasses must be a string: the source of the local test classes (`CLASS ltcl_... FOR TESTING`)');
  }
  if (withTests && !/for\s+testing/i.test(testclasses)) {
    throw new Error('testclasses does not define a test class — it needs `CLASS ... DEFINITION ... FOR TESTING` (see app_guide, chapter 9)');
  }
  const box = sandbox();
  const own = ownObjectOf(cls, box);
  if (own) {
    throw new Error(`${cls} is ${own.owner} own ${own.type} (${own.file}) - a dev app of that name would be a second copy `
      + 'of it beside the original, and the build either fails on the pair or serves yours in its place. Choose another name, '
      + 'e.g. zcl_my_app');
  }
  fs.mkdirSync(box.dir, { recursive: true });
  /* The name gate stops a path in the NAME; this stops a symbolic link in
   * the sandbox itself. The corpus sandbox is src/zz_dev of a checkout, which
   * is untrusted content - a hostile checkout can ship zz_dev/x.clas.abap as a
   * link to a file elsewhere, and the write would clobber that file through
   * the link. A target that resolves outside box.dir is refused
   * (lib/remote.mjs resolvedInside). */
  const sandboxPath = (name) => {
    const at = path.join(box.dir, name);
    if (!resolvedInside(box.dir, at)) {
      throw new Error(`refusing to write ${name} - it resolves, through a symbolic link, outside the dev sandbox ${box.dir}; `
        + 'remove the link (the sandbox is meant to hold plain files this server writes)');
    }
    return at;
  };
  /* and each write opens with O_NOFOLLOW (lib/contain.mjs writeNoFollow):
   * a link in the last component - dangling, or put there after the check -
   * fails the write instead of redirecting it */
  const abapPath = sandboxPath(`${cls}.clas.abap`);
  writeNoFollow(abapPath, source.endsWith('\n') ? source : source + '\n');
  const testPath = sandboxPath(`${cls}.clas.testclasses.abap`);
  if (withTests) writeNoFollow(testPath, testclasses.endsWith('\n') ? testclasses : testclasses + '\n');
  else fs.rmSync(testPath, { force: true }); // a redeploy without tests must not keep stale ones
  if (includes) {
    for (const include of LOCAL_INCLUDES) {
      const at = sandboxPath(`${cls}.clas.${include}.abap`);
      const text = includes[include];
      if (text) writeNoFollow(at, text.endsWith('\n') ? text : text + '\n');
      else fs.rmSync(at, { force: true });
    }
  }
  /* The default names the class. It used to be the constant 'MCP dev app',
   * and abaplint's identical_descriptions (on in app-template's config, the
   * lint of the framework sandbox) then failed every second dev app - so
   * verify_app stopped at deploy for an app with nothing wrong with it. */
  const desc = String(description || `MCP dev app ${cls}`).slice(0, 60).replace(/[<>&]/g, ' ');
  const xml = [
    `<?xml version="1.0" encoding="utf-8"?>`,
    `<abapGit version="v1.0.0" serializer="LCL_OBJECT_CLAS" serializer_version="v1.0.0">`,
    ` <asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0">`,
    `  <asx:values>`,
    `   <VSEOCLASS>`,
    `    <CLSNAME>${cls.toUpperCase()}</CLSNAME>`,
    `    <LANGU>E</LANGU>`,
    `    <DESCRIPT>${desc}</DESCRIPT>`,
    `    <STATE>1</STATE>`,
    `    <CLSCCINCL>X</CLSCCINCL>`,
    `    <FIXPT>X</FIXPT>`,
    `    <UNICODE>X</UNICODE>`,
    // what abapGit writes for a class that carries local test classes
    ...(withTests ? [`    <WITH_UNIT_TESTS>X</WITH_UNIT_TESTS>`] : []),
    `   </VSEOCLASS>`,
    `  </asx:values>`,
    ` </asx:abap>`,
    `</abapGit>`,
    ``,
  ].join('\n');
  // abapGit serializes its XML with a UTF-8 byte order mark, app-template's
  // abaplint.jsonc enables xml_bom, and the sidecar this writes used to have
  // none - the first deploy into the framework sandbox failed its own lint on
  // exactly that (the corpus config never asked)
  writeNoFollow(sandboxPath(`${cls}.clas.xml`), '\uFEFF' + xml);
  return { abapPath, class: cls, testclassesPath: withTests ? testPath : null };
}

/*
 * deploy_folder: the ABAP objects of a directory on this machine - a
 * project's src/, or one package of it - into the dev sandbox in one call.
 * deploy_app takes one app class; an app that has helper classes, an
 * interface, a table or a test double beside it could not be built at all
 * without copying files into the sandbox by hand.
 *
 * Taken: classes (with their includes and sidecar), interfaces, database
 * tables and structures, data elements, domains and table types - the abapGit
 * file names `<name>.<clas|intf|tabl|dtel|doma|ttyp>[.<include>].<abap|xml>`,
 * the set abap2ui5-unit copies. Domains because abapGit leaves the type out of
 * a data element that has one: without the domain its fields have no type, and
 * the lint and the transpile both fail on the table. Everything else (packages, other object types,
 * READMEs) is skipped and listed. The walk does not follow symbolic links,
 * skips node_modules and dot directories, and stops at FOLDER_MAX_OBJECTS
 * objects and FOLDER_MAX_FILE_BYTES per file.
 *
 * All or nothing: every object passes the name gate (classNameOf - the
 * customer namespace, no path) and the own-object gate (no second copy of a
 * framework or corpus class) BEFORE the first file is written. Each target
 * stays inside the sandbox and is written with O_NOFOLLOW, as deploy_app
 * writes. A redeploy replaces an object whole: a file of it the folder no
 * longer has (a test include that was dropped) is removed.
 */
export const FOLDER_MAX_OBJECTS = 300;
export const FOLDER_MAX_FILE_BYTES = 2 * 1024 * 1024;
const FOLDER_OBJECT_FILE = /^([^.\s]+)\.(clas|intf|tabl|dtel|doma|ttyp)(?:\.([a-z_]+))?\.(abap|xml)$/i;
const FOLDER_SOURCE = { clas: 'abap', intf: 'abap', tabl: 'xml', dtel: 'xml', doma: 'xml', ttyp: 'xml' };

/** The objects under `dir`: { objects: [{ name, type, files: [{ path, name }] }], skipped }. Pure over the directory. */
export function folderObjects(dir) {
  const root = path.resolve(String(dir || ''));
  let st;
  try {
    st = fs.statSync(root);
  } catch {
    throw new Error(`no directory ${root} - pass the path of a folder on the machine this server runs on (e.g. a project's src)`);
  }
  if (!st.isDirectory()) throw new Error(`${root} is not a directory - deploy_folder takes a folder; deploy_app takes one class`);
  const objects = new Map();
  const skipped = [];
  let wapa = 0;
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(d, e.name);
      if (e.isSymbolicLink()) {
        skipped.push(`${path.relative(root, p)} (a symbolic link)`);
        continue;
      }
      if (e.isDirectory()) {
        if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
        walk(p);
        continue;
      }
      if (!e.isFile()) continue;
      // a table's rows (lib/test-data.mjs) are a file of the table: <table>.tabl.rows.json in the sandbox,
      // which the transpiler's input filter does not read and the build inserts at boot
      const rows = /^([^.\s]+)\.tabu\.json$/i.exec(e.name);
      const m = rows ? [e.name, rows[1], 'tabl', 'rows', 'json'] : FOLDER_OBJECT_FILE.exec(e.name);
      if (!m) {
        // a BSP's WAPA files are no ABAP object: served, not deployed (lib/bsp.mjs)
        if (/\.wapa\./i.test(e.name)) wapa += 1;
        else if (!/^package\.devc\.xml$/i.test(e.name)) skipped.push(path.relative(root, p));
        continue;
      }
      const [name, type, include, ext] = [m[1].toLowerCase(), m[2].toLowerCase(), m[3] && m[3].toLowerCase(), m[4].toLowerCase()];
      if (fs.statSync(p).size > FOLDER_MAX_FILE_BYTES) {
        throw new Error(`${path.relative(root, p)} is larger than ${FOLDER_MAX_FILE_BYTES / 1024 / 1024} MB - not an ABAP source this server deploys`);
      }
      const key = `${name}.${type}`;
      if (!objects.has(key)) {
        if (objects.size >= FOLDER_MAX_OBJECTS) {
          throw new Error(`more than ${FOLDER_MAX_OBJECTS} objects under ${root} - point deploy_folder at the package the app needs, not a whole repository`);
        }
        objects.set(key, { name, type, files: [] });
      }
      const file = [name, type, include, ext].filter(Boolean).join('.');
      const o = objects.get(key);
      const twice = o.files.find((f) => f.name === file);
      if (twice) throw new Error(`${file} is there twice: ${path.relative(root, twice.path)} and ${path.relative(root, p)}`);
      o.files.push({ path: p, name: file });
    }
  };
  walk(root);
  // a table without rows beside it: its rows in the data folder beside its folder (lib/test-data.mjs)
  for (const o of objects.values()) {
    if (o.type !== 'tabl' || o.files.some((f) => f.name === `${o.name}.tabl.rows.json`)) continue;
    const xml = o.files.find((f) => f.name === `${o.name}.tabl.xml`);
    const rows = xml ? rowsFileOf(xml.path) : null;
    if (rows) o.files.push({ path: rows, name: `${o.name}.tabl.rows.json` });
  }
  const complete = [];
  for (const o of objects.values()) {
    if (o.files.some((f) => f.name === `${o.name}.${o.type}.${FOLDER_SOURCE[o.type]}`)) complete.push(o);
    else skipped.push(...o.files.map((f) => `${path.relative(root, f.path)} (no ${o.name}.${o.type}.${FOLDER_SOURCE[o.type]} beside it)`));
  }
  return { root, objects: complete, skipped, wapa };
}

/* What the source of a global class says about being an app: its superclass,
 * whether it is abstract, whether one of its INTERFACES statements names
 * z2ui5_if_app - alone or in a chained list. Comments are taken out first. */
function classFacts(source) {
  const code = String(source || '').replace(/^\*.*$/gm, '').replace(/"[^\n]*$/gm, '');
  const head = (/\bCLASS\s+\S+\s+DEFINITION\b([^.]*)\./i.exec(code) || ['', ''])[1];
  const parent = /\bINHERITING\s+FROM\s+([^\s.]+)/i.exec(head);
  return {
    parent: parent ? parent[1].toLowerCase() : null,
    abstract: /\bABSTRACT\b/i.test(head),
    implements: [...code.matchAll(/(?<=^|\.)\s*INTERFACES\b\s*:?([^.]*)\./gim)].some((m) => /(?:^|[\s,])z2ui5_if_app(?![\w~])/i.test(m[1])),
  };
}

/**
 * The classes among a folder's `objects` (folderObjects) that can be started:
 * they implement z2ui5_if_app, themselves or through a superclass of the
 * folder, and are not abstract. One regular expression for `INTERFACES
 * z2ui5_if_app` used to decide it, which missed a chained `INTERFACES:` and
 * every app built on a base class - and took the abstract base class itself
 * for the app to boot.
 */
export function appClassesOf(objects) {
  const facts = new Map();
  for (const o of objects) {
    const main = o.type === 'clas' && o.files.find((f) => f.name === `${o.name}.clas.abap`);
    if (main) facts.set(o.name, classFacts(fs.readFileSync(main.path, 'utf8')));
  }
  const isApp = (name) => {
    const seen = new Set();
    for (let at = name; facts.has(at) && !seen.has(at); at = facts.get(at).parent) {
      if (facts.get(at).implements) return true;
      seen.add(at);
    }
    return false;
  };
  return [...facts.keys()].filter((name) => !facts.get(name).abstract && isApp(name));
}

export function deployFolder({ dir }) {
  const { root, objects, skipped, wapa } = folderObjects(dir);
  if (!objects.length && !wapa) {
    throw new Error(`no ABAP object under ${root} - deploy_folder takes the abapGit files of classes, interfaces, tables, data elements, domains and table types`
      + (skipped.length ? ` (skipped: ${skipped.slice(0, 5).join(', ')}${skipped.length > 5 ? ', ...' : ''})` : ''));
  }
  const box = sandbox();
  // every gate before the first write: a refused folder leaves the sandbox as it was
  for (const o of objects) {
    classNameOf(o.name);
    if (o.type === 'clas' || o.type === 'intf') {
      const own = ownObjectOf(o.name, box);
      if (own) {
        throw new Error(`${o.name} is ${own.owner} own ${own.type} (${own.file}) - a dev object of that name would be a second copy `
          + 'of it beside the original; nothing was deployed');
      }
    }
  }
  fs.mkdirSync(box.dir, { recursive: true });
  const target = (name) => {
    const at = path.join(box.dir, name);
    if (!resolvedInside(box.dir, at)) {
      throw new Error(`refusing to write ${name} - it resolves, through a symbolic link, outside the dev sandbox ${box.dir}`);
    }
    return at;
  };
  for (const o of objects) for (const f of o.files) target(f.name);
  let present = [];
  try {
    present = fs.readdirSync(box.dir);
  } catch {
    /* a new sandbox */
  }
  const deployed = [];
  for (const o of objects) {
    const mine = new Set(o.files.map((f) => f.name));
    for (const f of present) {
      const lower = f.toLowerCase();
      if (lower.startsWith(`${o.name}.${o.type}.`) && !mine.has(lower)) fs.rmSync(path.join(box.dir, f), { force: true });
    }
    for (const f of o.files) writeNoFollow(target(f.name), fs.readFileSync(f.path));
    deployed.push({ name: o.name, type: o.type, files: o.files.map((f) => f.name) });
  }
  return { root, dir: box.dir, deployed, apps: appClassesOf(objects), skipped, wapa };
}

/**
 * lint_abap's way to lint a class without deploying it: the sandbox files of
 * `<cls>.clas.*` as they are now (name -> bytes; none when the class is not
 * deployed) ...
 */
export function snapshotClass(className) {
  const cls = classNameOf(className);
  const dir = devDir();
  const files = {};
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return files;
  }
  for (const f of names) {
    if (!f.toLowerCase().startsWith(`${cls}.clas.`)) continue;
    const p = path.join(dir, f);
    if (fs.lstatSync(p).isFile()) files[f] = fs.readFileSync(p);
  }
  return files;
}

/** ... and put back afterwards: every file of the class now in the sandbox
 *  removed, the snapshot's written again - so a lint leaves no class behind
 *  for the next build to fail on, and a deployed one exactly as it was. */
export function restoreClass(className, files) {
  const cls = classNameOf(className);
  const dir = devDir();
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    names = [];
  }
  for (const f of names) {
    if (f.toLowerCase().startsWith(`${cls}.clas.`) && fs.lstatSync(path.join(dir, f)).isFile()) fs.unlinkSync(path.join(dir, f));
  }
  for (const [f, bytes] of Object.entries(files || {})) writeNoFollow(path.join(dir, f), bytes);
}

/** remove_app: the files of a deployed object out of the sandbox; how many. */
export function removeApp(className) {
  return removeObjects(className).files;
}

/**
 * The deployed objects called `name` out of the sandbox: { files, objects } -
 * how many files, and which objects (`zif_x.intf`). Every type deploy_folder
 * writes, not classes alone: a broken interface stayed in the sandbox, stopped
 * the build of every app, and remove_app answered "no such dev app". A data
 * element and its domain usually share a name and go together;
 * `zord_status.doma`, the way deploy_folder and the list name an object, takes
 * that one.
 */
export function removeObjects(name) {
  const typed = /^(.*)\.(clas|intf|tabl|dtel|doma|ttyp)$/i.exec(String(name || ''));
  const obj = classNameOf(typed ? typed[1] : name);
  const types = typed ? [typed[2].toLowerCase()] : Object.keys(FOLDER_SOURCE);
  let removed = 0;
  const objects = new Set();
  /* Every file of the object, not three suffixes: migrate_report's deploy and
   * abap2ui5-unit write a class with all of its includes (locals_imp,
   * locals_def, macros), and a removed class whose include stayed behind was
   * still an object of the sandbox - gone from the deployed-apps list, still
   * in the next build's input, an include without its class. The name passed
   * classNameOf, so it holds no dot: `<name>.clas.` is this class alone. */
  const dir = devDir();
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    /* no sandbox directory yet: nothing deployed */
  }
  for (const f of names) {
    const type = types.find((t) => f.toLowerCase().startsWith(`${obj}.${t}.`));
    if (!type) continue;
    const p = path.join(dir, f);
    if (fs.statSync(p).isFile()) {
      fs.unlinkSync(p);
      removed++;
      objects.add(`${obj}.${type}`);
    }
  }
  // and the copies the incremental build made of them, so the next build
  // does not transpile a class that is no longer deployed. The npm backend
  // keeps no copies: its build reads the sandbox itself and rebuilds apps/
  // whole, which takes a removed app out of it.
  const a2 = a2Local();
  if (a2 && backendKind() === 'checkout') syncDevCopies(a2, { copy: false });
  return { files: removed, objects: [...objects].sort() };
}

/*
 * The dev apps' copies inside the framework's node/downport - what the
 * incremental transpile actually reads.
 *
 * The build used to copy the sandbox in and never take anything out. So
 * after remove_app the class was still in node/downport and build_backend
 * kept failing on it (or kept serving it); a redeploy WITHOUT testclasses
 * left the old `.clas.testclasses.abap` there and its tests kept running;
 * and abap2ui5-unit, which promises to leave a developer's checkout as it
 * found it, left every class it had tested behind.
 *
 * node/downport is also where the framework's OWN downported sources live
 * (at its root too: zcl_sicf, the zcl_tst_* apps), so nothing is deleted by
 * name or pattern. A manifest records the files THIS server put there, and
 * only those are ever removed: a copy whose sandbox source is gone is
 * deleted, a file that was there before (the framework's) is overwritten as
 * before but never owned. A copy an older server left behind, identical to
 * what is being copied now, is adopted. The manifest is a dotfile inside
 * node/downport - the transpiler's glob skips dotfiles, and a prebuilt
 * download or a full build, which recreate the directory, take the manifest
 * away together with every copy it lists.
 */
export const DEV_COPIES = '.abap2ui5-mcp-dev-copies.json';
const COPY_NAME = /^[a-z0-9_]+(\.[a-z0-9_]+)*\.(abap|xml)$/i;

export function syncDevCopies(a2, { copy = true } = {}) {
  const down = path.join(a2, 'node', 'downport');
  if (!fs.existsSync(down)) return { copied: [], removed: [] };
  const manifest = path.join(down, DEV_COPIES);
  let owned = [];
  try {
    const m = JSON.parse(fs.readFileSync(manifest, 'utf8'));
    // a plain file name in that directory, or it is not ours to delete
    owned = (Array.isArray(m.files) ? m.files : []).filter((f) => typeof f === 'string' && COPY_NAME.test(f));
  } catch {
    /* no manifest yet */
  }
  let dir = null;
  try {
    dir = devDir();
  } catch {
    /* no sandbox at all: every copy is stale */
  }
  // the sandbox's package.devc.xml is not an app: copying it overwrote the
  // framework's own node/downport/package.devc.xml, and nothing reads it
  const present = dir && fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((f) => COPY_NAME.test(f) && f !== 'package.devc.xml')
    : [];
  const removed = [];
  for (const f of owned) {
    if (present.includes(f)) continue;
    fs.rmSync(path.join(down, f), { force: true });
    removed.push(f);
  }
  const keep = new Set(owned.filter((f) => present.includes(f)));
  const copied = [];
  const changed = [];
  if (copy) {
    for (const f of present) {
      const src = path.join(dir, f);
      const dst = path.join(down, f);
      /* the corpus sandbox is checkout content: a file there that is a link
       * out of it is not copied into the build (its target would be read,
       * and transpiled, as an app), and a copy never writes through a link
       * in node/downport (lib/contain.mjs) */
      if (!resolvedInside(dir, src) || !resolvedInside(down, dst)) continue;
      const text = fs.readFileSync(src);
      /* a copy that already holds these bytes is left untouched - its
       * mtime is part of the build fingerprint below (checkoutFingerprint),
       * and a rewrite would make every build look like a change */
      let same = false;
      try {
        same = fs.lstatSync(dst).isFile() && fs.readFileSync(dst).equals(text);
      } catch {
        same = false;
      }
      if (!fs.existsSync(dst) || keep.has(f) || same) keep.add(f);
      if (!same) {
        writeNoFollow(dst, text);
        changed.push(f);
      }
      copied.push(f);
    }
  }
  if (keep.size) {
    fs.writeFileSync(manifest, JSON.stringify({
      note: 'Dev-app copies the abap2UI5 MCP server made from its sandbox; it removes each one again once its source is gone. Nothing else in this directory is listed or touched.',
      files: [...keep].sort(),
    }, null, 2) + '\n');
  } else {
    fs.rmSync(manifest, { force: true });
  }
  return { copied, changed, removed };
}

/* The record of the last incremental build, in the checkout's node/output
 * beside the transpiler's init.mjs: the fingerprint of what it was built
 * from, and the init.mjs it wrote (mtime and size) - a prebuilt download,
 * the framework's own build or a full e2e-build replace that file, and the
 * record is then stale whatever its fingerprint says. */
export const CHECKOUT_BUILD_RECORD = '.abap2ui5-mcp-build.json';

/* Everything the incremental transpile's output is a function of, hashed:
 * the dev sandbox by content (buildFingerprint), the transpiler version,
 * the transpile config as it is handed to it, and node/downport - the
 * framework's own sources plus the dev copies - by every file's name, size
 * and mtime (a pull, a downport run, a changed copy all move one); the
 * library folders the config names by their directory mtime (a re-clone).
 * Dotfiles are left out: the dev-copies manifest is rewritten per build. */
export function checkoutFingerprint(a2, config) {
  const down = path.join(a2, 'node', 'downport');
  const stats = [];
  const walk = (dir, rel) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true }).sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0));
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full, `${rel}${e.name}/`);
      else {
        try {
          const st = fs.statSync(full);
          stats.push(`${rel}${e.name}\0${st.size}\0${st.mtimeMs}`);
        } catch {
          /* vanished between readdir and stat: not an input */
        }
      }
    }
  };
  walk(down, '');
  const libs = (config && Array.isArray(config.libs) ? config.libs : []).map((l) => {
    if (!l || !l.folder) return String(l && l.url || '');
    try {
      return `${l.folder}@${fs.statSync(path.join(a2, l.folder)).mtimeMs}`;
    } catch {
      return `${l.folder}@missing`;
    }
  });
  const extra = [JSON.stringify(config || null), ...libs, ...stats].join('\n');
  let inputDir = null;
  try {
    inputDir = devDir();
  } catch {
    inputDir = null;
  }
  return buildFingerprint({ inputDir, transpiler: installedVersion(a2, '@abaplint/transpiler-cli'), core: 'checkout', extra });
}

const initStat = (a2) => {
  try {
    const st = fs.statSync(path.join(a2, 'node', 'output', 'init.mjs'));
    return { mtimeMs: st.mtimeMs, size: st.size };
  } catch {
    return null;
  }
};

/** Does node/output hold the build of exactly this fingerprint? */
export function checkoutBuildUnchanged(a2, fingerprint) {
  let record;
  try {
    record = JSON.parse(fs.readFileSync(path.join(a2, 'node', 'output', CHECKOUT_BUILD_RECORD), 'utf8'));
  } catch {
    return false;
  }
  const now = initStat(a2);
  return Boolean(record && record.fingerprint === fingerprint && now && record.output
    && record.output.mtimeMs === now.mtimeMs && record.output.size === now.size);
}

export function recordCheckoutBuild(a2, fingerprint) {
  try {
    fs.writeFileSync(path.join(a2, 'node', 'output', CHECKOUT_BUILD_RECORD), JSON.stringify({
      note: 'The last incremental build the abap2UI5 MCP server made of the dev sandbox into this folder: a build_backend that finds the same fingerprint answers unchanged.',
      fingerprint,
      output: initStat(a2),
      builtAt: new Date().toISOString(),
    }, null, 2) + '\n');
  } catch {
    /* no record: the next build transpiles, as before */
  }
}

/*
 * The on-disk source of a deployed dev app, plus staleness against the built
 * backend: run_app boots what the last BUILD saw, so a file newer than
 * node/output/init.mjs is a deploy the served backend does not carry yet -
 * exactly the confusion ("I fixed that line, why does the app still crash?")
 * this report exists to end. Same name gate as deploy and remove: the name is
 * validated before it becomes a path, and never steps outside src/zz_dev.
 */
export function readAppSource(className) {
  const cls = classNameOf(className);
  const file = path.join(devDir(), `${cls}.clas.abap`);
  if (!fs.existsSync(file)) return { found: false, class: cls, file };
  /* the name gate stops a path in the name; this stops a symbolic link in the
   * sandbox (a checkout is untrusted content) resolving out of it and handing
   * the client a file the sandbox does not actually hold (lib/remote.mjs) */
  if (!resolvedInside(devDir(), file)) {
    throw new Error(`refusing to read ${cls} - its file resolves, through a symbolic link, outside the dev sandbox ${devDir()}`);
  }
  const st = fs.statSync(file);
  const builtFile = builtMarkerFile();
  const builtSt = builtFile && fs.existsSync(builtFile) ? fs.statSync(builtFile) : null;
  return {
    found: true,
    class: cls,
    file,
    source: fs.readFileSync(file, 'utf8'),
    deployedAt: st.mtime.toISOString(),
    // null when there is no built backend to compare against - unknown, not fresh
    backendBuiltAt: builtSt ? builtSt.mtime.toISOString() : null,
    // against the last build that held it, one that found nothing changed included (lib/build.mjs noteUnchanged)
    staleInBackend: builtSt ? Math.floor(st.mtimeMs) > builtAsOf() : null,
    // the local test classes deployed beside it, if any (run_unit_tests runs them)
    testclasses: fs.existsSync(path.join(devDir(), `${cls}.clas.testclasses.abap`)),
  };
}

/**
 * The dev objects a failed build names: the transpiler stops on the first
 * object that does not compile and names its file (`..., zcl_x.clas.abap:13`).
 * Every deployed dev app is built together, so one app left broken in the
 * sandbox - a deploy whose lint failed still writes the class - stops the
 * build of every other: verify_app of a clean app failed on an older one,
 * and the answer did not say that the class it named was a different app,
 * nor how to take it out. An interface or a dictionary object stops it the
 * same way - a table as `Type of ZTAB-FIELD is VoidType(X)`, without a file.
 * Only names in `devNames` (classes as they are, every other object as
 * `<name>.<type>` or plain) count. Pure.
 */
export function blockingDevObjects(tail, devNames) {
  const dev = new Set((devNames || []).map((n) => n.toLowerCase().replace(/\.[a-z]+$/, '')));
  const out = [];
  for (const m of String(tail || '').matchAll(/([a-z0-9_/#]+)\.(?:clas|intf|tabl|dtel|doma|ttyp)(?:\.[a-z_]+)?\.(?:abap|xml):\d+|^Type of ([a-z0-9_/]+)-\S+ is /gim)) {
    const name = (m[1] || m[2]).toLowerCase().replace(/#/g, '/');
    if (dev.has(name) && !out.includes(name)) out.push(name);
  }
  return out;
}

/** The sentence a failed build gains when it stopped on dev objects. Pure. */
export function blockingSentence(names) {
  if (!names.length) return '';
  const list = names.join(', ');
  return `\n\nThe build stops at ${list} in the dev sandbox. Every deployed dev app is built together, so one that does `
    + 'not compile stops the build for all of them. Fix it and deploy it again, or take it out: '
    + names.map((n) => `remove_app { class_name: "${n}" }`).join(', ') + '.';
}

/** What is deployed besides the classes, as deploy_folder names it:
 *  `zif_x.intf`, `zord_head.tabl`. */
export function listDevObjects() {
  if (!fs.existsSync(devDir())) return [];
  return devObjects(fs.readdirSync(devDir())).filter((o) => !o.endsWith('.clas'));
}

export function listDevApps() {
  if (!fs.existsSync(devDir())) return [];
  return fs
    .readdirSync(devDir())
    .filter((f) => f.endsWith('.clas.abap') && !f.endsWith('.clas.testclasses.abap'))
    .map((f) => f.replace('.clas.abap', ''));
}
