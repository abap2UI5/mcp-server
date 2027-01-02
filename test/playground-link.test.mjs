// playground_link (lib/playground-link.mjs): the fragment is the one
// abap2UI5/browser-playground reads (its src/share/share.mjs - a version
// character, base64url of the raw deflate of a JSON array of files), the
// first file is the class that starts, and a set the playground would not
// open is refused here. A link written by it was opened in the playground
// when the tool was written (CHANGELOG).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import {
  playgroundLink, orderFiles, encodeFiles, decodeFragment, filesOfFolder, classOf, ownerOf, isLinkFile,
  PLAYGROUND_URL, LINK_LONG, LINK_MAX_FILES, LINK_MAX_SOURCE, VIEWS,
} from '../lib/playground-link.mjs';
import { TOOLS } from '../lib/tools.mjs';

const app = (name) => ({ name: `${name}.clas.abap`, source: `CLASS ${name} DEFINITION PUBLIC.\n  PUBLIC SECTION.\n    INTERFACES z2ui5_if_app.\nENDCLASS.\nCLASS ${name} IMPLEMENTATION.\nENDCLASS.\n` });
const helper = (name) => ({ name: `${name}.clas.abap`, source: `CLASS ${name} DEFINITION PUBLIC.\nENDCLASS.\nCLASS ${name} IMPLEMENTATION.\nENDCLASS.\n` });

test('the fragment is what the playground decodes: version 2, base64url, raw deflate of the files as JSON', () => {
  const files = [{ ...app('zcl_app'), extra: 'not sent' }, { name: 'zcl_app.clas.testclasses.abap', source: 'CLASS ltcl DEFINITION FOR TESTING.\r\nENDCLASS.\n" ünïcödé `x` |{ 1 }|' }];
  const fragment = encodeFiles(files);
  assert.equal(fragment[0], '2');
  assert.match(fragment, /^[0-9A-Za-z_-]+$/, 'nothing a URL fragment would escape');
  // the playground's own reading, written out: base64url -> inflate raw -> JSON
  const read = JSON.parse(zlib.inflateRawSync(Buffer.from(fragment.slice(1), 'base64url')).toString('utf8'));
  assert.deepEqual(read, files.map(({ name, source }) => ({ name, source })), 'only name and source travel, byte for byte');
  assert.deepEqual(decodeFragment(fragment), read);
  assert.throws(() => decodeFragment('1abc'), /version 2/);
});

test('a link: the playground, the view, the start class first', () => {
  const link = playgroundLink({ files: [helper('zcl_a_helper'), app('zcl_main')] });
  assert.ok(link.url.startsWith(`${PLAYGROUND_URL}#2`));
  assert.equal(link.length, link.url.length);
  assert.equal(link.startClass, 'zcl_main');
  assert.deepEqual(link.files, ['zcl_main.clas.abap', 'zcl_a_helper.clas.abap'], 'the app class leads, whatever its name sorts to');
  assert.equal(link.long, false);
  assert.deepEqual(decodeFragment(link.url.split('#')[1]).map((f) => f.name), link.files);
  assert.ok(playgroundLink({ files: [app('zcl_main')], view: 'full' }).url.startsWith(`${PLAYGROUND_URL}?view=full#2`));
  assert.ok(playgroundLink({ files: [app('zcl_main')], view: 'app' }).url.includes('?view=app#'));
  assert.deepEqual(VIEWS, ['editor', 'app', 'full']);
  const big = { name: 'zcl_main.clas.abap', source: app('zcl_main').source + Array.from({ length: 4000 }, (_, i) => `" ${i} ${Math.sin(i)}`).join('\n') };
  assert.equal(playgroundLink({ files: [big] }).long, true, `past ${LINK_LONG} characters it says so`);
});

test('which class starts: the one named, else the one app class, else the only class - never a guess', () => {
  assert.equal(orderFiles([helper('zcl_h'), app('zcl_one')])[0].name, 'zcl_one.clas.abap');
  assert.equal(orderFiles([helper('zcl_only')])[0].name, 'zcl_only.clas.abap');
  assert.equal(orderFiles([app('zcl_a'), app('zcl_b')], 'ZCL_B')[0].name, 'zcl_b.clas.abap');
  assert.throws(() => orderFiles([app('zcl_a'), app('zcl_b')]), /2 classes implement z2ui5_if_app - name the one to start with class_name \(zcl_a, zcl_b\)/);
  assert.throws(() => orderFiles([helper('zcl_a'), helper('zcl_b')]), /no class implements z2ui5_if_app - name the one to start/);
  // an app on an abstract base class is the app, and a chained INTERFACES names one too
  const base = { name: 'zcl_base.clas.abap', source: 'CLASS zcl_base DEFINITION PUBLIC ABSTRACT.\n  PUBLIC SECTION.\n    INTERFACES z2ui5_if_app.\nENDCLASS.' };
  const sub = { name: 'zcl_sub.clas.abap', source: 'CLASS zcl_sub DEFINITION PUBLIC INHERITING FROM zcl_base.\nENDCLASS.' };
  assert.equal(orderFiles([base, sub])[0].name, 'zcl_sub.clas.abap');
  const chained = { name: 'zcl_c.clas.abap', source: 'CLASS zcl_c DEFINITION PUBLIC.\n  PUBLIC SECTION.\n    INTERFACES: if_serializable_object, z2ui5_if_app.\nENDCLASS.' };
  assert.equal(orderFiles([helper('zcl_h'), chained])[0].name, 'zcl_c.clas.abap');
  assert.throws(() => orderFiles([app('zcl_a')], 'zcl_x'), /zcl_x is no class among the files \(zcl_a\)/);
  assert.throws(() => orderFiles([{ name: 'zif_x.intf.abap', source: 'INTERFACE zif_x PUBLIC.\nENDINTERFACE.' }]), /no class among the files/);
});

test('a set the playground would not open is refused', () => {
  assert.throws(() => orderFiles([]), /no file to link/);
  assert.throws(() => orderFiles([{ name: 'ZCL_APP.clas.abap', source: '' }]), /not a name the playground opens/);
  assert.throws(() => orderFiles([{ name: 'zcl_app.clas.xml', source: '' }]), /not a name the playground opens/);
  assert.throws(() => orderFiles([{ name: '../zcl_app.clas.abap', source: '' }]), /not a name the playground opens/);
  assert.throws(() => orderFiles([app('zcl_a'), app('zcl_a')]), /zcl_a\.clas\.abap is there twice/);
  assert.throws(() => orderFiles([app('zcl_a'), { name: 'zcl_b.clas.testclasses.abap', source: '' }]), /belongs to zcl_b\.clas\.abap, which is not among the files/);
  assert.throws(() => orderFiles([app('zcl_a'), { name: 'ztab.tabu.json', source: '[]' }]), /belongs to ztab\.tabl\.xml/);
  assert.throws(() => orderFiles([{ name: 'zcl_a.clas.abap' }]), /has no source/);
  assert.throws(() => orderFiles(Array.from({ length: LINK_MAX_FILES + 1 }, (_, i) => helper(`zcl_${i}`))), /at most 40/);
  assert.throws(() => orderFiles([{ name: 'zcl_a.clas.abap', source: 'x'.repeat(LINK_MAX_SOURCE + 1) }]), /more than the 1048576 a link carries/);
});

test('names: what the playground takes, and whose file an include is', () => {
  for (const ok of ['zcl_a.clas.abap', 'zif_a.intf.abap', 'zcl_a.clas.testclasses.abap', 'zcl_a.clas.locals_imp.abap', 'zcl_a.clas.locals_def.abap', 'ztab.tabl.xml', 'ztab.tabu.json']) {
    assert.ok(isLinkFile(ok), ok);
  }
  for (const no of ['zcl_a.clas.xml', 'zcl_a.clas.macros.abap', 'zcl_a.prog.abap', '#ns#cl_a.clas.abap', 'Zcl_a.clas.abap', 'readme.md']) {
    assert.ok(!isLinkFile(no), no);
  }
  assert.equal(ownerOf('zcl_a.clas.locals_imp.abap'), 'zcl_a.clas.abap');
  assert.equal(ownerOf('ztab.tabu.json'), 'ztab.tabl.xml');
  assert.equal(ownerOf('zcl_a.clas.abap'), null);
  assert.equal(classOf('* a comment\n  class ZCL_Mixed definition public.'), 'zcl_mixed');
  assert.equal(classOf('INTERFACE zif_x PUBLIC.'), null);
});

test('a folder: its objects under their lower-case names, sidecars left out, the rest listed as skipped', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-link-'));
  fs.mkdirSync(path.join(dir, 'src', 'sub'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'node_modules', 'x'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'src', 'ZCL_APP.clas.abap'), app('zcl_app').source);
  fs.writeFileSync(path.join(dir, 'src', 'zcl_app.clas.xml'), String.fromCharCode(0xFEFF) + '<abapGit/>');
  fs.writeFileSync(path.join(dir, 'src', 'zcl_app.clas.testclasses.abap'), String.fromCharCode(0xFEFF) + 'CLASS ltcl DEFINITION FOR TESTING.\nENDCLASS.\n');
  fs.writeFileSync(path.join(dir, 'src', 'sub', 'zif_thing.intf.abap'), 'INTERFACE zif_thing PUBLIC.\nENDINTERFACE.\n');
  fs.writeFileSync(path.join(dir, 'src', 'package.devc.xml'), '<abapGit/>');
  fs.writeFileSync(path.join(dir, 'src', 'zcl_app.clas.macros.abap'), '');
  fs.writeFileSync(path.join(dir, 'README.md'), '# x');
  fs.writeFileSync(path.join(dir, 'node_modules', 'x', 'zcl_dep.clas.abap'), 'no');
  fs.writeFileSync(path.join(dir, '.git', 'zcl_git.clas.abap'), 'no');
  const { files, skipped } = filesOfFolder(dir);
  assert.deepEqual(files.map((f) => f.name).sort(), ['zcl_app.clas.abap', 'zcl_app.clas.testclasses.abap', 'zif_thing.intf.abap']);
  assert.ok(files.every((f) => f.source.charCodeAt(0) !== 0xFEFF), 'no byte order mark travels');
  assert.deepEqual(skipped.sort(), ['README.md', path.join('src', 'zcl_app.clas.macros.abap')]);
  const link = playgroundLink({ files });
  assert.equal(link.startClass, 'zcl_app');
  assert.throws(() => filesOfFolder(path.join(dir, 'nope')), /no folder/);
  assert.throws(() => filesOfFolder(path.join(dir, 'README.md')), /is not a folder/);
});

test('the tool: declared, read-only, and it takes a file', () => {
  const tool = TOOLS.find((t) => t.name === 'playground_link');
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['file', 'path', 'abap_source', 'class_name', 'view']);
  assert.deepEqual(tool.inputSchema.properties.view.enum, VIEWS);
  assert.match(tool.description, /nothing is uploaded/);
});
