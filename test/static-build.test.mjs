// build_static: the pure parts - which folder a site may be written to, and
// the bundle's options (the shims, the names kept, the start class). The
// build itself installs from the registry and transpiles; it was run end to
// end against a static host under /<repo>/ when it was written (CHANGELOG).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { outProblem, startSite, bundleOptions, SITE_MARKER, STATIC_TOOLS, ENCODED_PATHS } from '../lib/static-build.mjs';

test('the site folder: new, empty or an earlier build_static\'s - never the project or a folder of somebody\'s own', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'static-'));
  const project = path.join(base, 'src');
  fs.mkdirSync(project);
  assert.equal(outProblem(path.join(base, 'site'), project), null, 'a new folder');
  fs.mkdirSync(path.join(base, 'empty'));
  assert.equal(outProblem(path.join(base, 'empty'), project), null, 'an empty one');
  fs.mkdirSync(path.join(base, 'docs'));
  fs.writeFileSync(path.join(base, 'docs', 'index.md'), '# mine');
  assert.match(outProblem(path.join(base, 'docs'), project), /not empty and no earlier build_static wrote it/);
  fs.writeFileSync(path.join(base, 'docs', SITE_MARKER), '{}');
  assert.equal(outProblem(path.join(base, 'docs'), project), null, 'one a build wrote');
  assert.match(outProblem(project, project), /holds the project itself/);
  assert.match(outProblem(base, project), /holds the project itself/);
  assert.match(outProblem(path.join(project, 'site'), project), /inside the folder being built/);
});

test('the site folder is emptied before it is written, whatever its marker says - a link in it goes, its target stays', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'static-'));
  const site = path.join(base, 'site');
  fs.mkdirSync(path.join(site, 'resources'), { recursive: true });
  fs.writeFileSync(path.join(base, 'victim'), 'mine');
  fs.writeFileSync(path.join(site, SITE_MARKER), 'not json');
  fs.symlinkSync(path.join(base, 'victim'), path.join(site, 'index.html'));
  startSite(site);
  assert.deepEqual(fs.readdirSync(site), [SITE_MARKER]);
  assert.equal(fs.readFileSync(path.join(base, 'victim'), 'utf8'), 'mine');
  startSite(path.join(base, 'new'));
  assert.ok(fs.statSync(path.join(base, 'new')).isDirectory());
  fs.rmSync(base, { recursive: true, force: true });
});

test('a build that stopped leaves a folder the next one may write, and the changes against the last finished one', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'static-'));
  const project = path.join(base, 'src');
  const site = path.join(base, 'my site');
  fs.mkdirSync(project);
  startSite(site);
  fs.writeFileSync(path.join(site, 'app.js'), 'half');
  assert.equal(outProblem(site, project), null, 'the unfinished build is known as one');
  const marker = () => JSON.parse(fs.readFileSync(path.join(site, SITE_MARKER), 'utf8'));
  assert.equal(marker().files, undefined, 'nothing was finished yet');
  // a finished build, then one that stops: what the finished one wrote is still what is compared
  const previous = { files: { 'app.js': 'aa' }, builtAt: '2027-01-01T00:00:00.000Z', ui5Key: 'k', ui5Report: { files: 1 } };
  fs.mkdirSync(path.join(site, 'resources'));
  startSite(site, { previous });
  assert.deepEqual(marker().files, previous.files);
  assert.equal(marker().ui5Key, undefined, 'its UI5 is gone, and a half collected one must not pass for it');
  assert.deepEqual(fs.readdirSync(site), [SITE_MARKER]);
  fs.mkdirSync(path.join(site, 'resources'));
  startSite(site, { previous, keepUi5: true });
  assert.equal(marker().ui5Key, 'k');
  assert.ok(fs.existsSync(path.join(site, 'resources')));
});

test('a repository in the site folder outlives a rebuild, and an empty one may be built into', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'static-'));
  const project = path.join(base, 'src');
  const site = path.join(base, 'pages');
  fs.mkdirSync(project);
  fs.mkdirSync(path.join(site, '.git'), { recursive: true });
  fs.writeFileSync(path.join(site, '.git', 'HEAD'), 'ref: refs/heads/gh-pages\n');
  assert.equal(outProblem(site, project), null);
  startSite(site);
  fs.writeFileSync(path.join(site, 'app.js'), 'old');
  startSite(site, { previous: { files: {} } });
  assert.ok(fs.existsSync(path.join(site, '.git', 'HEAD')));
  assert.ok(!fs.existsSync(path.join(site, 'app.js')));
});

test('the bundle: the Node stand-ins, the names kept for RTTI, the start class upper case', () => {
  const o = bundleOptions({ target: '/rt/static', tools: '/tools/node_modules', runtime: '/rt/node_modules', outfile: '/out/app.js', startClass: 'zcl_app', ui5: '1.136.11' });
  assert.equal(o.keepNames, true);
  assert.equal(o.format, 'esm');
  assert.equal(o.platform, 'browser');
  assert.match(o.alias.zlib, /zlib-shim\.mjs$/);
  assert.match(o.alias.crypto, /crypto-shim\.mjs$/);
  assert.match(o.alias.fs, /empty\.mjs$/);
  assert.equal(o.alias['abap2ui5-static:init'], path.join('/rt/static', 'init.mjs'));
  assert.deepEqual(JSON.parse(o.define.__A2UI5_STATIC__), { startClass: 'ZCL_APP', ui5: '1.136.11' });
  assert.deepEqual(o.nodePaths, ['/tools/node_modules', '/rt/node_modules']);
  assert.ok(o.plugins.includes(ENCODED_PATHS));
  for (const v of Object.values(STATIC_TOOLS)) assert.match(v, /^\d+\.\d+\.\d+$/, 'exact versions only');
});

test('an URL-encoded import (a namespaced object) is resolved to its file', () => {
  let hook;
  ENCODED_PATHS.setup({ onResolve: (opts, fn) => { hook = { opts, fn }; } });
  assert.ok(hook.opts.filter.test('./open-abap-core/%23ui2%23cl_json.clas.mjs'));
  assert.deepEqual(hook.fn({ path: './open-abap-core/%23ui2%23cl_json.clas.mjs', resolveDir: '/out' }), { path: path.resolve('/out', 'open-abap-core', '#ui2#cl_json.clas.mjs') });
  assert.equal(hook.fn({ path: 'pkg/%23x', resolveDir: '/out' }), undefined);
});
