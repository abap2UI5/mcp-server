// `size` and `save_to` of run_app / interact_app (lib/screenshot.mjs), and
// what setup_status says about a working directory that is a checkout the
// server does not read (lib/setup-status.mjs, checkoutAt in lib/repos.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { parseSize, saveShots } from '../lib/screenshot.mjs';
import { appContextOptions, APP_VIEWPORT } from '../lib/browser.mjs';
import { checkoutAt } from '../lib/repos.mjs';
import { workingDirectoryNote } from '../lib/setup-status.mjs';
import { TOOLS } from '../lib/tools.mjs';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64');

test('size is one viewport, in the shape and bounds of sizes', () => {
  assert.equal(parseSize(undefined), null);
  assert.equal(parseSize(''), null);
  assert.deepEqual(parseSize('390x844'), { width: 390, height: 844 });
  assert.throws(() => parseSize('390'), /use WIDTHxHEIGHT/);
  assert.throws(() => parseSize('05x05'), /out of range/);
  assert.throws(() => parseSize(['390x844']), /one viewport/);
  assert.deepEqual(appContextOptions().viewport, APP_VIEWPORT);
  assert.deepEqual(appContextOptions({ width: 390, height: 844 }).viewport, { width: 390, height: 844 });
  for (const name of ['run_app', 'interact_app']) {
    const props = TOOLS.find((t) => t.name === name).inputSchema.properties;
    assert.equal(props.size.type, 'string', `${name} declares size`);
    assert.equal(props.save_to.type, 'string', `${name} declares save_to`);
  }
});

test('save_to writes the pictures into the folder named, creating it - and nothing but .png files of plain names', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'shots-'));
  const dir = path.join(base, 'docs', 'screens');
  const written = saveShots(dir, [
    { name: 'zcl_app-abc1.png', base64: PNG },
    { name: '../../escape', base64: PNG },
    { name: '.hidden.png', base64: PNG },
    { name: 'no-picture.png', base64: null },
    { name: '', base64: PNG },
  ]);
  assert.deepEqual(written.map((w) => path.relative(dir, w)), ['zcl_app-abc1.png', '_.._escape.png', 'hidden.png', 'screenshot-4.png']);
  for (const w of written) assert.equal(fs.readFileSync(w).length, 4);
  assert.deepEqual(fs.readdirSync(base), ['docs'], 'nothing outside the folder');
  fs.writeFileSync(path.join(base, 'file'), '');
  assert.throws(() => saveShots(path.join(base, 'file'), [{ name: 'a.png', base64: PNG }]), /save_to names .*, which is a file, not a folder/);
  assert.throws(() => saveShots('  ', []), /save_to is a folder/);
});

function frameworkCheckout() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'checkout-')));
  fs.mkdirSync(path.join(root, 'node', 'srv'), { recursive: true });
  fs.writeFileSync(path.join(root, 'node', 'srv', 'express.mjs'), '');
  fs.mkdirSync(path.join(root, 'src', '01'), { recursive: true });
  return root;
}

test('the checkout a folder is in: the framework from its root and from below it, nothing from elsewhere', () => {
  const root = frameworkCheckout();
  assert.deepEqual(checkoutAt(root), { key: 'a2ui5', root });
  assert.deepEqual(checkoutAt(path.join(root, 'src', '01')), { key: 'a2ui5', root });
  assert.equal(checkoutAt(path.join(root, 'src', '01'), { levels: 1 }), null, 'only as far up as asked');
  assert.equal(checkoutAt(fs.mkdtempSync(path.join(os.tmpdir(), 'plain-'))), null);
});

test('setup_status says when the working directory is a checkout this server does not read', () => {
  const root = '/work/abap2UI5';
  const missing = { a2ui5: { repository: 'abap2UI5/abap2UI5', missing: true, hint: 'no checkout' } };
  const note = workingDirectoryNote(missing, { key: 'a2ui5', root });
  assert.equal(note.a2ui5.workingDirectory, root);
  assert.equal(note.a2ui5.missing, true, 'what it reads is unchanged');
  assert.match(note.a2ui5.hint, /the working directory is a checkout of abap2UI5\/abap2UI5 \(\/work\/abap2UI5\) and this server does not read it/);
  assert.match(note.a2ui5.hint, /Set A2UI5_HOME=\/work\/abap2UI5/);
  assert.match(note.a2ui5.hint, /not on the framework sources in the working directory/);
  const mirrored = workingDirectoryNote({ docs: { repository: 'abap2UI5/docs', mirror: '/m/docs' } }, { key: 'docs', root: '/work/docs' });
  assert.match(mirrored.docs.hint, /it reads its read-only mirror of GitHub \(\/m\/docs\)/);
  assert.doesNotMatch(mirrored.docs.hint, /framework sources/);
  assert.deepEqual(workingDirectoryNote({ a2ui5: { repository: 'abap2UI5/abap2UI5', local: root } }, { key: 'a2ui5', root }), {}, 'the one in use');
  assert.deepEqual(workingDirectoryNote(missing, null), {}, 'no checkout');
});
