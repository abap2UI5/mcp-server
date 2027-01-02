// `file` instead of `abap_source` (lib/source-file.mjs): what a path may
// name, where a relative one is looked for, the test include beside a class,
// and the config above the file deciding the lint options.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { FILE_TOOLS, FILE_MAX, sourceFromFile, resolveSourceFile, writeSourceFile } from '../lib/source-file.mjs';
import { TOOLS } from '../lib/tools.mjs';
import { handle } from '../lib/handlers.mjs';
import { lintConfigOf } from '../lib/repos.mjs';

const BOM = String.fromCharCode(0xFEFF);
const CLASS = 'CLASS zcl_app DEFINITION PUBLIC.\nENDCLASS.\nCLASS zcl_app IMPLEMENTATION.\nENDCLASS.\n';

function project() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'source-file-')));
  fs.mkdirSync(path.join(dir, 'src'));
  fs.writeFileSync(path.join(dir, 'src', 'zcl_app.clas.abap'), CLASS);
  fs.writeFileSync(path.join(dir, 'src', 'zcl_app.clas.testclasses.abap'), 'CLASS ltcl_app DEFINITION FOR TESTING.\nENDCLASS.\n');
  fs.writeFileSync(path.join(dir, 'src', 'zcl_app.clas.xml'), BOM + '<?xml version="1.0"?>\n<abapGit/>\n');
  fs.writeFileSync(path.join(dir, 'src', 'Main.view.xml'), BOM + '<mvc:View xmlns:mvc="sap.ui.core.mvc"/>\n');
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'secret');
  return dir;
}

test('the tools that take file declare it, and none of them requires abap_source any more', () => {
  for (const name of Object.keys(FILE_TOOLS)) {
    const tool = TOOLS.find((t) => t.name === name);
    assert.ok(tool, name);
    assert.equal(tool.inputSchema.properties.file.type, 'string', `${name} declares file`);
    assert.ok(tool.inputSchema.properties.abap_source, `${name} still takes abap_source`);
    assert.ok(!(tool.inputSchema.required || []).includes('abap_source'), `${name}: file is an alternative, so abap_source is not required`);
    assert.match(tool.description, /`file`/, `${name} says so in its description`);
  }
  for (const tool of TOOLS) {
    if (tool.inputSchema.properties && tool.inputSchema.properties.abap_source) assert.ok(FILE_TOOLS[tool.name], `${tool.name} takes abap_source and no file`);
  }
});

test('a call without file is left exactly as it was', () => {
  const args = { abap_source: CLASS };
  assert.equal(sourceFromFile('lint_abap', args), args);
  assert.equal(sourceFromFile('run_app', { file: 'x.abap' }).file, 'x.abap', 'a tool that takes no file');
});

test('a class file is read - and its test include, unless the call brings its own', () => {
  const dir = project();
  const file = path.join(dir, 'src', 'zcl_app.clas.abap');
  const info = {};
  const out = sourceFromFile('verify_app', { file, boot: false }, { info });
  assert.equal(out.abap_source, CLASS);
  assert.match(out.testclasses, /ltcl_app/);
  assert.equal(out.file, file);
  assert.equal(out.boot, false);
  assert.deepEqual(info, { path: file, bom: false, kind: 'abap', testclassesFrom: path.join(dir, 'src', 'zcl_app.clas.testclasses.abap') });
  assert.equal(sourceFromFile('verify_app', { file, testclasses: 'own' }).testclasses, 'own');
  assert.equal(sourceFromFile('validate_view', { file }).testclasses, undefined, 'a tool that takes no testclasses');
});

test('the local classes beside a class file are deployed with it; a class sent as text leaves them alone', async () => {
  const dir = project();
  const file = path.join(dir, 'src', 'zcl_app.clas.abap');
  const locals = path.join(dir, 'src', 'zcl_app.clas.locals_imp.abap');
  const app = CLASS.replace('PUBLIC.\n', 'PUBLIC.\n  PUBLIC SECTION.\n    INTERFACES z2ui5_if_app.\n');
  fs.writeFileSync(file, app);
  fs.writeFileSync(locals, `${BOM}CLASS lcl_view DEFINITION.\nENDCLASS.\n`);
  // a throwaway corpus is the sandbox
  const corpus = path.join(dir, 'corpus');
  fs.mkdirSync(path.join(corpus, 'src', '01'), { recursive: true });
  fs.writeFileSync(path.join(corpus, 'CAPABILITIES.md'), '# c\n');
  const saved = process.env.SAMPLES_CONTROLS_HOME;
  process.env.SAMPLES_CONTROLS_HOME = corpus;
  const deploy = async (args) => {
    const sourceFile = {};
    const res = await handle('deploy_app', sourceFromFile('deploy_app', { lint: false, ...args }, { info: sourceFile }), { sourceFile });
    assert.ok(!res.isError, res.content[0].text);
    return JSON.parse(res.content[0].text);
  };
  try {
    const reply = await deploy({ file });
    assert.deepEqual(reply.includesFrom, [locals]);
    const deployed = path.join(path.dirname(reply.file), 'zcl_app.clas.locals_imp.abap');
    assert.equal(fs.readFileSync(deployed, 'utf8'), 'CLASS lcl_view DEFINITION.\nENDCLASS.\n');
    await deploy({ abap_source: app });
    assert.ok(fs.existsSync(deployed), 'text says nothing about the includes');
    const plain = path.join(dir, 'zcl_app.abap');
    fs.writeFileSync(plain, app);
    await deploy({ file: plain });
    assert.ok(fs.existsSync(deployed), 'neither does a file that is no abapGit class file');
    fs.rmSync(locals);
    assert.equal((await deploy({ file })).includesFrom, undefined);
    assert.ok(!fs.existsSync(deployed), 'the class on disk has none any more');
  } finally {
    if (saved === undefined) delete process.env.SAMPLES_CONTROLS_HOME;
    else process.env.SAMPLES_CONTROLS_HOME = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a relative path is looked for under the working directory, then the workspace root', () => {
  const dir = project();
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'source-file-cwd-'));
  assert.equal(resolveSourceFile('src/zcl_app.clas.abap', [other, dir]), path.join(dir, 'src', 'zcl_app.clas.abap'));
  assert.equal(resolveSourceFile('src/zcl_app.clas.abap', [other]), null);
  assert.equal(sourceFromFile('lint_abap', { file: 'src/zcl_app.clas.abap' }, { bases: [other, dir] }).abap_source, CLASS);
  assert.throws(() => sourceFromFile('lint_abap', { file: 'src/zcl_app.clas.abap' }, { bases: [other] }), /no file src\/zcl_app\.clas\.abap \(looked under .* - pass an absolute path\)/);
});

test('a view tool also takes a .xml view, without its byte order mark', () => {
  const dir = project();
  const info = {};
  const out = sourceFromFile('validate_view', { file: path.join(dir, 'src', 'Main.view.xml') }, { info });
  assert.equal(out.xml, '<mvc:View xmlns:mvc="sap.ui.core.mvc"/>\n');
  assert.equal(out.abap_source, undefined);
  assert.equal(info.bom, true);
  assert.equal(info.kind, 'xml');
  assert.throws(() => sourceFromFile('lint_abap', { file: path.join(dir, 'src', 'Main.view.xml') }), /must name a \.abap class file, not 'Main\.view\.xml'/);
});

test('what a path may not name: another file type, a link to one, a folder, a file too large, nothing', () => {
  const dir = project();
  assert.throws(() => sourceFromFile('validate_view', { file: path.join(dir, 'notes.txt') }), /must name a \.abap class file or a \.xml view/);
  fs.symlinkSync(path.join(dir, 'notes.txt'), path.join(dir, 'src', 'zcl_link.clas.abap'));
  assert.throws(() => sourceFromFile('validate_view', { file: path.join(dir, 'src', 'zcl_link.clas.abap') }), /is a link to notes\.txt, which is not/);
  fs.mkdirSync(path.join(dir, 'src', 'folder.abap'));
  assert.throws(() => sourceFromFile('lint_abap', { file: path.join(dir, 'src', 'folder.abap') }), /is not a file/);
  fs.writeFileSync(path.join(dir, 'src', 'zcl_big.clas.abap'), 'x'.repeat(FILE_MAX + 1));
  assert.throws(() => sourceFromFile('lint_abap', { file: path.join(dir, 'src', 'zcl_big.clas.abap') }), /more than the 2000000/);
  fs.writeFileSync(path.join(dir, 'src', 'zcl_empty.clas.abap'), ' \n');
  assert.throws(() => sourceFromFile('lint_abap', { file: path.join(dir, 'src', 'zcl_empty.clas.abap') }), /is empty/);
  assert.throws(() => sourceFromFile('lint_abap', { file: path.join(dir, 'src', 'zcl_none.clas.abap') }), /no file /);
  assert.throws(() => sourceFromFile('lint_abap', { file: 42 }), /file must be the path/);
  assert.throws(() => sourceFromFile('lint_abap', { file: path.join(dir, 'src', 'zcl_app.clas.abap'), abap_source: CLASS }), /pass file or abap_source, not both/);
  assert.throws(() => sourceFromFile('fix_view', { file: path.join(dir, 'src', 'Main.view.xml'), xml: '<x/>' }), /pass file or xml, not both/);
});

test('the corrected source goes back with the byte order mark the file had', () => {
  const dir = project();
  const view = path.join(dir, 'src', 'Main.view.xml');
  assert.equal(writeSourceFile(view, '<mvc:View/>\n', { bom: true }), view);
  assert.equal(fs.readFileSync(view, 'utf8'), BOM + '<mvc:View/>\n');
  const cls = path.join(dir, 'src', 'zcl_app.clas.abap');
  writeSourceFile(cls, 'fixed\n');
  assert.equal(fs.readFileSync(cls, 'utf8'), 'fixed\n');
  assert.deepEqual(fs.readdirSync(path.join(dir, 'src')).filter((f) => f.endsWith('.tmp')), [], 'no temporary file left');
});

test('the lint config: a named project first, then the one above the file, then the rest - a file without one decides nothing', () => {
  const finder = (...withConfig) => (dir) => (withConfig.includes(dir) ? `${dir}/abap2ui5lint.jsonc` : null);
  const all = { fileDir: '/app/src', rootDir: '/root', cwd: '/cwd', corpus: '/corpus' };
  assert.deepEqual(lintConfigOf(finder('/app/src', '/root'), all), { file: '/app/src/abap2ui5lint.jsonc', from: 'file' });
  assert.deepEqual(lintConfigOf(finder('/app/src', '/named'), { ...all, projectDir: '/named' }), { file: '/named/abap2ui5lint.jsonc', from: 'project_dir' });
  assert.deepEqual(lintConfigOf(finder('/root'), all), { file: '/root/abap2ui5lint.jsonc', from: 'roots' });
  assert.deepEqual(lintConfigOf(finder('/cwd'), { ...all, rootDir: null }), { file: '/cwd/abap2ui5lint.jsonc', from: 'cwd' });
});
