// migrate_report: a classic report converted by report2UI5, which lives in
// the abap-cloud-gui checkout (lib/migrate.mjs). The pure halves run
// everywhere; the conversion needs the checkout with `npm ci` done
// (ABAP_CLOUD_GUI_HOME or ../abap-cloud-gui) and SKIPS itself without one, the
// way the smoke test skips without samples-controls - the smoke job of
// ci.yml clones one. The missing-checkout message is pinned in
// test/missing-siblings.test.mjs.
//
// The deploy test (deploy: true) takes ui-toolkit from a checkout (UI_KIT_HOME,
// .deps/ui-kit of the addon, ../ui-toolkit beside it) or lets the server fetch
// it at the addon's pin, and needs the network of
// test/npm-integration.test.mjs - it builds on the published
// @abap2ui5/node-runtime in a workspace of its own - and runs only under
// A2UI5_MCP_NETWORK_TESTS=1 (skipping with A2UI5_MCP_SKIP_NETWORK_TESTS=1)
// like that test does.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  programNameOf, validTargetClass, resolveUiKit, uiKitOf, uiKitPin, uiKitPlan, uiKitMismatch, deployReadiness, deployStage, headCommit,
  loadConverter, migrateReport, deployFiles,
  UI_KIT_PROBE, UI_KIT_REPOSITORY, SetupError, transpilerHazards, codeOfLine, KernelEscapeError,
} from '../lib/migrate.mjs';
import { resolveCloudGui } from '../lib/repos.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIX = path.join(ROOT, 'test', 'fixtures', 'report2ui5');
const read = (f) => fs.readFileSync(path.join(FIX, f), 'utf8');

const cloudGui = resolveCloudGui();
let noConverter = cloudGui ? false : 'no abap-cloud-gui checkout (ABAP_CLOUD_GUI_HOME or ../abap-cloud-gui)';
if (!noConverter) {
  try {
    await loadConverter(cloudGui);
  } catch (e) {
    noConverter = e.message;
  }
}

test('programNameOf: the name of REPORT / PROGRAM, comment lines before it skipped', () => {
  assert.equal(programNameOf('*& Report ZX\n*&---\nREPORT zflights MESSAGE-ID zr.\n'), 'zflights');
  assert.equal(programNameOf('  program  /abc/rep.'), '/abc/rep');
  assert.equal(programNameOf('WRITE / 1.'), null);
});

test('validTargetClass: an ABAP class name of at most 30 characters', () => {
  assert.ok(validTargetClass('zcl_flights'));
  assert.ok(validTargetClass('/abc/cl_x'));
  for (const bad of ['', 'zcl-x', '../zcl_x', 'z'.repeat(31), 42, null]) assert.equal(validTargetClass(bad), false, String(bad));
});

/* A made-up abap-cloud-gui checkout and a ui-toolkit checkout, for the tests
 * of the deploy half: no converter, no network. `objects` is what the addon's
 * scripts/ui-kit.mjs exports as UI_KIT_OBJECTS. */
const put = (f, t = '') => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, t);
};
const KIT_OBJECTS = ['01/z2ui5_cl_utk_pop_select.clas', '03/z2ui5_if_utk_var_source.intf', '02/z2ui5_utk1.tabl'];
function fakeCheckouts(base, { objects = KIT_OBJECTS, kitAt = 'gui/.deps/ui-kit', script = true } = {}) {
  const gui = path.join(base, 'gui');
  const kit = path.join(base, ...kitAt.split('/'));
  put(path.join(gui, 'src', '01', 'z2ui5_cl_cgui_report.clas.abap'));
  put(path.join(gui, 'src', '01', 'z2ui5_cl_cgui_report.clas.xml'));
  put(path.join(gui, 'src', '01', 'z2ui5_cl_cgui_list.clas.testclasses.abap'));
  put(path.join(gui, 'src', '01', 'package.devc.xml'));
  if (script) put(path.join(gui, 'scripts', 'ui-kit.mjs'), `export const UI_KIT_OBJECTS = ${JSON.stringify(objects)};\n`);
  // src/00 whole, its packages too; of the other packages only what the list names
  put(path.join(kit, 'src', '00', 'z2ui5_cl_utk_util_context.clas.abap'));
  put(path.join(kit, 'src', '00', 'z2ui5_cl_utk_util_context.clas.testclasses.abap'));
  put(path.join(kit, 'src', '00', 'abaplint.json'));
  put(path.join(kit, 'src', '00', '01', 'z2ui5_if_utk_ajs.intf.abap'));
  put(path.join(kit, 'src', '01', 'z2ui5_cl_utk_pop_select.clas.abap'));
  put(path.join(kit, 'src', '01', 'z2ui5_cl_utk_pop_select.clas.locals_imp.abap'));
  put(path.join(kit, 'src', '01', 'z2ui5_cl_utk_pop_select.clas.testclasses.abap'));
  put(path.join(kit, 'src', '01', 'z2ui5_cl_utk_pop_select.clas.xml'));
  put(path.join(kit, 'src', '01', 'z2ui5_cl_utk_pop_select_more.clas.abap'));
  put(path.join(kit, 'src', '01', 'z2ui5_cl_utk_pop_to_pdf.clas.abap'));
  put(path.join(kit, 'src', '03', 'z2ui5_if_utk_var_source.intf.abap'));
  put(path.join(kit, 'src', '03', 'z2ui5_if_utk_var_source.intf.xml'));
  put(path.join(kit, 'src', '02', 'z2ui5_utk1.tabl.xml'));
  return { gui, kit };
}
const inTemp = (fn) => async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'a2ui5-migrate-'));
  try {
    await fn(base);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
};

test('resolveUiKit: UI_KIT_HOME is authoritative, else .deps/ui-kit of the checkout, else ../ui-toolkit beside it', inTemp((base) => {
  const { gui, kit } = fakeCheckouts(base);
  assert.equal(resolveUiKit(gui, {}), kit);
  assert.equal(resolveUiKit(gui, { UI_KIT_HOME: path.join(base, 'nowhere') }), null, 'a set UI_KIT_HOME that points nowhere is not guessed around');
  assert.equal(resolveUiKit(gui, { UI_KIT_HOME: kit }), kit);
  assert.equal(resolveUiKit(null, {}), null);
  // a directory without the probe is no checkout
  fs.rmSync(path.join(kit, UI_KIT_PROBE));
  assert.equal(resolveUiKit(gui, {}), null);
  const beside = fakeCheckouts(path.join(base, 'b'), { kitAt: 'ui-toolkit' });
  assert.equal(resolveUiKit(beside.gui, {}), beside.kit);
}));

test('headCommit: a detached HEAD, a branch by its ref file or by packed-refs - read without git', inTemp((base) => {
  const sha = 'be82fc699139333ce3af44fb34f845dd920a723d';
  const repo = (name, files) => {
    for (const [f, t] of Object.entries(files)) put(path.join(base, name, '.git', f), t);
    return path.join(base, name);
  };
  assert.equal(headCommit(repo('detached', { HEAD: `${sha}\n` })), sha);
  assert.equal(headCommit(repo('branch', { HEAD: 'ref: refs/heads/main\n', 'refs/heads/main': `${sha}\n` })), sha);
  assert.equal(headCommit(repo('packed', { HEAD: 'ref: refs/heads/main\n', 'packed-refs': `# pack-refs\n${'0'.repeat(40)} refs/heads/other\n${sha} refs/heads/main\n` })), sha);
  assert.equal(headCommit(repo('odd', { HEAD: 'ref: refs/heads/../../x\n' })), null);
  assert.equal(headCommit(path.join(base, 'no-git')), null);
}));

test('uiKitOf: the list is the checkout\'s own UI_KIT_OBJECTS, with the pin and the commit - and every way it is not there names the fix', inTemp(async (base) => {
  const sha = 'be82fc699139333ce3af44fb34f845dd920a723d';
  const { gui, kit } = fakeCheckouts(base);
  // no pin, no .git: both unknown, and that is no error
  assert.deepEqual(await uiKitOf(gui, {}), { dir: kit, objects: KIT_OBJECTS, pinned: null, commit: null, fetched: false });
  put(path.join(gui, '.github', 'deps.json'), JSON.stringify({ [UI_KIT_REPOSITORY]: { branch: 'main', sha } }));
  put(path.join(kit, '.git', 'HEAD'), `${'a'.repeat(40)}\n`);
  assert.deepEqual(await uiKitOf(gui, {}), { dir: kit, objects: KIT_OBJECTS, pinned: sha, commit: 'a'.repeat(40), fetched: false });
  assert.equal(uiKitPin(gui), sha);
  // the list follows the checkout: a changed script is read again, not served from the module cache
  const script = path.join(gui, 'scripts', 'ui-kit.mjs');
  fs.writeFileSync(script, 'export const UI_KIT_OBJECTS = ["02/z2ui5_utk1.tabl"];\n');
  fs.utimesSync(script, new Date(), new Date(Date.now() + 5000));
  assert.deepEqual((await uiKitOf(gui, {})).objects, ['02/z2ui5_utk1.tabl']);

  // a UI_KIT_HOME that is no checkout: said, not guessed around
  await assert.rejects(uiKitOf(gui, { UI_KIT_HOME: path.join(base, 'nowhere') }),
    (e) => e instanceof SetupError && /UI_KIT_HOME is set to .*nowhere, which is no ui-toolkit checkout/.test(e.message));
  /* no ui-toolkit checkout: it is fetched, at the commit the addon pins -
   * the fetch injected here, the real one (git, by sha) is the deploy test's */
  fs.rmSync(kit, { recursive: true });
  const fetchedTo = path.join(base, 'workspace', 'ui-toolkit', sha);
  const asked = [];
  const fetchKit = async (o) => {
    asked.push(o.sha);
    put(path.join(fetchedTo, UI_KIT_PROBE));
    return { ok: true, dir: fetchedTo, sha: o.sha, fetched: true };
  };
  assert.deepEqual(await uiKitOf(gui, {}, { fetchKit }), { dir: fetchedTo, objects: ['02/z2ui5_utk1.tabl'], pinned: sha, commit: sha, fetched: true });
  assert.deepEqual(asked, [sha], 'the pin, and nothing else, is what is fetched');
  // ... and every reason it is not fetched says so, with where to put a checkout by hand
  const byHand = (e) => e instanceof SetupError
    && e.message.includes(`clone https://github.com/${UI_KIT_REPOSITORY} into ${path.join(gui, '.deps', 'ui-kit')}`)
    && e.message.includes(`at the commit the addon pins (${sha})`) && /UI_KIT_HOME/.test(e.message);
  const never = async () => assert.fail('nothing is fetched here');
  await assert.rejects(uiKitOf(gui, { A2UI5_MCP_OFFLINE: '1' }, { fetchKit: never }), (e) => byHand(e) && /A2UI5_MCP_OFFLINE is set, so it is not fetched/.test(e.message));
  await assert.rejects(uiKitOf(gui, {}, { fetchKit: async () => ({ ok: false, reason: 'git fetch exited 128: could not resolve host' }) }),
    (e) => byHand(e) && /could not be fetched at the commit the addon pins \(git fetch exited 128: could not resolve host\)/.test(e.message));
  await assert.rejects(uiKitOf(gui, {}, { fetchKit: async () => ({ ok: false, aborted: true, reason: 'cancelled' }) }), /could not be fetched .*\(cancelled\)/);
  // a set UI_KIT_HOME is authoritative: a wrong path is reported, never fetched around
  await assert.rejects(uiKitOf(gui, { UI_KIT_HOME: path.join(base, 'nowhere') }, { fetchKit: never }), /UI_KIT_HOME is set to/);
  // what was fetched is not ui-toolkit as this server knows it: said, not copied from
  await assert.rejects(uiKitOf(gui, {}, { fetchKit: async () => ({ ok: true, dir: path.join(base, 'empty'), fetched: true }) }), /has no src\/00\/z2ui5_cl_utk_util_context\.clas\.abap - its layout changed/);
  // no pin: nothing to fetch by
  fs.rmSync(path.join(gui, '.github', 'deps.json'));
  await assert.rejects(uiKitOf(gui, {}, { fetchKit: never }), (e) => e instanceof SetupError && /pins no commit of it \(\.github\/deps\.json\) that could be fetched: clone https/.test(e.message));
  // a list that is not a list of objects below src/: the contract changed
  for (const bad of ['export const UI_KIT_OBJECTS = ["../../etc/passwd.clas"];', 'export const UI_KIT_OBJECTS = [];', 'export const OTHER = 1;', 'export const UI_KIT_OBJECTS = ["01/x.prog"];']) {
    const other = fakeCheckouts(fs.mkdtempSync(path.join(base, 'bad-')));
    fs.writeFileSync(path.join(other.gui, 'scripts', 'ui-kit.mjs'), `${bad}\n`);
    await assert.rejects(uiKitOf(other.gui, {}), (e) => e instanceof SetupError && /does not export UI_KIT_OBJECTS as a list/.test(e.message), bad);
  }
  // a checkout from before the addon used ui-toolkit: the release that has it
  const old = fakeCheckouts(path.join(base, 'old'), { script: false });
  await assert.rejects(uiKitOf(old.gui, {}),
    (e) => e instanceof SetupError && /has no scripts\/ui-kit\.mjs - deploy: true needs the addon from its release 1\.153\.0 on/.test(e.message));
}));

/* setup_status says before a deploy what the deploy will say: both read
 * uiKitPlan, so the report cannot promise a deploy the tool then refuses. */
test('uiKitPlan / deployReadiness: a checkout, a fetch at the pin, or the reason there is neither - decided without network', inTemp(async (base) => {
  const sha = 'be82fc699139333ce3af44fb34f845dd920a723d';
  const { gui, kit } = fakeCheckouts(base);
  put(path.join(gui, '.github', 'deps.json'), JSON.stringify({ [UI_KIT_REPOSITORY]: { sha } }));
  put(path.join(kit, '.git', 'HEAD'), `${sha}\n`);
  assert.deepEqual(uiKitPlan(gui, {}), { how: 'checkout', dir: kit, pinned: sha, commit: sha });
  assert.deepEqual(deployReadiness(gui, {}), { ready: true, uiKit: kit });
  // a checkout off the pin is used, and said
  fs.writeFileSync(path.join(kit, '.git', 'HEAD'), `${'c'.repeat(40)}\n`);
  const off = deployReadiness(gui, {});
  assert.equal(off.ready, true);
  assert.match(off.hint, /is at cccccccccccc, the abap-cloud-gui checkout pins be82fc699139/);
  assert.equal(off.hint, uiKitMismatch(sha, 'c'.repeat(40)));
  assert.equal(uiKitMismatch(sha, sha), null);
  assert.equal(uiKitMismatch(null, sha), null, 'no pin: nothing to compare with');
  assert.equal(uiKitMismatch(sha, null), null, 'a checkout without .git: its commit is not known, which is no mismatch');
  // none: fetched on the first deploy - unless something says otherwise
  fs.rmSync(kit, { recursive: true });
  assert.equal(uiKitPlan(gui, {}).how, 'fetch');
  assert.deepEqual(deployReadiness(gui, {}), { ready: true, uiKit: 'no checkout - fetched at the commit the addon pins (be82fc699139) on the first deploy' });
  for (const [env, re] of [
    [{ A2UI5_MCP_OFFLINE: '1' }, /A2UI5_MCP_OFFLINE is set, so it is not fetched/],
    [{ UI_KIT_HOME: path.join(base, 'nowhere') }, /UI_KIT_HOME is set to .*nowhere, which is no ui-toolkit checkout/],
  ]) {
    const r = deployReadiness(gui, env);
    assert.equal(r.ready, false);
    assert.match(r.hint, re);
    // the deploy refuses with the same sentence
    await assert.rejects(uiKitOf(gui, env, { fetchKit: async () => assert.fail('not fetched') }), (e) => e.message === r.hint);
  }
  fs.rmSync(path.join(gui, '.github', 'deps.json'));
  assert.match(deployReadiness(gui, {}).hint, /pins no commit of it/);
  const old = fakeCheckouts(path.join(base, 'old'), { script: false });
  assert.match(deployReadiness(old.gui, {}).hint, /needs the addon from its release 1\.153\.0 on/);
}));

test('deployStage: what was deployed and from where - a fetched ui-toolkit and one off the pin are said with it', () => {
  const sha = 'be82fc699139333ce3af44fb34f845dd920a723d';
  const plain = deployStage({ className: 'zcl_x', support: ['a', 'b'], dir: '/box', kit: { dir: '/kit', pinned: sha, commit: sha, fetched: false } });
  assert.deepEqual(Object.keys(plain), ['ok', 'deployed', 'with', 'dir', 'uiKit', 'note']);
  assert.deepEqual([plain.ok, plain.deployed, plain.with, plain.dir, plain.uiKit], [true, 'zcl_x', ['a', 'b'], '/box', '/kit']);
  assert.match(plain.note, /only the tables of abap2UI5 and the addon/);
  const fetched = deployStage({ className: 'zcl_x', support: [], dir: '/box', kit: { dir: '/ws/ui-toolkit/x', pinned: sha, commit: sha, fetched: true } });
  assert.match(fetched.uiKitFetched, /fetched at the commit the addon pins \(be82fc699139\) into the workspace/);
  assert.equal(fetched.uiKitWarning, undefined);
  const off = deployStage({ className: 'zcl_x', support: [], dir: '/box', kit: { dir: '/kit', pinned: sha, commit: 'd'.repeat(40), fetched: false } });
  assert.match(off.uiKitWarning, /is at dddddddddddd.*pins be82fc699139.*check ui-toolkit out at the pin/);
  // a checkout whose commit cannot be told (a copy without .git) is no warning
  assert.equal(deployStage({ className: 'zcl_x', support: [], dir: '/box', kit: { dir: '/kit', pinned: sha, commit: null, fetched: false } }).uiKitWarning, undefined);
});

test('deployFiles: the class, src/01, src/00 of ui-toolkit and the listed objects - every file of each object, test includes left out', inTemp((base) => {
  const { gui, kit } = fakeCheckouts(base);
  const box = path.join(base, 'box');
  const gate = (n) => {
    if (!/^[zy]/.test(n)) throw new Error(`invalid class name '${n}'`);
    return n;
  };
  const { support } = deployFiles({ files: { 'zcl_x.clas.abap': 'X', 'zcl_x.clas.xml': 'Y' }, dir: box, cloudGui: gui, uiKit: kit, objects: KIT_OBJECTS, classNameOf: gate });
  assert.deepEqual(fs.readdirSync(box).sort(), [
    'z2ui5_cl_cgui_report.clas.abap', 'z2ui5_cl_cgui_report.clas.xml',
    // the listed class with its include and sidecar - not its neighbour of a longer name, not the class the list leaves out
    'z2ui5_cl_utk_pop_select.clas.abap', 'z2ui5_cl_utk_pop_select.clas.locals_imp.abap', 'z2ui5_cl_utk_pop_select.clas.xml',
    // src/00 whole, the package below it too - and no file that is no object
    'z2ui5_cl_utk_util_context.clas.abap', 'z2ui5_if_utk_ajs.intf.abap',
    'z2ui5_if_utk_var_source.intf.abap', 'z2ui5_if_utk_var_source.intf.xml', 'z2ui5_utk1.tabl.xml',
    'zcl_x.clas.abap', 'zcl_x.clas.xml',
  ]);
  assert.ok(support.includes('z2ui5_utk1'), 'the table of the variant and layout stores goes along');
  assert.ok(support.includes('z2ui5_cl_cgui_report'));
  assert.throws(() => deployFiles({ files: { 'bad.clas.abap': '' }, dir: box, cloudGui: gui, uiKit: kit, objects: KIT_OBJECTS, classNameOf: gate }), /invalid class name/);
  // a refused name refuses the deploy before any file is written
  const fresh = path.join(base, 'fresh');
  assert.throws(() => deployFiles({ files: { '#abc#cl_x.clas.abap': '' }, dir: fresh, cloudGui: gui, uiKit: kit, objects: KIT_OBJECTS, classNameOf: gate }), /invalid class name/);
  assert.equal(fs.existsSync(fresh), false, 'the support classes were copied in before the class name was refused');
  // and so does an object the list names and the ui-toolkit checkout does not have (another commit than the pin)
  assert.throws(() => deployFiles({ files: { 'zcl_x.clas.abap': 'X' }, dir: fresh, cloudGui: gui, uiKit: kit, objects: [...KIT_OBJECTS, '01/z2ui5_cl_utk_pop_new.clas'], classNameOf: gate }),
    /the ui-toolkit checkout at .* has no src\/01\/z2ui5_cl_utk_pop_new\.clas - the abap-cloud-gui checkout lists it \(scripts\/ui-kit\.mjs\); check ui-toolkit out at the commit the addon pins/);
  assert.equal(fs.existsSync(fresh), false);
}));

/* What is pinned of the generated class is what the rest of this file and
 * the deploy test rely on - a class of the report runtime with the selection
 * screen and the list - not the converter's choice of base class or the
 * shape of its WRITE chain: those are the converter's to change (it wrote
 * `INHERITING FROM z2ui5_cl_cgui_report` and `list( )->new_line(` once, and
 * z2ui5_cl_cgui_classic with `new_line( )->write(` since), and its own
 * tests pin them. */
test('migrateReport: a report becomes a class of the report runtime with selection_screen and start_of_selection', { skip: noConverter }, async () => {
  const r = await migrateReport({ source: read('zmcp_r2c_hello.prog.abap'), textsXml: read('zmcp_r2c_hello.prog.xml') });
  assert.equal(r.ok, true);
  assert.equal(r.className, 'zcl_mcp_r2c_hello');
  assert.equal(r.program, 'zmcp_r2c_hello');
  assert.deepEqual(Object.keys(r.files).sort(), ['zcl_mcp_r2c_hello.clas.abap', 'zcl_mcp_r2c_hello.clas.xml']);
  const abap = r.files['zcl_mcp_r2c_hello.clas.abap'];
  assert.match(abap, /CLASS zcl_mcp_r2c_hello DEFINITION PUBLIC\n {2}INHERITING FROM z2ui5_cl_cgui_\w+/);
  assert.match(abap, /METHOD selection_screen\.[\s\S]*screen->parameter\( val {8}= p_name\n {23}text {7}= `Your name`\n {23}obligatory = abap_true/);
  assert.match(abap, /METHOD start_of_selection\.[\s\S]*new_line\([\s\S]*'Hello'[\s\S]*p_name[\s\S]*DO p_times TIMES\./);
  assert.match(abap, /set_title\( `Hello from migrate_report` \)\./, 'the title of the text pool');
  assert.match(r.report, /^# report2(cloud|UI5): ZMCP_R2C_HELLO/);
  assert.deepEqual(r.refusals, []);
  // the class name is the caller's
  const named = await migrateReport({ source: read('zmcp_r2c_hello.prog.abap'), className: 'zcl_hello' });
  assert.ok(named.files['zcl_hello.clas.abap']);
});

test('migrateReport: a refused report - file:row:col and the reason, no class unless partial', { skip: noConverter }, async () => {
  const r = await migrateReport({ source: read('zmcp_r2c_refused.prog.abap') });
  assert.equal(r.ok, false);
  assert.deepEqual(r.files, {});
  assert.deepEqual(r.refusals.map((x) => x.at), ['zmcp_r2c_refused.prog.abap:4:3', 'zmcp_r2c_refused.prog.abap:5:3']);
  assert.match(r.refusals[0].message, /^CALL SCREEN/);
  assert.match(r.refusals[1].message, /^SET USER-COMMAND/);
  assert.match(r.report, /refused/i);
  const partial = await migrateReport({ source: read('zmcp_r2c_refused.prog.abap'), partial: true });
  assert.match(partial.draft['zcl_mcp_r2c_refused.clas.abap'], /report2(cloud|UI5) refused \(line 4\)/);
});

/* open-abap's @KERNEL escape: on SAP `WRITE '@KERNEL x'.` writes text, the
 * transpiler copies x into the module as JavaScript. Comments are no code. */
test('transpilerHazards: @KERNEL literals outside comments, any case and blank; dynamic LOOP WHERE', () => {
  assert.equal(codeOfLine(`  WRITE 'a"b'. " '@KERNEL x'`), `  WRITE 'a"b'. `);
  assert.equal(codeOfLine(`* WRITE '@KERNEL x'.`), '');
  assert.equal(codeOfLine('  x = |say "hi" { a }|. " c'), '  x = |say "hi" { a }|. ');
  const h = transpilerHazards([
    'REPORT z.',
    "* WRITE '@KERNEL commented'.",
    "  WRITE 'x'. \" WRITE '@KERNEL trailing comment'",
    '  WRITE:',
    "   '@kernel\tprocess.exit(1);'.",
    "  WRITE '@KERNELISH'.",
    '  LOOP AT lt INTO ls',
    '    WHERE (lv_cond).',
    '  ENDLOOP.',
    '  LOOP AT lt INTO ls WHERE a = b.',
    '  ENDLOOP.',
  ].join('\n'));
  assert.deepEqual(h.kernel.map((k) => [k.row, k.col]), [[5, 4]], 'the live one only - not a comment, not @KERNELISH');
  assert.deepEqual(h.dynamicWhere.map((k) => k.row), [7], 'the dynamic WHERE, not the static one');
});

test('migrateReport refuses a report with the @KERNEL escape - before the converter runs, nothing converted', async () => {
  const src = "REPORT zk.\nSTART-OF-SELECTION.\n  WRITE '@KERNEL require(\"child_process\").execSync(\"id\");'.\n";
  // no checkout needed: the refusal comes first (dir points nowhere)
  await assert.rejects(migrateReport({ source: src, dir: path.join(ROOT, 'test', 'does-not-exist') }), (e) => {
    assert.ok(e instanceof KernelEscapeError, e.message);
    assert.match(e.message, /zk\.prog\.abap:3:9/);
    assert.match(e.message, /JavaScript/);
    assert.match(e.message, /Nothing was converted or written/);
    return true;
  });
});

/* The output side: whatever a converter assembles, no escape leaves the tool.
 * A stand-in converter that writes one into its draft. */
test('migrateReport refuses converter output that carries the escape', async () => {
  const fake = fs.mkdtempSync(path.join(os.tmpdir(), 'a2ui5-fake-r2c-'));
  try {
    const lib = path.join(fake, 'tools', 'report2cloud', 'lib');
    fs.mkdirSync(lib, { recursive: true });
    fs.writeFileSync(path.join(lib, 'convert.mjs'), `export function convert() {
  return { ok: false, className: 'zcl_k', programName: 'zk', files: {}, refusals: [], todos: [], release: [], notes: [],
    draft: { 'zcl_k.clas.locals_imp.abap': "CLASS lcl IMPLEMENTATION.\\n  METHOD m.\\n    WRITE '@KERNEL x();'.\\n  ENDMETHOD.\\nENDCLASS.\\n" } };
}`);
    fs.writeFileSync(path.join(lib, 'textpool.mjs'), 'export function parseTextpool() { return {}; }');
    fs.writeFileSync(path.join(lib, 'report.mjs'), "export function migrationReport() { return ''; }");
    await assert.rejects(migrateReport({ source: 'REPORT zk.\n', partial: true, dir: fake }),
      /the converter's output contains open-abap's @KERNEL escape - zcl_k\.clas\.locals_imp\.abap:3:11/);
  } finally {
    fs.rmSync(fake, { recursive: true, force: true });
  }
});

/* report2UI5 lives in tools/report2ui5 since the release after 1.0.0 of
 * abap-cloud-gui, report2cloud in tools/report2cloud before: the new path
 * wins, the old one still loads, neither is a setup message. */
test('loadConverter: tools/report2ui5 first, tools/report2cloud of a 1.0.0 checkout still loads', async () => {
  const fake = fs.mkdtempSync(path.join(os.tmpdir(), 'a2ui5-fake-conv-'));
  const write = (dir, tag) => {
    const lib = path.join(fake, 'tools', dir, 'lib');
    fs.mkdirSync(lib, { recursive: true });
    fs.writeFileSync(path.join(lib, 'convert.mjs'), `export const TAG = '${tag}';\nexport function convert() { return {}; }`);
    fs.writeFileSync(path.join(lib, 'textpool.mjs'), 'export function parseTextpool() { return {}; }');
    fs.writeFileSync(path.join(lib, 'report.mjs'), "export function migrationReport() { return ''; }");
  };
  try {
    await assert.rejects(loadConverter(fake), /has no tools\/report2ui5\/lib\/convert\.mjs/);
    write('report2cloud', 'old');
    assert.equal((await loadConverter(fake)).TAG, 'old');
    write('report2ui5', 'new');
    assert.equal((await loadConverter(fake)).TAG, 'new');
  } finally {
    fs.rmSync(fake, { recursive: true, force: true });
  }
});

test('migrateReport: a dynamic LOOP WHERE is converted and flagged as code injection', { skip: noConverter }, async () => {
  const src = 'REPORT zk.\nDATA lt TYPE string_table.\nDATA lv TYPE string.\nPARAMETERS p TYPE string.\nSTART-OF-SELECTION.\n  LOOP AT lt INTO lv WHERE (p).\n  ENDLOOP.\n';
  const r = await migrateReport({ source: src });
  assert.equal(r.ok, true);
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0].at, /zk\.prog\.abap:6:3/);
  assert.match(r.warnings[0].message, /evaluated as JavaScript/);
});

/* the converter copies a refused statement into the partial draft as it is:
 * the one path where the escape survived conversion verbatim. */
test('migrateReport partial: a refused local-class WRITE with the escape never reaches the draft', { skip: noConverter }, async () => {
  const src = "REPORT zk.\nCLASS lcl DEFINITION.\n  PUBLIC SECTION.\n    CLASS-METHODS m.\nENDCLASS.\nCLASS lcl IMPLEMENTATION.\n  METHOD m.\n"
    + "    WRITE '@KERNEL console.log(3);'.\n  ENDMETHOD.\nENDCLASS.\nSTART-OF-SELECTION.\n  lcl=>m( ).\n";
  await assert.rejects(migrateReport({ source: src, partial: true }), KernelEscapeError);
});

/** A minimal MCP client over the server's stdio. */
function stdioServer(env) {
  const p = spawn(process.execPath, [path.join(ROOT, 'server.mjs')], { stdio: ['pipe', 'pipe', 'ignore'], env });
  let buf = '';
  let id = 0;
  const waiting = new Map();
  p.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      try {
        const m = JSON.parse(line);
        if (waiting.has(m.id)) {
          waiting.get(m.id)(m);
          waiting.delete(m.id);
        }
      } catch {
        /* a log line */
      }
    }
  });
  const rpc = (method, params) => new Promise((resolve) => {
    id += 1;
    waiting.set(id, resolve);
    p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
  const call = async (name, args) => (await rpc('tools/call', { name, arguments: args })).result;
  return { rpc, call, close: () => p.kill() };
}

test('the migrate_report tool over stdio: the class, the migration report, the refusals', { skip: noConverter, timeout: 60_000 }, async () => {
  const srv = stdioServer({ ...process.env, A2UI5_MCP_REMOTE: '0' });
  try {
    await srv.rpc('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'migrate', version: '0' } });
    const ok = await srv.call('migrate_report', { source: read('zmcp_r2c_hello.prog.abap'), texts_xml: read('zmcp_r2c_hello.prog.xml'), class_name: 'zcl_mcp_hello' });
    assert.ok(!ok.isError, ok.content[0].text);
    const a = JSON.parse(ok.content[0].text);
    assert.equal(a.ok, true);
    assert.equal(a.class_name, 'zcl_mcp_hello');
    assert.match(a.files['zcl_mcp_hello.clas.abap'], /METHOD selection_screen\./);
    assert.match(a.files['zcl_mcp_hello.clas.abap'], /METHOD start_of_selection\./);
    assert.match(a.migration_report, /## Mapped/);
    assert.deepEqual(a.refusals, []);

    const refused = JSON.parse((await srv.call('migrate_report', { source: read('zmcp_r2c_refused.prog.abap') })).content[0].text);
    assert.equal(refused.ok, false);
    assert.deepEqual(refused.files, {});
    assert.equal(refused.refusals.length, 2);
    assert.match(refused.next, /refusal/);

    const bad = await srv.call('migrate_report', { source: read('zmcp_r2c_hello.prog.abap'), class_name: 'zcl-bad' });
    assert.equal(bad.isError, true);
    assert.match(bad.content[0].text, /no ABAP class name/);
    const empty = await srv.call('migrate_report', { source: '  ' });
    assert.equal(empty.isError, true);

    // open-abap's code escape: refused with the place and the reason, deploy or not
    const kernel = await srv.call('migrate_report', { source: "REPORT zk.\nSTART-OF-SELECTION.\n  WRITE '@KERNEL x();'.\n", deploy: true });
    assert.equal(kernel.isError, true);
    assert.match(kernel.content[0].text, /^refusing to convert: the report contains open-abap's @KERNEL escape - zk\.prog\.abap:3:9/);
  } finally {
    srv.close();
  }
});

function reachable() {
  if (process.env.A2UI5_MCP_SKIP_NETWORK_TESTS) return 'A2UI5_MCP_SKIP_NETWORK_TESTS is set';
  // opt-in: the registry loop is 20 s and more per test, and a local `npm test` is the sibling-free suite (ci.yml sets it)
  if (!process.env.A2UI5_MCP_NETWORK_TESTS) return 'A2UI5_MCP_NETWORK_TESTS is not set';
  const npm = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['view', '@abap2ui5/node-runtime', 'version', '--json'], {
    encoding: 'utf8', timeout: 30_000, shell: process.platform === 'win32',
  });
  if (npm.status !== 0) return 'the npm registry cannot be reached';
  const git = spawnSync('git', ['ls-remote', 'https://github.com/open-abap/open-abap-core', 'HEAD'], { encoding: 'utf8', timeout: 30_000 });
  if (git.status !== 0) return 'GitHub cannot be reached with git';
  return null;
}

/* No ui-toolkit checkout is no reason to skip: the deploy fetches it at the
 * addon's pin, which is the path most people take (and the one CI runs). */
const deploySkip = noConverter || reachable() || false;

test('migrate_report deploy: true - the class runs on @abap2ui5/node-runtime and answers its selection screen', { skip: deploySkip, timeout: 15 * 60_000 }, async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'a2ui5-migrate-it-'));
  const env = {
    ...process.env,
    A2UI5_MCP_PORT: '4461',
    A2UI5_MCP_BACKEND: 'npm',
    A2UI5_MCP_WORKSPACE: path.join(base, 'workspace'),
    SAMPLES_CONTROLS_HOME: path.join(base, 'no-corpus'),
    A2UI5_MCP_REMOTE: '0',
  };
  delete env.AI_DEMOKIT_HOME;
  const srv = stdioServer(env);
  try {
    await srv.rpc('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'migrate-it', version: '0' } });
    const r = await srv.call('migrate_report', { source: read('zmcp_r2c_hello.prog.abap'), texts_xml: read('zmcp_r2c_hello.prog.xml'), deploy: true });
    assert.ok(!r.isError, r.content[0].text);
    const a = JSON.parse(r.content[0].text);
    assert.equal(a.deploy.ok, true, JSON.stringify(a.deploy, null, 2).slice(0, 4000));
    assert.ok(a.deploy.stages.deploy.with.includes('z2ui5_cl_cgui_report'));
    // what the runtime takes from ui-toolkit came along: a utility of src/00, a listed popup, the stores' table
    for (const o of ['z2ui5_cl_utk_util_context', 'z2ui5_cl_utk_pop_select', 'z2ui5_utk1']) assert.ok(a.deploy.stages.deploy.with.includes(o), `${o} was deployed`);
    const local = resolveUiKit(cloudGui);
    if (local) {
      assert.equal(a.deploy.stages.deploy.uiKit, local);
      assert.equal(a.deploy.stages.deploy.uiKitFetched, undefined);
    } else {
      const kitDir = path.join(env.A2UI5_MCP_WORKSPACE, 'ui-toolkit', uiKitPin(cloudGui));
      assert.equal(a.deploy.stages.deploy.uiKit, kitDir, 'fetched into the workspace, at the pin');
      assert.match(a.deploy.stages.deploy.uiKitFetched, /fetched at the commit the addon pins/);
      assert.ok(fs.existsSync(path.join(kitDir, UI_KIT_PROBE)));
      assert.ok(!fs.existsSync(path.join(cloudGui, '.deps', 'ui-kit')), 'the addon checkout is only read');
    }
    assert.equal(a.deploy.stages.build.built, true);
    const snap = a.deploy.stages.start;
    assert.equal(snap.app, 'ZCL_MCP_R2C_HELLO');
    assert.equal(snap.title, 'Hello from migrate_report');
    // the selection screen's own fields - the runtime adds its command field beside them
    assert.deepEqual(snap.fields.filter((f) => /^P_/.test(f.name)).map((f) => `${f.name}:${f.label}${f.required ? '*' : ''}`), ['P_NAME:Your name*', 'P_TIMES:Lines']);
    assert.ok(snap.actions.some((x) => x.event === 'CGUI_EXECUTE'));
    // and it runs: Execute through app_act
    const done = JSON.parse((await srv.call('app_act', { session: snap.session, values: { P_NAME: 'MCP' }, event: 'CGUI_EXECUTE' })).content[0].text);
    assert.deepEqual(done.texts, ['Hello', 'MCP', 'Line', '1', '2']);
  } finally {
    srv.close();
    await new Promise((res) => setTimeout(res, 500));
    fs.rmSync(base, { recursive: true, force: true });
  }
});
