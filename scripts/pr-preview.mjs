#!/usr/bin/env node
/*
 * abap2ui5-preview - the pull-request preview's two jobs (lib/pr-preview.mjs
 * says why there are two). Run by .github/workflows/pr-preview-build.yml and
 * pr-preview-comment.yml; at a terminal for a look at what they would post.
 *
 *   abap2ui5-preview shoot --head <dir> [--base <dir>] --changed <list file> --out <dir>
 *                          --pr <n> --head-sha <sha> --base-sha <sha> [--paths src] [--wipe-sandbox]
 *     UNTRUSTED side. Every changed *.clas.abap under --paths that implements
 *     z2ui5_if_app is photographed at the base and at the head - the tree's
 *     objects deployed (deploy_folder's code), the backend built, the app
 *     booted (run_app's code) - and given its playground link; <out> gets
 *     manifest.json and <class>-before.png / <class>-after.png. The dev
 *     sandbox is emptied before each side, so a class only the base has is
 *     not built with the head: that needs --wipe-sandbox, or CI=true.
 *
 *   abap2ui5-preview comment --in <dir> --out <dir> --image-base <url>
 *                            [--private true|false] [--links auto|always|never] [--run-url <url>]
 *     TRUSTED side. Reads <in> as data: the manifest checked field by field,
 *     each picture checked for being a bounded PNG; writes <out>/body.md (the
 *     comment), <out>/pr.txt, <out>/head-sha.txt and the checked pictures
 *     under <out>/pictures/ - nothing else of <in> is passed on.
 *
 * Exit 0 on success, 2 on a refusal or a failure.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { changedClassFiles, changedApps, buildReason, classOfFile, checkManifest, commentBody, linkPolicy, MANIFEST_VERSION, MAX_APPS } from '../lib/pr-preview.mjs';
import { superclassesOf } from '../lib/app-class.mjs';

const TOOL = 'abap2ui5-preview';
const COMMENT_MAX = 60_000;

export function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  const opts = { cmd, paths: [] };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === '--wipe-sandbox') opts.wipe = true;
    else if (a === '--paths') opts.paths.push(rest[++i]);
    else if (a.startsWith('--')) opts[a.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = rest[++i];
    else throw new Error(`unexpected argument ${a}`);
  }
  if (!opts.paths.length) opts.paths = ['src'];
  return opts;
}

/* The files a playground link of a class carries: the class and its includes beside it. */
export function linkFiles(classFile) {
  const files = [{ name: path.basename(classFile).toLowerCase(), source: fs.readFileSync(classFile, 'utf8').replace(/^\uFEFF/, '') }];
  for (const include of ['testclasses', 'locals_def', 'locals_imp']) {
    const at = classFile.replace(/\.clas\.abap$/i, `.clas.${include}.abap`);
    if (fs.lstatSync(at, { throwIfNoEntry: false })?.isFile()) files.push({ name: path.basename(at).toLowerCase(), source: fs.readFileSync(at, 'utf8').replace(/^\uFEFF/, '') });
  }
  return files;
}

/** The file of every class under the paths of a checkout, by lower-case
 *  class name. Symbolic links are not followed: the checkout is the pull
 *  request's. */
export function classFiles(dir, paths) {
  const files = new Map();
  const walk = (d) => {
    let entries = [];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return; // a path one side does not have
    }
    for (const e of entries) {
      const at = path.join(d, e.name);
      if (e.isDirectory()) {
        if (e.name !== 'node_modules' && !e.name.startsWith('.')) walk(at);
      } else if (e.isFile() && /^[^.]+\.clas\.abap$/i.test(e.name)) {
        files.set(classOfFile(at), at);
      }
    }
  };
  for (const p of paths) walk(path.join(dir, p));
  return files;
}

/** Their sources, as lib/app-class.mjs judges them. */
export const sourcesOf = (files) => new Map([...files].map(([name, file]) => [name, fs.readFileSync(file, 'utf8')]));

async function shoot(opts) {
  for (const k of ['head', 'changed', 'out', 'pr', 'headSha', 'baseSha']) if (!opts[k]) throw new Error(`--${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)} is required`);
  if (!opts.wipe && process.env.CI !== 'true') throw new Error('shoot empties the dev sandbox before each side - pass --wipe-sandbox (CI=true implies it)');
  // the runtime is imported here: `comment` needs none of it
  const { deployFolder, buildBackend, startBackend, stopBackend, runApp, sandbox } = await import('../lib/runtime.mjs');
  const { playgroundLink } = await import('../lib/playground-link.mjs');
  const out = path.resolve(opts.out);
  fs.mkdirSync(out, { recursive: true });
  const changed = fs.readFileSync(opts.changed, 'utf8').split('\n');
  const candidates = changedClassFiles(changed, opts.paths);
  const sides = [['before', opts.base], ['after', opts.head]].filter(([, dir]) => dir);
  const headFiles = classFiles(opts.head, opts.paths);
  const headSources = sourcesOf(headFiles);
  const appFiles = changedApps(candidates, [headSources, ...(opts.base ? [sourcesOf(classFiles(opts.base, opts.paths))] : [])]);
  const apps = appFiles
    .slice(0, MAX_APPS)
    .map((file) => ({ class: classOfFile(file), file }));
  for (const app of apps) {
    const at = path.join(opts.head, app.file);
    if (headFiles.get(app.class) !== at) continue; // gone from the head, or a link there
    // with the base classes it inherits from: the playground has nothing but the link
    const files = [at, ...superclassesOf(headSources, app.class).map((name) => headFiles.get(name))].flatMap(linkFiles);
    app.link = playgroundLink({ files, startClass: app.class, view: 'app' }).url;
  }
  for (const [side, dir] of sides) {
    const box = sandbox().dir;
    for (const e of fs.existsSync(box) ? fs.readdirSync(box) : []) if (e !== 'package.devc.xml') fs.rmSync(path.join(box, e), { recursive: true, force: true });
    const present = apps.filter((a) => fs.existsSync(path.join(dir, a.file)));
    for (const a of apps) if (!present.includes(a)) a[side] = { missing: true };
    if (!present.length) continue;
    try {
      for (const p of opts.paths) if (fs.existsSync(path.join(dir, p))) deployFolder({ dir: path.join(dir, p) });
      const built = await buildBackend({ mode: 'auto', withLint: false, onLine: () => {} });
      if (!built.ok) throw new Error(`the build failed: ${buildReason(built.tail)}`);
      await startBackend();
      for (const a of present) {
        const r = await runApp({ className: a.class, timeoutMs: 90000, viewport: { width: 1280, height: 800 } });
        if (r.base64) {
          fs.writeFileSync(path.join(out, `${a.class}-${side}.png`), Buffer.from(r.base64, 'base64'));
          a[side] = { picture: `${a.class}-${side}.png`, ...(r.ok === false && r.errors && r.errors.length ? { error: String(r.errors[0]).slice(0, 300) } : {}) };
        } else {
          a[side] = { error: String((r.errors && r.errors[0]) || 'no picture').slice(0, 300) };
        }
      }
    } catch (e) {
      for (const a of present) if (!a[side]) a[side] = { error: String((e && e.message) || e).split('\n')[0].slice(0, 300) };
    } finally {
      await stopBackend().catch(() => {});
    }
  }
  const manifest = { manifestVersion: MANIFEST_VERSION, pr: Number(opts.pr), headSha: opts.headSha, baseSha: opts.baseSha, apps, omitted: appFiles.length - apps.length };
  fs.writeFileSync(path.join(out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  process.stderr.write(`${TOOL}: ${apps.length} app(s) - ${apps.map((a) => a.class).join(', ') || 'none changed'}\n`);
  for (const a of apps) for (const [side] of sides) if (a[side] && a[side].error) process.stderr.write(`${TOOL}: ${a.class} ${side}: ${a[side].error.replace(/\s+/g, ' ')}\n`);
  return 0;
}

function comment(opts) {
  for (const k of ['in', 'out', 'imageBase']) if (!opts[k]) throw new Error(`--${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)} is required`);
  if (!/^https:\/\/[A-Za-z0-9.-]+\/[A-Za-z0-9._~%/-]*$/.test(opts.imageBase)) throw new Error('--image-base must be an https URL');
  const src = path.resolve(opts.in);
  const readPicture = (name) => {
    const at = path.join(src, name);
    try {
      const st = fs.lstatSync(at);
      return st.isFile() ? fs.readFileSync(at) : null; // never through a symbolic link of the artifact
    } catch {
      return null;
    }
  };
  const manifest = checkManifest(JSON.parse(fs.readFileSync(path.join(src, 'manifest.json'), 'utf8')), readPicture);
  const out = path.resolve(opts.out);
  fs.mkdirSync(path.join(out, 'pictures'), { recursive: true });
  for (const a of manifest.apps) {
    for (const s of [a.before, a.after]) if (s && s.picture) fs.writeFileSync(path.join(out, 'pictures', s.picture), readPicture(s.picture));
  }
  const policy = linkPolicy(opts.links, opts.private === 'true');
  const base = opts.imageBase.replace(/\/?$/, '/');
  const render = (links, note) => commentBody(manifest, { imageUrl: (name) => base + name, links, note, runUrl: opts.runUrl || null });
  let body = render(policy.links, policy.note);
  // a comment holds 65,536 characters; the links are what makes it long
  if (body.length > COMMENT_MAX) body = render(false, 'The playground links are left out: together they are longer than a comment holds.');
  fs.writeFileSync(path.join(out, 'body.md'), `${body}\n`);
  fs.writeFileSync(path.join(out, 'pr.txt'), String(manifest.pr));
  fs.writeFileSync(path.join(out, 'head-sha.txt'), manifest.headSha);
  return 0;
}

async function main(argv) {
  const opts = parseArgs(argv);
  if (opts.cmd === 'shoot') return shoot(opts);
  if (opts.cmd === 'comment') return comment(opts);
  process.stdout.write(`${TOOL} shoot ... | comment ... (see the header of scripts/pr-preview.mjs)\n`);
  return opts.cmd === '--help' || opts.cmd === '-h' ? 0 : 2;
}

function isMain() {
  try {
    return fs.realpathSync(path.resolve(process.argv[1])) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
}

if (isMain()) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (e) => {
    process.stderr.write(`${TOOL}: ${(e && e.message) || e}\n`);
    process.exit(2);
  });
}
