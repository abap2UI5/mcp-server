/*
 * playground-link - an app as a link to the browser playground.
 *
 * abap2UI5/browser-playground runs an abap2UI5 app in a browser tab: the
 * framework transpiled, the ABAP of the link compiled beside it, no system
 * and no server. Its share link carries the source in the URL fragment - one
 * version character, then base64url of the raw deflate of a JSON array of
 * { name, source } (its src/share/share.mjs) - so a link is something this
 * server can write from files on disk: the person opens it and has the
 * running app and its source in an editor, without a build here and without
 * a browser on this machine.
 *
 * The playground's rules are mirrored, not imported (its src/editor/files.mjs):
 * a file is named as abapGit names it, lower case; the FIRST file's class is
 * the one that starts; an include or a table's rows need their owner in the
 * set. A fragment the playground cannot read does not fail loudly there - it
 * opens its own sample with a note - so what would not be read is refused
 * here.
 *
 * The fragment never reaches a server: the browser keeps it. It is still the
 * whole source, in a URL - what is pasted into a chat is published there.
 *
 * Pure apart from filesOfFolder's reads.
 */
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { rowsFileOf } from './test-data.mjs';
import { appsAmong } from './app-class.mjs';

export const PLAYGROUND_URL = 'https://abap2ui5.github.io/browser-playground/';
/** The format's version: 2 is a JSON array of files (1 was one bare source). */
export const LINK_VERSION = '2';
/** Past this a chat client or a mail program may cut the URL, and a cut fragment decodes to nothing. */
export const LINK_LONG = 2000;
/** The most source a link carries: the playground gives up past 8 MB inflated, and a URL of megabytes is no link. */
export const LINK_MAX_SOURCE = 1024 * 1024;
export const LINK_MAX_FILES = 40;
export const VIEWS = ['editor', 'app', 'full'];

const OBJECT = /^([a-z][a-z0-9_]*)\.(clas|intf)\.abap$/;
const INCLUDE = /^([a-z][a-z0-9_]*)\.clas\.(testclasses|locals_imp|locals_def)\.abap$/;
const TABLE = /^([a-z][a-z0-9_]*)\.tabl\.xml$/;
const ROWS = /^([a-z][a-z0-9_]*)\.tabu\.json$/;

/** The file an include or a table's rows belong to, or null. */
export function ownerOf(name) {
  if (INCLUDE.test(name)) return name.replace(/\.clas\.[a-z_]+\.abap$/, '.clas.abap');
  if (ROWS.test(name)) return name.replace(/\.tabu\.json$/, '.tabl.xml');
  return null;
}

/** Whether the playground takes a file of this name. */
export const isLinkFile = (name) => OBJECT.test(name) || INCLUDE.test(name) || TABLE.test(name) || ROWS.test(name);

/** The class a source defines (its first `CLASS <name> DEFINITION`), lower case, or null. */
export function classOf(source) {
  const m = /^[ \t]*CLASS\s+([A-Za-z_][\w]*)\s+DEFINITION\b/im.exec(String(source || ''));
  return m ? m[1].toLowerCase() : null;
}

/**
 * The files in the order a link carries them: the start class first, then
 * the rest by name. Throws a sentence when the set is not one the playground
 * opens. `startClass` (lower case, optional) names the class to start; left
 * out it is the one class that implements z2ui5_if_app, or the only class.
 */
export function orderFiles(files, startClass = null) {
  if (!Array.isArray(files) || !files.length) throw new Error('no file to link - pass a class');
  if (files.length > LINK_MAX_FILES) throw new Error(`${files.length} files - a link carries at most ${LINK_MAX_FILES}; build_static makes a site of a whole project`);
  const names = files.map((f) => f.name);
  for (const f of files) {
    if (typeof f.name !== 'string' || !isLinkFile(f.name)) {
      throw new Error(`'${String(f.name).slice(0, 80)}' is not a name the playground opens - a lower-case object name, then .clas.abap, .intf.abap, `
        + '.clas.testclasses.abap, .clas.locals_imp.abap, .clas.locals_def.abap, .tabl.xml or .tabu.json');
    }
    if (typeof f.source !== 'string') throw new Error(`${f.name} has no source`);
    if (names.indexOf(f.name) !== names.lastIndexOf(f.name)) throw new Error(`${f.name} is there twice`);
    const owner = ownerOf(f.name);
    if (owner && !names.includes(owner)) throw new Error(`${f.name} belongs to ${owner}, which is not among the files`);
  }
  const size = files.reduce((n, f) => n + Buffer.byteLength(f.source), 0);
  if (size > LINK_MAX_SOURCE) throw new Error(`${size} bytes of source - more than the ${LINK_MAX_SOURCE} a link carries; build_static makes a site of a project`);
  const classes = files.filter((f) => /\.clas\.abap$/.test(f.name));
  let start;
  if (startClass) {
    start = classes.find((f) => f.name === `${String(startClass).toLowerCase()}.clas.abap`);
    if (!start) throw new Error(`${String(startClass).toLowerCase()} is no class among the files (${classes.map((f) => f.name.replace(/\.clas\.abap$/, '')).join(', ') || 'none'})`);
  } else {
    const startable = appsAmong(new Map(classes.map((f) => [f.name.replace(/\.clas\.abap$/, ''), f.source])));
    const apps = classes.filter((f) => startable.includes(f.name.replace(/\.clas\.abap$/, '')));
    if (apps.length === 1) [start] = apps;
    else if (classes.length === 1) [start] = classes;
    else if (!classes.length) throw new Error('no class among the files - the playground starts a class');
    else {
      throw new Error(`${apps.length ? `${apps.length} classes implement z2ui5_if_app` : 'no class implements z2ui5_if_app'} - `
        + `name the one to start with class_name (${(apps.length ? apps : classes).map((f) => f.name.replace(/\.clas\.abap$/, '')).join(', ')})`);
    }
  }
  const rest = files.filter((f) => f !== start).sort((a, b) => a.name.localeCompare(b.name));
  return [start, ...rest];
}

/** The fragment of a link for `files` ({ name, source }), in the order given. */
export function encodeFiles(files) {
  const payload = JSON.stringify(files.map(({ name, source }) => ({ name, source })));
  return LINK_VERSION + zlib.deflateRawSync(Buffer.from(payload, 'utf8'), { level: 9 }).toString('base64url');
}

/** The files a fragment carries - what the playground reads back (its decodeFiles), for a check of what was written. */
export function decodeFragment(fragment) {
  if (typeof fragment !== 'string' || fragment[0] !== LINK_VERSION) throw new Error('not a version 2 playground fragment');
  return JSON.parse(zlib.inflateRawSync(Buffer.from(fragment.slice(1), 'base64url')).toString('utf8'));
}

/**
 * The link for `files`: { url, length, files, startClass, view, long }.
 * `view`: editor (the playground, source beside the app), app (the app with
 * the playground's bar) or full (the app alone).
 */
export function playgroundLink({ files, startClass = null, view = 'editor', base = PLAYGROUND_URL } = {}) {
  const ordered = orderFiles(files, startClass);
  const fragment = encodeFiles(ordered);
  const url = `${base}${view === 'editor' ? '' : `?view=${view}`}#${fragment}`;
  return {
    url,
    length: url.length,
    view,
    startClass: ordered[0].name.replace(/\.clas\.abap$/, ''),
    files: ordered.map((f) => f.name),
    long: url.length > LINK_LONG,
  };
}

/**
 * The files of a folder a link can carry, and what it leaves out:
 * { files: [{ name, source }], skipped: [relative paths] }. Reads below
 * `dir`, without node_modules, dot folders and symbolic links; a sidecar
 * (.clas.xml) is not needed - the playground writes its own.
 */
export function filesOfFolder(dir) {
  const root = path.resolve(String(dir || ''));
  let st;
  try {
    st = fs.statSync(root);
  } catch {
    throw new Error(`no folder ${root}`);
  }
  if (!st.isDirectory()) throw new Error(`${root} is not a folder - pass file for one class`);
  const files = [];
  const skipped = [];
  const tables = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(d, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        if (e.name !== 'node_modules' && !e.name.startsWith('.')) walk(p);
        continue;
      }
      if (!e.isFile()) continue;
      const name = e.name.toLowerCase();
      if (/\.(clas|intf)\.xml$/.test(name) || name === 'package.devc.xml') continue; // sidecars: the playground writes its own
      if (!isLinkFile(name)) {
        skipped.push(path.relative(root, p));
        continue;
      }
      if (files.length >= LINK_MAX_FILES) throw new Error(`more than ${LINK_MAX_FILES} files under ${root} - a link carries one app; build_static makes a site of a project`);
      if (fs.statSync(p).size > LINK_MAX_SOURCE) throw new Error(`${path.relative(root, p)} is larger than a link carries`);
      const text = fs.readFileSync(p, 'utf8');
      files.push({ name, source: text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text });
      if (TABLE.test(name)) tables.push(p);
    }
  };
  walk(root);
  // a table's rows from the data folder beside its folder, where test_data writes them (lib/test-data.mjs)
  for (const t of tables) {
    const name = path.basename(t).toLowerCase().replace(/\.tabl\.xml$/, '.tabu.json');
    if (files.some((f) => f.name === name)) continue;
    const rows = rowsFileOf(t);
    if (!rows) continue;
    if (files.length >= LINK_MAX_FILES) throw new Error(`more than ${LINK_MAX_FILES} files under ${root} - a link carries one app; build_static makes a site of a project`);
    const text = fs.readFileSync(rows, 'utf8');
    files.push({ name, source: text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text });
  }
  return { files, skipped };
}
