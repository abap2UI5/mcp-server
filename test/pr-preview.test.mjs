// lib/pr-preview.mjs and scripts/pr-preview.mjs: the pull-request preview's
// pure half - which changed files are apps, the check of what the untrusted
// build hands the trusted comment job, the link policy and the comment.
// Sibling-free. The shoot itself (two sides deployed, built and photographed)
// was run on the flight demo when it was written (CHANGELOG); the workflows
// have not run on GitHub yet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { changedClassFiles, changedApps, buildReason, classOfFile, checkManifest, commentBody, linkPolicy, MARKER } from '../lib/pr-preview.mjs';
import { superclassesOf } from '../lib/app-class.mjs';
import { parseArgs, classFiles, linkFiles, sourcesOf } from '../scripts/pr-preview.mjs';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const SHA = 'a'.repeat(40);
const LINK = 'https://abap2ui5.github.io/browser-playground/?view=app#2AbC_-x';
const good = () => ({
  manifestVersion: 1, pr: 7, headSha: SHA, baseSha: 'b'.repeat(40),
  apps: [{ class: 'zcl_app', file: 'src/zcl_app.clas.abap', link: LINK, before: { picture: 'zcl_app-before.png' }, after: { picture: 'zcl_app-after.png' } }],
});

test('the app class files among the changed paths: classes under the paths, no includes', () => {
  assert.deepEqual(changedClassFiles([
    'src/zcl_a.clas.abap', 'src/zcl_a.clas.testclasses.abap', 'src/zcl_a.clas.xml', 'README.md',
    'other/zcl_b.clas.abap', 'src/sub/zcl_c.clas.abap', 'src/zcl_a.clas.abap', '',
  ]), ['src/sub/zcl_c.clas.abap', 'src/zcl_a.clas.abap']);
  assert.deepEqual(changedClassFiles(['other/zcl_b.clas.abap'], ['.']), ['other/zcl_b.clas.abap']);
  assert.equal(classOfFile('src/ZCL_A.clas.abap'), 'zcl_a');
});

test('which changed classes are apps: on either side, a chained INTERFACES and an untouched base class included', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'a2ui5-preview-'));
  const w = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  try {
    w('head/src/zcl_plain.clas.abap', 'CLASS zcl_plain DEFINITION. PUBLIC SECTION. INTERFACES z2ui5_if_app.');
    w('head/src/zcl_run.clas.abap', 'CLASS zcl_run DEFINITION. PUBLIC SECTION. INTERFACES if_oo_adt_classrun.');
    w('head/src/ui/ZCL_CHAIN.clas.abap', 'CLASS zcl_chain DEFINITION PUBLIC.\n  PUBLIC SECTION.\n    INTERFACES:\n      zif_x,\n      z2ui5_if_app.\nENDCLASS.');
    w('head/src/zcl_base.clas.abap', 'CLASS zcl_base DEFINITION ABSTRACT.\n  PUBLIC SECTION.\n    INTERFACES z2ui5_if_app.\nENDCLASS.');
    w('head/src/ui/zcl_list.clas.abap', 'CLASS zcl_list DEFINITION INHERITING FROM zcl_base.\nENDCLASS.');
    w('base/src/zcl_gone.clas.abap', 'CLASS zcl_gone DEFINITION. PUBLIC SECTION. INTERFACES z2ui5_if_app.');
    const sides = ['base', 'head'].map((side) => sourcesOf(classFiles(path.join(root, side), ['src', 'nowhere'])));
    assert.deepEqual(changedApps([
      'src/ui/ZCL_CHAIN.clas.abap', 'src/ui/zcl_list.clas.abap', 'src/zcl_base.clas.abap', 'src/zcl_gone.clas.abap', 'src/zcl_plain.clas.abap', 'src/zcl_run.clas.abap',
    ], sides), ['src/ui/ZCL_CHAIN.clas.abap', 'src/ui/zcl_list.clas.abap', 'src/zcl_gone.clas.abap', 'src/zcl_plain.clas.abap']);
    assert.deepEqual(superclassesOf(sides[1], 'zcl_list'), ['zcl_base'], 'what its playground link has to carry too');
    assert.deepEqual(superclassesOf(sides[1], 'zcl_plain'), []);
    // the comment job loads this module with a write token: nothing but strings behind it
    const lib = (f) => fs.readFileSync(new URL(`../lib/${f}`, import.meta.url), 'utf8');
    assert.deepEqual([...lib('pr-preview.mjs').matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1]), ['path', './app-class.mjs']);
    assert.doesNotMatch(lib('app-class.mjs'), /^\s*import\b|\bimport\(/m);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a manifest is taken only in its shape: names, commits, links and pictures checked', () => {
  const pics = { 'zcl_app-before.png': PNG, 'zcl_app-after.png': PNG };
  const read = (n) => pics[n] || null;
  assert.equal(checkManifest(good(), read).apps[0].link, LINK);
  const bad = (change, re) => {
    const m = good();
    change(m);
    assert.throws(() => checkManifest(m, read), re);
  };
  bad((m) => { m.pr = '7; rm -rf /'; }, /pr/);
  bad((m) => { m.headSha = 'main'; }, /headSha/);
  bad((m) => { m.apps[0].class = 'zcl_app"><script>'; }, /class/);
  bad((m) => { m.apps[0].file = 'src/../../etc/x.clas.abap'; }, /file/);
  bad((m) => { m.apps[0].link = 'https://evil.example/#2abc'; }, /link/);
  bad((m) => { m.apps[0].link = `${LINK})[x](https://evil.example`; }, /link/);
  bad((m) => { m.apps[0].after.picture = '../secret.png'; }, /picture/);
  bad((m) => { m.apps = Array.from({ length: 11 }, () => m.apps[0]); }, /at most/);
  assert.throws(() => checkManifest(good(), (n) => (n.endsWith('after.png') ? Buffer.from('<svg/>') : PNG)), /no PNG/);
  const m = good();
  m.apps[0].after = { error: 'boom `x` <b>\n' };
  assert.equal(checkManifest(m, read).apps[0].after.error, 'boom  x   b  ');
});

test('a class of the Y namespace is an app like any other', () => {
  const m = good();
  m.apps = [{ class: 'ycl_app', file: 'src/ycl_app.clas.abap', after: { picture: 'ycl_app-after.png' } }];
  assert.equal(checkManifest(m, () => PNG).apps[0].class, 'ycl_app');
  m.apps[0].class = 'xcl_app';
  assert.throws(() => checkManifest(m, () => PNG), /no class name/);
});

test('an error is shown beside the picture too, as code: no link, no mention, no end of the cell', () => {
  const m = good();
  m.apps[0].before = { error: 'no | such @octocat [x](https://evil.example)' };
  m.apps[0].after.error = 'Application Error';
  const body = commentBody(checkManifest(m, () => PNG), { imageUrl: (n) => n, links: false });
  const row = body.split('\n').find((l) => l.startsWith('| did not boot'));
  assert.equal(row, '| did not boot: `no   such @octocat [x](https://evil.example)` | <img src="zcl_app-after.png" width="400" alt="zcl_app after"><br>with an error: `Application Error` |');
});

test('a failed build says why, and apps past the limit are counted', () => {
  assert.equal(buildReason([
    'transpile: 2 dev object(s)', 'Error: check_syntax, "x" not found, zcl_a.clas.abap:7', 'npm build: the transpiler exited 1:', 'Error: check_syntax',
  ].join('\n')), 'Error: check_syntax, "x" not found, zcl_a.clas.abap:7');
  assert.equal(buildReason('npm build: Error: one\nlast'), 'npm build: Error: one');
  assert.equal(buildReason('one\nbuild in progress\n'), 'build in progress');
  assert.equal(buildReason(undefined), 'no reason given');
  const shown = (omitted) => commentBody(checkManifest({ ...good(), ...(omitted === undefined ? {} : { omitted }) }, () => PNG), { imageUrl: (n) => n, links: false });
  assert.match(shown(3), /3 more changed apps not shown/);
  assert.match(shown(1), /1 more changed app not shown/);
  assert.doesNotMatch(shown(undefined), /not shown/, 'a manifest of an older version has no count');
  assert.throws(() => shown('<b>'), /omitted/);
});

test('links: on a public repository, not on a private one unless always, and the comment says which', () => {
  assert.deepEqual(linkPolicy('auto', false), { links: true, note: null });
  assert.equal(linkPolicy('auto', true).links, false);
  assert.match(linkPolicy('auto', true).note, /private/);
  assert.equal(linkPolicy('always', true).links, true);
  assert.match(linkPolicy('always', true).note, /reads the code/);
  assert.equal(linkPolicy('never', false).links, false);
});

test('the comment: its marker first, before and after side by side, a link only when allowed', () => {
  const m = checkManifest(good(), () => PNG);
  const body = commentBody(m, { imageUrl: (n) => `https://github.com/o/r/raw/previews/1/${n}`, links: true });
  assert.ok(body.startsWith(MARKER));
  assert.match(body, /\| <img src="https:\/\/github\.com\/o\/r\/raw\/previews\/1\/zcl_app-before\.png"/);
  assert.match(body, /\[Open in the browser playground\]\(https:\/\/abap2ui5\.github\.io/);
  assert.doesNotMatch(commentBody(m, { imageUrl: (n) => n, links: false }), /browser-playground/);
  const added = { ...m, apps: [{ ...m.apps[0], before: { missing: true }, after: { error: 'the build failed' } }] };
  assert.match(commentBody(added, { imageUrl: (n) => n, links: false }), /\| new in this pull request \| did not boot: `the build failed` \|/);
  assert.match(commentBody({ ...m, apps: [] }, { imageUrl: (n) => n, links: true }), /No app class/);
});

test('the text of a failed boot is shown, never rendered: no link, picture, mention or extra cell in the comment', () => {
  const m = good();
  m.apps[0].before = null;
  m.apps[0].after = { error: 'x | `[a](https://example.org)` @octo/all ![](https://example.org/p.png)' };
  const body = commentBody(checkManifest(m, () => null), { imageUrl: (n) => n, links: false });
  const row = body.split('\n').find((l) => l.includes('did not boot'));
  assert.equal(row.split('|').length, 4, 'two cells');
  assert.match(row, /^\| - \| did not boot: `[^`|]*\[a\]\(https:[^`|]*@octo\/all[^`|]*` \|$/, 'one code span holds all of it');
  m.apps[0].after = { error: '`|`' };
  assert.match(commentBody(checkManifest(m, () => null), { imageUrl: (n) => n, links: false }), /did not boot: no picture/);
});

test('abap2ui5-preview: its arguments', () => {
  assert.deepEqual(parseArgs(['shoot', '--head', 'h', '--head-sha', 'x', '--paths', 'src', '--paths', 'lib', '--wipe-sandbox']),
    { cmd: 'shoot', head: 'h', headSha: 'x', paths: ['src', 'lib'], wipe: true });
  assert.deepEqual(parseArgs(['comment']).paths, ['src']);
  assert.throws(() => parseArgs(['shoot', 'stray']), /unexpected/);
});

test('an include that is a link is not in the public playground link', { skip: process.platform === 'win32' && 'a symbolic link needs a right of its own there' }, (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'preview-link-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'secret.env'), 'TOKEN=x');
  fs.writeFileSync(path.join(dir, 'zcl_a.clas.abap'), 'CLASS zcl_a DEFINITION.');
  fs.writeFileSync(path.join(dir, 'zcl_a.clas.testclasses.abap'), 'CLASS ltcl DEFINITION.');
  fs.symlinkSync(path.join(dir, 'secret.env'), path.join(dir, 'zcl_a.clas.locals_imp.abap'));
  assert.deepEqual(linkFiles(path.join(dir, 'zcl_a.clas.abap')).map((f) => f.name), ['zcl_a.clas.abap', 'zcl_a.clas.testclasses.abap']);
});
