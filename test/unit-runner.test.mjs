// The unit runner going on after a failure, reporting the ABAP line and
// running one method (lib/unit.mjs): the wrapped runner over the
// transpiler's own template, the parse of what it prints, the ABAP position
// a source map gives, and runUnitTests end to end over a fake build whose
// test include fails the way the transpiled one does. No network, no
// backend: the published runtime's behaviour is the network suite's
// (npm-integration).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SourceMap } from 'node:module';
import { fileURLToPath } from 'node:url';
import {
  parseUnitOutput, runUnitTests, timedOutIn, keepGoingRunner, filteredRunner, methodSelector, statementStart, abapPosition,
  RUNNER_LOOP, METHOD_LOOP, FAILED_MARK, FAILED_END,
} from '../lib/runtime.mjs';
import { failureText } from '../lib/unit.mjs';
import { fitUnitResult } from '../lib/budget.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MAP_FIXTURE = path.join(HERE, 'fixtures', 'unit-map', 'zcl_mcp_calc.clas.testclasses.mjs.map');

/* @abaplint/transpiler's unitTestScript (transpiler-cli 2.14.41), as it
 * writes apps/index.mjs - quoted, so a template change upstream fails here
 * rather than costing every run its keep-going silently. `data` is the
 * getData() body. */
function generatedRunner(data) {
  return `/* eslint-disable curly */
/* eslint-disable max-len */
import "./init.mjs";

function getData() {
  const ret = [];
${data}
  return ret;
}

async function run() {
  const skipCritical = process.argv[2] === "--skip-critical";
  const onlyCritical = process.argv[2] === "--only-critical";
  for (const st of getData()) {
    const imported = await import(st.filename);
    const localClass = imported[st.localClass];
    if (localClass.class_setup) await localClass.class_setup();
    for (const m of st.methods) {
      const prefix = st.objectName + ": running " + st.localClass + "->" + m.name;
      if (m.skip) {
        console.log(prefix + ", skipped due to configuration");
      } else if (skipCritical && st.riskLevel === "CRITICAL") {
        console.log(prefix + ", skipped due to risk level " + st.riskLevel);
      } else if (onlyCritical && st.riskLevel !== "CRITICAL") {
        console.log(prefix + ", skipped due to risk level " + st.riskLevel);
      } else {
        const test = await (new localClass()).constructor_();
        if (test.setup) await test.setup();
        if (test.FRIENDS_ACCESS_INSTANCE.setup) await test.FRIENDS_ACCESS_INSTANCE.setup();
        if (test.FRIENDS_ACCESS_INSTANCE.SUPER && test.FRIENDS_ACCESS_INSTANCE.SUPER.setup) await test.FRIENDS_ACCESS_INSTANCE.SUPER.setup();
        console.log(prefix);
        await test.FRIENDS_ACCESS_INSTANCE[m.name]();
        if (test.teardown) await test.teardown();
        if (test.FRIENDS_ACCESS_INSTANCE.teardown) await test.FRIENDS_ACCESS_INSTANCE.teardown();
        if (test.FRIENDS_ACCESS_INSTANCE.SUPER && test.FRIENDS_ACCESS_INSTANCE.SUPER.teardown) await test.FRIENDS_ACCESS_INSTANCE.SUPER.teardown();
      }
    }
    if (localClass.class_teardown) await localClass.class_teardown();
  }
}

run().then(() => {
  process.exit(0);
}).catch((err) => {
  console.log(err);
  process.exit(1);
});
`;
}

const push = (object, localClass, methods) => `  ret.push({objectName: "${object}",
            localClass: "${localClass}",
            methods: ${JSON.stringify(methods.map((name) => ({ name, skip: false })))},
            riskLevel: "HARMLESS",
            filename: "./${object.toLowerCase()}.clas.testclasses.mjs"});`;

/* A test include module of the transpiled shape: private methods reached
 * through FRIENDS_ACCESS_INSTANCE. `lines` puts code on given line numbers
 * (1-based), so a stack frame lands where a source map expects it. */
function testModule(className, { methods = {}, statics = '', lines = {} } = {}) {
  const out = [];
  const body = [
    `export class ${className} {`,
    statics,
    '  constructor() { this.FRIENDS_ACCESS_INSTANCE = {',
    ...Object.keys(methods).map((m) => `    ${m}: this.#${m}.bind(this),`),
    '  }; }',
    '  async constructor_() { return this; }',
    ...Object.entries(methods).map(([m, code]) => `  async #${m}() { ${code} }`),
    '}',
  ];
  for (const [n, code] of Object.entries(lines)) out[Number(n) - 1] = code;
  // the class after the placed lines, so their numbers hold
  const start = Math.max(0, ...Object.keys(lines).map(Number));
  for (let i = 0; i < start; i++) if (out[i] === undefined) out[i] = '';
  return [...out, ...body].join('\n') + '\n';
}

function fakeBuild(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'a2ui5-unit-runner-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const apps = path.join(dir, 'apps-unit-x');
  fs.mkdirSync(apps);
  fs.writeFileSync(path.join(apps, 'init.mjs'), '');
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(apps, name), text);
  return apps;
}

// ------------------------------------------------------------ the patch ----

test('keepGoingRunner wraps the template\'s loops and the method call; an unknown shape is refused', () => {
  const src = generatedRunner(push('ZCL_A', 'ltcl_a', ['one']));
  assert.ok(src.includes(RUNNER_LOOP) && src.includes(METHOD_LOOP), 'the quoted template carries both loop lines');
  const out = keepGoingRunner(src);
  assert.ok(out, 'the template is recognised');
  assert.match(out, /try \{ await test\.FRIENDS_ACCESS_INSTANCE\[m\.name\]\(\); \} catch/, 'the method call has a try of its own, so teardown still runs');
  assert.equal((out.match(/catch \(__a2ui5Error\)/g) || []).length, 3, 'the class loop, the method loop and the call');
  assert.ok(out.includes(RUNNER_LOOP), 'the filter still finds its line');
  assert.ok(filteredRunner(out, ['ZCL_A']), 'and filters the wrapped runner');
  assert.equal(keepGoingRunner('for (const st of getData()) {\n}\n'), null, 'no method loop: run as generated');
  assert.equal(keepGoingRunner(src.slice(0, src.indexOf(METHOD_LOOP) + METHOD_LOOP.length)), null, 'a loop that does not close is not wrapped');
});

test('methodSelector takes a method or class->method, and refuses anything else', () => {
  assert.deepEqual(methodSelector('Test_Save'), { localClass: null, method: 'test_save' });
  assert.deepEqual(methodSelector('ltcl_app->test_save'), { localClass: 'ltcl_app', method: 'test_save' });
  assert.deepEqual(methodSelector('ltcl_app=>test_save'), { localClass: 'ltcl_app', method: 'test_save' });
  for (const bad of ['', 'a b', 'x->', 'test"); process.exit(0); ("', 'a'.repeat(31)]) {
    assert.throws(() => methodSelector(bad), /method must be a test method's name/, bad);
  }
});

// ------------------------------------------------------------ the parse ----

const block = (who, ...lines) => [FAILED_MARK + JSON.stringify(who), ...lines, FAILED_END];
const APPS = 'file:///ws/runtime/1.152.0/apps-unit-x';

test('parseUnitOutput: every method its own verdict; `tests` keeps the old reading', () => {
  const out = [
    'ZCL_A: running ltcl_a->first',
    ...block(['ZCL_A', 'ltcl_a', 'first'], 'Error: first failed', `    at async #first (${APPS}/zcl_a.clas.testclasses.mjs:12:5)`),
    'ZCL_A: running ltcl_a->second',
    'ZCL_A: running ltcl_a->third',
    ...block(['ZCL_A', 'ltcl_a', 'third'], 'Error: third failed'),
    'ZCL_A: running ltcl_a->fourth, skipped due to configuration',
    // the next method's setup threw: no running line for it
    ...block(['ZCL_A', 'ltcl_a', 'fifth'], 'Error: setup', `    at async #setup (${APPS}/zcl_a.clas.testclasses.mjs:40:5)`),
    // a class whose class_setup threw: nothing of it ran
    ...block(['ZCL_B', 'ltcl_b', null], 'Error: class_setup', `    at ltcl_b.class_setup (${APPS}/zcl_b.clas.testclasses.mjs:9:11)`),
    'ZCL_C: running ltcl_c->only',
  ].join('\n');
  const res = parseUnitOutput(out, 0, { keepGoing: true });
  assert.equal(res.ok, false, 'exit 0, but tests failed');
  assert.deepEqual(res.failures.map((f) => [f.object, f.method, Boolean(f.fixture), f.before || '']), [
    ['ZCL_A', 'first', false, ''],
    ['ZCL_A', 'third', false, ''],
    ['ZCL_A', 'setup', true, 'fifth'],
    ['ZCL_B', 'class_setup', true, ''],
  ]);
  assert.equal(res.failed, res.failures[0], 'failed is the first failure');
  assert.deepEqual(res.tests.map((t) => `${t.method} ${t.status}`), ['first failed', 'second passed', 'fourth skipped', 'only passed'],
    'a failing method after the first is in failures only: every entry but `failed` passed or was skipped');
  assert.equal(res.ran, 4, 'first, second, third, only');
  assert.equal(res.passed, 2);
  assert.equal(res.skipped, 1);
  assert.match(res.failures[1].error, /^Error: third failed$/);
});

test('parseUnitOutput: a class_teardown that throws after its tests ran; an end inside a report', () => {
  const res = parseUnitOutput([
    'ZCL_A: running ltcl_a->first',
    ...block(['ZCL_A', 'ltcl_a', null], 'Error: no stack'),
    'ZCL_B: running ltcl_b->x',
    FAILED_MARK + JSON.stringify(['ZCL_B', 'ltcl_b', 'x']),
    'Error: killed mid-report',
  ].join('\n'), 1, { keepGoing: true });
  assert.deepEqual(res.failures.map((f) => [f.object, f.method]), [['ZCL_A', 'class_teardown'], ['ZCL_B', 'x']]);
  assert.match(res.failures[1].error, /killed mid-report/);
});

test('timedOutIn names the test a killed run was in', () => {
  const failed = (method) => [`${FAILED_MARK}["ZCL_A","ltcl_a","${method}"]`, 'Error: x', FAILED_END];
  const out = ['ZCL_A: running ltcl_a->one', 'ZCL_A: running ltcl_a->two', ...failed('two'), 'ZCL_A: running ltcl_a->off, skipped due to configuration', 'ZCL_A: running ltcl_a->forever'];
  assert.equal(timedOutIn(`${out.join('\n')}\n`, { keepGoing: true }),
    'The last test that started is ZCL_A ltcl_a->forever - look for an endless loop in it, or in the setup of the test after it; 2 test(s) ran before it, failed: ZCL_A ltcl_a->two');
  assert.match(timedOutIn(out.slice(0, 5).join('\n'), { keepGoing: true }), /->two, which failed - its teardown, or the setup of the test after it, did not end; 1 test\(s\)/);
  assert.equal(timedOutIn('booting\n', { keepGoing: true }), '', 'no test started: nothing to name');
});

test('parseUnitOutput: the wrapped runner\'s crash is nobody\'s test; the generated runner\'s still is', () => {
  const out = 'ZCL_A: running ltcl_a->first\nError: out of memory';
  assert.equal(parseUnitOutput(out, 1, { keepGoing: true }).failed, null, 'outside the wraps: the run\'s error, not the last test');
  assert.equal(parseUnitOutput(out, 1).failed.method, 'first', 'the generated runner stopped at the test that was running');
});

/* What console.log prints of a thrown ABAP object (node-runtime 1.152.0),
 * with `frames` stack lines and the object's own fields at its end. */
const thrown = (cls, frames, fields, previous = 'undefined') => [
  `<ref *1> ${cls} [Error]`,
  ...Array.from({ length: frames }, (_, i) => `    at async #h${i} (file:///home/runner/.abap2ui5-mcp/runtime/1.152.0/apps-unit-2101-AbCdEf/project/zcl_calc.clas.testclasses.mjs:${i + 1}:5)${i === frames - 1 ? ' {' : ''}`),
  '  me: ABAPObject {', '    value: [Circular *1],', '    qualifiedName: undefined,', '    RTTIName: undefined', '  },',
  '  INTERNAL_ID: 212,', '  FRIENDS_ACCESS_INSTANCE: <ref *2> { SUPER: [Circular *2] },',
  '  previous: ABAPObject {', `    value: ${previous},`, "    qualifiedName: 'CX_ROOT',", "    RTTIName: '\\\\CLASS=CX_ROOT'", '  },',
  '  textid: Character {', `    value: '${' '.repeat(32)}',`, '    constant: false,', '    numeric: undefined,', '    length: 32,', '    extra: undefined', '  },',
  '  kernel_errid: Character {', `    value: '${' '.repeat(30)}',`, '    constant: false,', '    numeric: undefined,', '    length: 30,',
  "    extra: { qualifiedName: 'CHAR30', ddicName: 'CHAR30', description: '' }", '  },',
  '  get_longtext: [AsyncFunction: if_message$get_longtext],', '  get_text: [AsyncFunction: if_message$get_text],',
  ...fields, '}',
].join('\n');
const str = (name, value) => `  ${name}: String { value: ${value}, qualifiedName: 'STRING', enumValues: undefined },`;

test('a failed assertion says what it compared, however deep its stack', () => {
  const raw = thrown('kernel_cx_assert', 8, [str('actual', "'3'"), str('expected', "'4'"), str('msg', "'the sum'")]);
  assert.ok(raw.indexOf("'the sum'") > 2000, 'the message is past the cut');
  const error = parseUnitOutput(['ZCL_CALC: running ltcl->bad', ...block(['ZCL_CALC', 'ltcl', 'bad'], raw)].join('\n'), 1, { keepGoing: true }).failed.error;
  assert.equal(error.split('\n')[0], "kernel_cx_assert: the sum - expected '4', actual '3'");
  assert.match(error, /at async #h0 /);
  assert.match(error, /at async #h7 \([^{]*\)$/);
  // the assertion's own message names the values already; one split over lines is one
  assert.match(failureText(thrown('kernel_cx_assert', 1, [str('actual', "'3'"), str('expected', "'4'"),
    '  msg: String {', "    value: 'Expected 4,\\n' +", "      'got 3',", "    qualifiedName: 'STRING'", '  }'])), /^kernel_cx_assert: Expected 4,\\ngot 3\n/);
  // assert_true and the like leave both values empty
  assert.match(failureText(thrown('kernel_cx_assert', 1, [str('actual', "''"), str('expected', "''"), str('msg', '"it\'s off"')])), /^kernel_cx_assert: it's off\n/);
});

test('an exception keeps its own attributes and the exception before it; another shape stays as it is', () => {
  const own = failureText(thrown('zcx_order', 2, [str('mv_order', "'4711'")], 'cx_sy_zerodivide [Error]'));
  assert.match(own, /^zcx_order\n {4}at async #h0 /);
  assert.match(own, /mv_order: String \{ value: '4711'/);
  assert.match(own, /value: cx_sy_zerodivide \[Error\]/);
  assert.doesNotMatch(own, /INTERNAL_ID|kernel_errid|get_longtext/);
  assert.doesNotMatch(failureText(thrown('zcx_order', 2, [])), /previous/);
  for (const e of ['Error: boom\n    at f (x.mjs:1:2)', 'cx_root [Error]', '']) assert.equal(failureText(e), e);
});

test('parseUnitOutput asks locate for the topmost frame of the failing object\'s test include', () => {
  const calls = [];
  const locate = (ref, line, column) => {
    calls.push([ref, line, column]);
    return { file: 'zcl_a.clas.testclasses.abap', line: 7 };
  };
  const res = parseUnitOutput([
    'ZCL_A: running ltcl_a->first',
    ...block(['ZCL_A', 'ltcl_a', 'first'],
      '<ref *1> kernel_cx_assert [Error]',
      '    at cl_abap_unit_assert.assert_equals (file:///ws/open-abap-core/cl_abap_unit_assert.clas.mjs:418:31)',
      `    at async #check (${APPS}/project/zcl_a.clas.testclasses.mjs:44:5)`,
      `    at async #first (${APPS}/project/zcl_a.clas.testclasses.mjs:38:5)`,
      `    at async run (${APPS}/index-mcp-zcl_a-1-1.mjs:36:15) {`),
  ].join('\n'), 0, { locate, keepGoing: true });
  assert.deepEqual(calls, [[`${APPS}/project/zcl_a.clas.testclasses.mjs`, 44, 5]], 'the helper that asserted, not the test that called it');
  assert.deepEqual([res.failed.file, res.failed.line], ['zcl_a.clas.testclasses.abap', 7]);
  // a locate that knows nothing, or throws, leaves the failure without a position
  const none = parseUnitOutput(['ZCL_A: running ltcl_a->first', 'Error: x', `    at async #first (${APPS}/zcl_a.clas.testclasses.mjs:1:1)`].join('\n'), 1, { locate: () => { throw new Error('no map'); } });
  assert.equal(none.failed.line, undefined);
});

// --------------------------------------------------------- ABAP positions ----

test('statementStart walks up to the first line of a statement, over comments, not past a period', () => {
  const src = [
    '  METHOD a_fails.', //                           1
    '    DATA(sum) = zcl_x=>add( a = 1 b = 1 ).', //   2
    '    " compare it', //                              3
    '    cl_abap_unit_assert=>assert_equals(', //       4
    '* a comment inside the statement', //              5
    '      act = sum " the actual value.', //           6
    '      exp = 3 ).', //                              7
    '', //                                              8
    '    x = \'ends with a period in a string.\'', //  9
    '      && y.', //                                  10
  ].join('\n');
  assert.equal(statementStart(src, 7), 4, 'the assertion begins where its call is');
  assert.equal(statementStart(src, 2), 2, 'a one-line statement is its own start');
  assert.equal(statementStart(src, 10), 9, 'a period inside a literal ends nothing');
  assert.equal(statementStart(src, 99), 99, 'a line the source has not: as given');
});

test('abapPosition maps a frame through the transpiler\'s own source map to the assertion\'s first line', () => {
  /* The map transpiler-cli 2.14.41 wrote for zcl_mcp_calc.clas.testclasses
   * (sources shortened to the file name): it maps each statement from a
   * column of its own, past where V8 reports the call. */
  const map = new SourceMap(JSON.parse(fs.readFileSync(MAP_FIXTURE, 'utf8')));
  // a_fails: `await ...assert_equals(...)` on JS line 32, the ABAP statement on lines 15-17
  assert.deepEqual(abapPosition(map, 32, 5), { file: 'zcl_mcp_calc.clas.testclasses.abap', line: 15 });
  // b_passes' one-line assertion, JS line 35 -> ABAP 21
  assert.deepEqual(abapPosition(map, 35, 5), { file: 'zcl_mcp_calc.clas.testclasses.abap', line: 21 });
  // check: JS line 44 -> ABAP 29
  assert.deepEqual(abapPosition(map, 44, 5), { file: 'zcl_mcp_calc.clas.testclasses.abap', line: 29 });
  // a generated line no statement maps (the class header): nothing
  assert.equal(abapPosition(map, 2, 1), null);
});

// ------------------------------------------------------- runUnitTests, end to end ----

/* zcl_mcp_calc's test include, failing where the transpiled one fails: the
 * throwing calls on the JavaScript lines the source map fixture maps (32
 * and 44), a_fails first, b_passes after it, c_fails_too through a helper. */
function calcBuild(t, { teardownLog = false } = {}) {
  const mod = [
    'const fail = async (msg) => { throw new Error(msg); };',
    'export class ltcl_calc {',
    '  constructor() { this.FRIENDS_ACCESS_INSTANCE = {',
    '    a_fails: this.#a_fails.bind(this), b_passes: this.#b_passes.bind(this),',
    '    c_fails_too: this.#c_fails_too.bind(this), check: this.#check.bind(this),',
    `    ${teardownLog ? 'teardown: async () => console.log("teardown ran"),' : ''}`,
    '  }; }',
    '  async constructor_() { return this; }',
  ];
  const at = (n, code) => {
    while (mod.length < n - 1) mod.push('');
    mod.push(code);
  };
  at(30, '  async #a_fails() {');
  at(32, '    await fail("Expected 3, got 2");');
  at(33, '  }');
  at(35, '  async #b_passes() {}');
  at(37, '  async #c_fails_too() {');
  at(38, '    await this.#check();');
  at(39, '  }');
  at(41, '  async #check() {');
  at(44, '    await fail("helper");');
  at(45, '  }');
  at(46, '}');
  return fakeBuild(t, {
    'zcl_mcp_calc.clas.testclasses.mjs': `${mod.join('\n')}\n`,
    'zcl_mcp_calc.clas.testclasses.mjs.map': fs.readFileSync(MAP_FIXTURE, 'utf8'),
    'index.mjs': generatedRunner(push('ZCL_MCP_CALC', 'ltcl_calc', ['a_fails', 'b_passes', 'c_fails_too'])),
  });
}

test('runUnitTests: a failure followed by a pass, and each failure on its ABAP line', { skip: process.platform === 'win32' && 'POSIX paths in the fake build' }, async (t) => {
  const apps = calcBuild(t, { teardownLog: true });
  const res = await runUnitTests({ className: 'zcl_mcp_calc', appsDir: apps });
  assert.equal(res.ok, false);
  assert.equal(res.keepGoing, true);
  assert.deepEqual(res.tests.map((x) => `${x.method} ${x.status}`), ['a_fails failed', 'b_passes passed'], 'the run went on after a_fails');
  assert.deepEqual(res.failures.map((f) => [f.method, f.file, f.line]), [
    ['a_fails', 'zcl_mcp_calc.clas.testclasses.abap', 15],
    ['c_fails_too', 'zcl_mcp_calc.clas.testclasses.abap', 29],
  ]);
  assert.equal(res.failed.method, 'a_fails');
  assert.equal(res.failed.line, 15, 'the first failure carries its line too, where consumers already read it');
  assert.match(res.failed.error, /Expected 3, got 2/);
  assert.equal(res.ran, 3);
  assert.deepEqual(fs.readdirSync(apps).filter((f) => f.startsWith('index-mcp-')), [], 'the wrapped runner is removed again');
});

test('runUnitTests: an ABAP exception is its class, its text and the stack - not the object, with the message cut off its end', { skip: process.platform === 'win32' && 'POSIX paths in the fake build' }, async (t) => {
  /* the exceptions of the transpiled runtime, as far as the report reads them */
  const cx = `const abap = (v) => ({ get: () => v });
class cx_root extends Error {
  constructor(text, previous) { super(); this.said = text; this.textid = abap(' '.repeat(32)); this.previous = abap(previous); }
  async get_text() { return abap(this.said); }
}
class cx_sy_zerodivide extends cx_root {}
class lcx_own extends cx_root { EXTRA_CX = { INTERNAL_FILENAME: 'zcl_a.clas.abap', INTERNAL_LINE: 12 }; mv_order = abap('4711'); ms_item = abap({}); }
class lcx_mute extends cx_root { async get_text() { throw new Error('no text'); } }
class kernel_cx_assert extends cx_root {
  constructor(msg, actual, expected) { super('An exception was raised.'); this.actual = abap(actual); this.expected = abap(expected); this.msg = abap(msg); }
}
`;
  const xml = '<View>'.repeat(200);
  const apps = fakeBuild(t, {
    'zcl_a.clas.testclasses.mjs': cx + testModule('ltcl_a', { methods: {
      plain: "throw new kernel_cx_assert(\"Expected '2', got '1'\", '1', '2');",
      msg: "throw new kernel_cx_assert('12 rows', '1', '2');",
      fail: "throw new kernel_cx_assert('the message', '', '');",
      long: `throw new kernel_cx_assert('the view', '${xml}<A/>${xml}', '${xml}<B/>${xml}');`,
      dump: "throw new lcx_own('not saved', new cx_sy_zerodivide('Division by zero.'));",
      mute: "throw new lcx_mute('x');",
      js: "throw new TypeError('no such thing');",
    } }),
    'index.mjs': generatedRunner(push('ZCL_A', 'ltcl_a', ['plain', 'msg', 'fail', 'long', 'dump', 'mute', 'js'])),
  });
  const res = await runUnitTests({ className: 'zcl_a', appsDir: apps });
  const error = Object.fromEntries(res.failures.map((f) => [f.method, f.error]));
  assert.match(error.plain, /^kernel_cx_assert: Expected '2', got '1'\n\s+at /);
  assert.match(error.msg, /^kernel_cx_assert: 12 rows \(expected '2', got '1'\)\n/, 'a message of its own does not hide the values');
  assert.match(error.fail, /^kernel_cx_assert: the message\n/);
  assert.match(error.long, /^kernel_cx_assert: the view \(expected '\.\.\..*<B\/>.*, got '\.\.\..*<A\/>.*; the same up to character 1201\)\n\s+at /, 'long values from where they differ');
  assert.match(error.dump, /^lcx_own: not saved \[mv_order = '4711'\] \(raised at zcl_a\.clas\.abap:12\)\n {2}previous: cx_sy_zerodivide: Division by zero\.\n\s+at /);
  assert.match(error.mute, /lcx_mute/, 'an exception without a text is printed as it is');
  assert.match(error.js, /^TypeError: no such thing\n\s+at /);
  for (const m of ['plain', 'msg', 'fail', 'long', 'dump']) assert.doesNotMatch(error[m], /textid|INTERNAL_LINE/);
});

test('runUnitTests: teardown runs after a failing test', { skip: process.platform === 'win32' && 'POSIX paths in the fake build' }, async (t) => {
  const apps = calcBuild(t, { teardownLog: true });
  const lines = [];
  await runUnitTests({ className: 'zcl_mcp_calc', appsDir: apps, onLine: (l) => lines.push(l) });
  assert.equal(lines.filter((l) => l === 'teardown ran').length, 3, 'after each of the three methods, the failing ones included');
});

test('runUnitTests: one method alone', { skip: process.platform === 'win32' && 'POSIX paths in the fake build' }, async (t) => {
  const apps = calcBuild(t);
  const one = await runUnitTests({ className: 'zcl_mcp_calc', method: 'b_passes', appsDir: apps });
  assert.equal(one.ok, true);
  assert.equal(one.method, 'b_passes');
  assert.deepEqual(one.tests.map((x) => x.method), ['b_passes'], 'nothing else ran');
  const failing = await runUnitTests({ className: 'zcl_mcp_calc', method: 'ltcl_calc->c_fails_too', appsDir: apps });
  assert.deepEqual(failing.failures.map((f) => [f.method, f.line]), [['c_fails_too', 29]]);
  const other = await runUnitTests({ className: 'zcl_mcp_calc', method: 'ltcl_other->b_passes', appsDir: apps });
  assert.deepEqual(other.tests, [], 'a local class that has no such method runs nothing');
  await assert.rejects(runUnitTests({ method: 'b_passes', appsDir: apps }), /name the class/);
  await assert.rejects(runUnitTests({ classNames: ['zcl_a', 'zcl_b'], method: 'b_passes', appsDir: apps }), /ONE class/);
});

test('runUnitTests: a failing class_setup costs its class, not the classes after it', { skip: process.platform === 'win32' && 'POSIX paths in the fake build' }, async (t) => {
  const apps = fakeBuild(t, {
    'zcl_a.clas.testclasses.mjs': testModule('ltcl_a', { statics: '  static async class_setup() { throw new Error("no fixture"); }', methods: { one: '' } }),
    'zcl_b.clas.testclasses.mjs': testModule('ltcl_b', { methods: { two: '' } }),
    'index.mjs': generatedRunner([push('ZCL_A', 'ltcl_a', ['one']), push('ZCL_B', 'ltcl_b', ['two'])].join('\n')),
  });
  const res = await runUnitTests({ classNames: ['zcl_a', 'zcl_b'], appsDir: apps });
  assert.deepEqual(res.failures.map((f) => [f.object, f.method, f.fixture]), [['ZCL_A', 'class_setup', true]]);
  assert.deepEqual(res.tests.map((x) => `${x.object} ${x.method} ${x.status}`), ['ZCL_B two passed']);
});

test('runUnitTests: keepGoing false runs the runner as generated, which stops at the first failure', { skip: process.platform === 'win32' && 'POSIX paths in the fake build' }, async (t) => {
  const apps = calcBuild(t);
  const res = await runUnitTests({ className: 'zcl_mcp_calc', keepGoing: false, appsDir: apps });
  assert.equal(res.keepGoing, false);
  assert.deepEqual(res.tests.map((x) => x.method), ['a_fails']);
  assert.deepEqual([res.failed.method, res.failed.line], ['a_fails', 15], 'the line is read off the stack either way');
});

// ------------------------------------------------------------ the budget ----

test('fitUnitResult keeps the failures that fit and counts the rest', () => {
  const failures = Array.from({ length: 200 }, (_, i) => ({ object: 'ZCL_A', localClass: 'ltcl', method: `m${i}`, error: 'x'.repeat(1500) }));
  const res = fitUnitResult({ ok: false, tests: failures.slice(0, 1).map((f) => ({ ...f, status: 'failed' })), failed: failures[0], failures });
  assert.ok(res.failures.length > 0 && res.failures.length < 200);
  assert.match(res.failuresCut, new RegExp(`^${200 - res.failures.length} more failure\\(s\\) did not fit one answer`));
  assert.equal(res.failed, failures[0], 'the first failure stays');
});
