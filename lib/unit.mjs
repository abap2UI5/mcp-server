/*
 * unit - run_unit_tests (split out of lib/runtime.mjs, which re-exports it):
 * the runner the transpiler writes, filtered to the classes asked for, and
 * its output read into tests, failures and fixtures.
 */
import fs from 'fs';
import path from 'path';
import { SourceMap } from 'module';
import { fileURLToPath } from 'url';
import { timeoutOf, spawnWithTimeout, timedOutError } from './spawn.mjs';
import { appsDir, appsBuilt, RUNTIME_PKG } from './npm-backend.mjs';
import { a2Local, backendKind, npmRuntimeDir } from './sandbox.mjs';
import { classNameOf } from './deploy.mjs';
import { backendBuilt, building, whileBuilding } from './build.mjs';
import { appChildEnv } from './backend-process.mjs';
import { resolvedInside } from './contain.mjs';

// ------------------------------------------------------------ unit tests ----

/* The runner the transpiler writes beside the backend (`write_unit_tests` in
 * the framework's abap_transpile.json): node/output/index.mjs, which runs
 * EVERY test class of the transpiled tree. It takes no filter, so the one
 * class an agent asks about is run by writing a sibling of the runner whose
 * loop is filtered on `objectName` - the runner is generated text with one
 * loop line, and the patch is refused (falling back to the unfiltered run)
 * when that line is not where the template put it. */
export const RUNNER_LOOP = 'for (const st of getData()) {';
/* The loop over a test class's methods, and the call of one method, in the
 * same template (@abaplint/transpiler's unitTestScript). The generated
 * runner has no try anywhere: the first throw ends run() and with it every
 * test after it. keepGoingRunner wraps these so each method gets its own
 * verdict. */
export const METHOD_LOOP = 'for (const m of st.methods) {';
const METHOD_CALL = /^([ \t]*)(await test(?:\.FRIENDS_ACCESS_INSTANCE)?\[m\.name\]\(\);)[ \t]*$/m;
/* What the wrapped runner prints around a failure it caught: the marker with
 * [object, local class, method] (method null for the class's own
 * class_setup / class_teardown / import), the error as __a2ui5Said puts it,
 * and the end marker. */
export const FAILED_MARK = '@@abap2ui5-mcp failed ';
export const FAILED_END = '@@abap2ui5-mcp end';
const RUNNING_LINE = /^([A-Z0-9_/]+): running ([A-Za-z0-9_]+)->([A-Za-z0-9_]+)(, skipped .*)?$/;
const ERROR_CHARS = 2000;

/* A frame of a test include's module in the stack the runner prints with a
 * failure: `at [async ][new ][<class>.][#]<method> (<dir>/<object>.clas.testclasses.mjs:L:C)`. */
const TEST_FRAME = /^\s*at (?:async )?(new )?(?:([A-Za-z0-9_$]+)\.)?#?([A-Za-z0-9_$]+) \(((?:[^()]*[\\/])?([^\\/()]+)\.clas\.testclasses\.mjs):(\d+):(\d+)\)\s*\{?\s*$/;

/* What a test class runs BEFORE the runner prints a test's "running" line:
 * class_setup ahead of the class's first line, the constructor and setup
 * ahead of each method's. A failure in one of them belongs to the test that
 * had not started - never to the one whose line was printed last. */
const BEFORE_THE_LINE = new Set(['class_setup', 'constructor', 'constructor_', 'setup']);

/** The test-include frames of a stack, topmost first: `{ object, localClass,
 *  method, ref, line, column }` - `ref` the module as printed (a file URL or
 *  a path). Pure. */
function testFrames(lines) {
  const frames = [];
  for (const line of lines) {
    const m = TEST_FRAME.exec(line);
    if (!m) continue;
    let object = m[5];
    try {
      object = decodeURIComponent(object);
    } catch {
      /* not escaped */
    }
    frames.push({
      object: object.replace(/#/g, '/').toUpperCase(),
      localClass: m[1] ? m[3] : (m[2] || null),
      method: m[1] ? 'constructor' : m[3],
      ref: m[4],
      line: Number(m[6]),
      column: Number(m[7]),
    });
  }
  return frames;
}

/** A failure in a test class's fixture, read off the stack: `{ object,
 *  localClass, method, fixture: true }`, or null when the test that was
 *  running is on the stack (its own failure) or no fixture is. Pure. */
function fixtureFailure(lines, last) {
  const frames = testFrames(lines);
  if (last && frames.some((f) => f.object === last.object && f.method.toLowerCase() === last.method.toLowerCase())) return null;
  const f = frames.find((x) => BEFORE_THE_LINE.has(x.method.toLowerCase()));
  return f ? { object: f.object, localClass: f.localClass, method: f.method, fixture: true } : null;
}

/** Where in the ABAP a failure is: the topmost frame in the failing
 *  object's test include that a source map places on a statement (a failed
 *  assertion: the line of the cl_abap_unit_assert call; a helper of the
 *  test class that asserts: the helper's line), mapped by `locate` to
 *  `{ file, line }`. A frame on generated code no statement maps is passed
 *  over. Nothing when no frame maps. */
function positionOf(lines, object, locate) {
  if (!locate) return {};
  const frames = testFrames(lines);
  const own = frames.filter((x) => x.object === object);
  for (const f of own.length ? own : frames) {
    try {
      const at = locate(f.ref, f.line, f.column);
      if (at && at.file && Number.isInteger(at.line) && at.line > 0) return { file: at.file, line: at.line };
    } catch {
      /* this frame has no position - the next may */
    }
  }
  return {};
}

const sameName = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
const testKey = (object, localClass, method) => `${object}|${String(localClass || '').toLowerCase()}|${String(method || '').toLowerCase()}`;

/* What the transpiled runtime hangs on every ABAP exception object - some
 * 35 lines of Node's inspect output that say nothing about the test. */
const OBJECT_NOISE = new Set(['me', 'INTERNAL_ID', 'FRIENDS_ACCESS_INSTANCE', 'textid', 'kernel_errid', 'get_longtext', 'get_text', 'EXTRA_CX']);

/* The string an inspected ABAP value holds (`String { value: 'x', ...`, a long
 * one split over lines with +), as the inspect output writes it; null without one. */
function inspectedValue(lines) {
  const m = /\bvalue:\s*((?:'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`)(?:\s*\+\s*(?:'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`))*)/.exec(lines.join('\n'));
  return m ? m[1].split(/\s*\+\n\s*/).map((x) => x.slice(1, -1)).join('') : null;
}

/** A failure's error as it is read: what failed first, then the stack.
 *  The runner prints the thrown ABAP object whole, and the assertion's
 *  message and its two values are the LAST of some 45 lines - past
 *  ERROR_CHARS as soon as the test asserts through a helper or two, so the
 *  answer carried only the runtime's own fields and nobody saw what was
 *  compared. Those fields are left out; an attribute of the project's own
 *  exception class and a `previous` that holds one stay, and an error of any
 *  other shape is answered as it is. Pure. */
export function failureText(error) {
  const lines = String(error || '').split('\n');
  const open = lines.findIndex((l) => /^\s+at .* \{$/.test(l));
  const head = /^(?:<ref \*\d+> )?(\S+) \[Error\]$/.exec(lines[0]);
  if (!head || open < 0) return String(error || '');
  const fields = [];
  for (const l of lines.slice(open + 1)) {
    if (l === '}') break;
    const m = /^ {2}([A-Za-z_]\w*|'[^']+'): /.exec(l);
    if (m) fields.push({ name: m[1], lines: [l] });
    else if (fields.length) fields[fields.length - 1].lines.push(l);
  }
  const stack = [...lines.slice(1, open), lines[open].replace(/ \{$/, '')];
  const own = fields.filter((f) => !OBJECT_NOISE.has(f.name) && !(f.name === 'previous' && /^ {4}value: undefined,?$/m.test(f.lines.join('\n'))));
  if (head[1] !== 'kernel_cx_assert') return [head[1], ...stack, ...own.flatMap((f) => f.lines)].join('\n');
  const of = (name) => inspectedValue((fields.find((f) => f.name === name) || { lines: [] }).lines);
  const [msg, actual, expected] = [of('msg'), of('actual'), of('expected')];
  // an assertion without a msg writes the two values into its own ("Expected '4', got '3'")
  const values = (actual || expected) && !/^Expected /.test(msg || '') ? `expected '${expected || ''}', actual '${actual || ''}'` : null;
  return [[`${head[1]}:`, [msg, values].filter(Boolean).join(' - ') || 'assertion failed'].join(' '), ...stack].join('\n');
}

/** The runner's output as test results. Pure, for the tests.
 *
 *  `tests`: the methods that ran or were skipped, each with `status`
 *  (passed, failed, skipped) - except a failing method other than the one
 *  `failed` names, which is in `failures` only. That keeps the old reading
 *  true for every consumer written before the runner went on after a
 *  failure: an entry of `tests` that is not `failed` and not skipped passed.
 *  `failed`: the first failure, as before (with `fixture: true` when the
 *  stack says a test class's class_setup, constructor or setup threw).
 *  `failures`: every failure in run order, each `{ object, localClass,
 *  method, error, fixture?, before?, file?, line? }` - `before` the test
 *  method a failing fixture was preparing, `file`/`line` the ABAP position
 *  `locate` maps the stack to. `keepGoing` says the output is the wrapped
 *  runner's (keepGoingRunner): a crash outside the wraps is then nobody's
 *  test, where the generated runner's last words belonged to the test that
 *  was running. */
export function parseUnitOutput(stdout, code, { locate = null, keepGoing = false } = {}) {
  const all = [];
  const failures = [];
  let last = null;
  let block = null;
  const after = [];
  const close = () => {
    const [object, localClass, method] = block.who;
    const error = failureText(block.lines.join('\n').trim()).slice(0, ERROR_CHARS);
    let f;
    if (method) {
      if (last && !last.skipped && last.object === object && sameName(last.localClass, localClass) && sameName(last.method, method)) {
        f = { object, localClass: last.localClass, method: last.method };
      } else {
        /* no running line for this method: its constructor or setup threw
         * (the stack says which; setup when it does not) */
        const fx = fixtureFailure(block.lines, null);
        f = { object, localClass, method: fx && fx.object === object ? fx.method : 'setup', fixture: true, before: method };
      }
    } else {
      const frame = testFrames(block.lines).find((x) => x.object === object && /^class_(setup|teardown)$/i.test(x.method));
      const started = all.some((t) => t.object === object && sameName(t.localClass, localClass));
      f = { object, localClass, method: frame ? frame.method : (started ? 'class_teardown' : 'class_setup'), fixture: true };
    }
    failures.push({ ...f, error, ...positionOf(block.lines, object, locate) });
    block = null;
    after.length = 0;
  };
  for (const raw of String(stdout).split('\n')) {
    const line = raw.replace(/\r$/, '');
    if (block) {
      if (line.trim() === FAILED_END) close();
      else block.lines.push(line);
      continue;
    }
    if (line.startsWith(FAILED_MARK)) {
      let who = null;
      try {
        who = JSON.parse(line.slice(FAILED_MARK.length));
      } catch {
        /* not ours after all */
      }
      if (Array.isArray(who) && who.length === 3 && typeof who[0] === 'string') {
        block = { who, lines: [] };
        continue;
      }
    }
    const m = RUNNING_LINE.exec(line.trim());
    if (m) {
      last = { object: m[1], localClass: m[2], method: m[3], ...(m[4] ? { skipped: m[4].replace(/^, skipped /, '') } : {}) };
      all.push(last);
      after.length = 0;
    } else if (line.trim()) {
      after.push(line);
    }
  }
  if (block) close(); // the process ended inside a report - what it printed is the error
  if (code !== 0 && !keepGoing && after.length) {
    /* The generated runner's own end: the first throw ended run(), and its
     * catch printed the error after the last running line. */
    const error = failureText(after.join('\n').trim()).slice(0, ERROR_CHARS);
    const fixture = fixtureFailure(after, last);
    const f = fixture || (last && !last.skipped ? { ...last } : null);
    if (f) failures.push({ ...f, error, ...positionOf(after, f.object, locate) });
  }
  const failedKeys = new Set(failures.filter((f) => !f.fixture).map((f) => testKey(f.object, f.localClass, f.method)));
  for (const t of all) t.status = t.skipped ? 'skipped' : (failedKeys.has(testKey(t.object, t.localClass, t.method)) ? 'failed' : 'passed');
  const failed = failures[0] || null;
  let firstKept = false;
  const tests = all.filter((t) => {
    if (t.status !== 'failed') return true;
    if (firstKept || !failed || failed.fixture || testKey(t.object, t.localClass, t.method) !== testKey(failed.object, failed.localClass, failed.method)) return false;
    firstKept = true;
    return true;
  });
  const ran = all.filter((t) => !t.skipped).length;
  return {
    ok: code === 0 && failures.length === 0,
    ran,
    passed: all.filter((t) => t.status === 'passed').length,
    skipped: all.length - ran,
    tests,
    failed,
    failures,
  };
}

/** What a run killed on its timeout had printed, in one sentence: the test it
 *  was in and how the ones before it ended; empty when no test had printed its
 *  line. The timeout alone named no test, and the usual cause is one method
 *  in an endless loop. Pure. */
export function timedOutIn(stdout, { keepGoing = false } = {}) {
  const r = parseUnitOutput(stdout, 0, { keepGoing });
  const started = String(stdout).split('\n').map((l) => RUNNING_LINE.exec(l.trim())).filter((m) => m && !m[4]);
  const last = started[started.length - 1];
  if (!last) return '';
  const name = (f) => `${f.object} ${f.localClass}->${f.method}`;
  const stuck = { object: last[1], localClass: last[2], method: last[3] };
  const failures = r.failures.map(name);
  /* its line comes after its setup, its failure as it ends: the method itself
   * when neither of the two is printed, else what runs after it */
  const ended = failures.includes(name(stuck));
  const before = started.length - 1;
  return `The last test that started is ${name(stuck)}${ended
    ? ', which failed - its teardown, or the setup of the test after it, did not end'
    : ' - look for an endless loop in it, or in the setup of the test after it'}; `
    + `${before} test(s) ran before it${failures.length ? `, failed: ${failures.slice(0, 10).join(', ')}${failures.length > 10 ? ` and ${failures.length - 10} more` : ''}` : ''}`;
}

/** The generated runner's text, filtered to the objects named (upper case)
 *  and, with `method` (methodSelector's `{ localClass, method }`), to that
 *  test method - a test class without it is not even imported, so its
 *  class_setup does not run either. Pure; null when the runner has not got
 *  the loop line the filter hooks. */
export function filteredRunner(src, names, { method = null } = {}) {
  if (!src.includes(RUNNER_LOOP)) return null;
  const set = JSON.stringify(names.map((n) => String(n).toUpperCase()));
  let data = `getData().filter((st) => ${set}.includes(st.objectName))`;
  if (method) {
    const cls = method.localClass ? ` && String(st.localClass).toLowerCase() === ${JSON.stringify(method.localClass)}` : '';
    data += `.map((st) => ({ ...st, methods: st.methods.filter((m) => String(m.name).toLowerCase() === ${JSON.stringify(method.method)}${cls}) }))`
      + '.filter((st) => st.methods.length)';
  }
  return src.replace(RUNNER_LOOP, `for (const st of ${data}) {`);
}

/* The index of the brace closing the one at `open`, skipping strings and
 * comments; -1 when it does not close. The runner is generated code of a
 * known shape - this is no JavaScript parser and needs not be one. */
function closingBrace(src, open) {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (c === '"' || c === '\'' || c === '`') {
      for (i++; i < src.length && src[i] !== c; i++) if (src[i] === '\\') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      const nl = src.indexOf('\n', i);
      if (nl < 0) return -1;
      i = nl;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      if (end < 0) return -1;
      i = end + 1;
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/* What the wrapped runner prints for an error: an ABAP exception as
 * `<class>: <its text>` and the stack. Printed as it is, the exception is an
 * object of 30 to 50 lines - textid, kernel_errid, the friends' instance - with
 * the one line a reader needs (the assertion's message) near its end, where a
 * long `actual` or a deep stack pushed it past what an answer carries; the
 * text of any other exception was not in it at all. Anything that is no ABAP
 * exception, or does not answer get_text, is printed as before. Runs in the
 * child, serialized into the runner: no reference to this module. */
async function __a2ui5Said(e) {
  const plain = (v) => {
    const s = v && typeof v.get === 'function' ? v.get() : v;
    return typeof s === 'string' ? s.trim() : '';
  };
  const cut = (s) => (s.length > 300 ? `${s.slice(0, 300)}... (${s.length} characters)` : s);
  const one = async (x) => {
    const said = plain(x.msg);
    if ('actual' in x && 'expected' in x) {
      const [exp, act] = [plain(x.expected), plain(x.actual)];
      if (!exp && !act) return `${x.constructor.name}: ${cut(said)}`; // fail( ), assert_bound( ): nothing compared
      const own = said.includes(`'${exp}'`) && said.includes(`'${act}'`); // "Expected '2', got '1'": no msg was given
      if (own && said.length <= 300) return `${x.constructor.name}: ${said}`;
      /* two long values - a view's XML - differ somewhere past what is shown of them: shown from there */
      let same = 0;
      while (same < exp.length && exp[same] === act[same]) same++;
      const from = same > 200 ? same - 40 : 0;
      const part = (v) => `'${from ? '...' : ''}${cut(v.slice(from))}'`;
      return `${x.constructor.name}: ${own ? '' : `${cut(said)} `}(expected ${part(exp)}, got ${part(act)}${from ? `; the same up to character ${same}` : ''})`;
    }
    const at = x.EXTRA_CX && x.EXTRA_CX.INTERNAL_FILENAME ? ` (raised at ${x.EXTRA_CX.INTERNAL_FILENAME}:${x.EXTRA_CX.INTERNAL_LINE})` : '';
    return `${x.constructor.name}: ${cut(plain(await x.get_text()))}${at}`;
  };
  try {
    if (!e || typeof e.get_text !== 'function' || typeof e.stack !== 'string') return e;
    const lines = [await one(e)];
    let p = e.previous && e.previous.get && e.previous.get();
    for (let i = 0; i < 3 && p && typeof p.get_text === 'function'; i++) {
      lines.push(`  previous: ${await one(p)}`);
      p = p.previous && p.previous.get && p.previous.get();
    }
    return [...lines, ...e.stack.split('\n').filter((l) => /^\s+at /.test(l))].join('\n');
  } catch {
    return e;
  }
}

const reportFailure = (who) => `console.log(${JSON.stringify(FAILED_MARK)} + JSON.stringify(${who})); console.log(await __a2ui5Said(__a2ui5Error)); console.log(${JSON.stringify(FAILED_END)});`;

/* The body of the loop opened by `header` (found exactly once) inside a try
 * whose catch reports the failure; null when the header or its closing brace
 * is not there. */
function wrapLoopBody(src, header, who) {
  const at = src.indexOf(header);
  if (at < 0 || src.indexOf(header, at + 1) >= 0) return null;
  const open = at + header.length - 1;
  const end = closingBrace(src, open);
  if (end < 0) return null;
  return `${src.slice(0, open + 1)} try {${src.slice(open + 1, end)}} catch (__a2ui5Error) { ${reportFailure(who)} }\n${src.slice(end)}`;
}

/** The generated runner, made to go on after a failure: each test method's
 *  iteration (constructor, setup, the method, teardown) and each test
 *  class's (import, class_setup, its methods, class_teardown) in a try that
 *  reports the failure between FAILED_MARK and FAILED_END and carries on -
 *  and the method call in a try of its own, so teardown still runs after a
 *  failing test, as ABAP Unit runs it. An ABAP exception is printed as its
 *  class, its text and its stack (__a2ui5Said). The running line stays where the
 *  template prints it, so parseUnitOutput tells a failing setup from a
 *  failing test as before. Pure; null when either loop is not where the
 *  template puts it (the caller then runs the generated runner as it is,
 *  which stops at the first failure). */
export function keepGoingRunner(src) {
  let out = String(src);
  const call = METHOD_CALL.exec(out);
  if (call) {
    out = out.replace(METHOD_CALL, `${call[1]}try { ${call[2]} } catch (__a2ui5Error) { ${reportFailure('[st.objectName, st.localClass, m.name]')} }`);
  }
  out = wrapLoopBody(out, METHOD_LOOP, '[st.objectName, st.localClass, m.name]');
  if (!out) return null;
  out = wrapLoopBody(out, RUNNER_LOOP, '[st.objectName, st.localClass, null]');
  return out && `${out}\n${__a2ui5Said}\n`;
}

const METHOD_SPEC = /^(?:([A-Za-z0-9_]{1,30})(?:->|=>))?([A-Za-z0-9_]{1,30})$/;

/** A test method to run alone: `test_save`, or `ltcl_app->test_save` when
 *  two local test classes of the object have a method of that name.
 *  `{ localClass, method }`, lower case; throws on anything else. */
export function methodSelector(spec) {
  const m = METHOD_SPEC.exec(String(spec === undefined || spec === null ? '' : spec).trim());
  if (!m) {
    throw new Error(`method must be a test method's name, e.g. "test_save" or "ltcl_app->test_save", not '${String(spec).slice(0, 60)}'`);
  }
  return { localClass: m[1] ? m[1].toLowerCase() : null, method: m[2].toLowerCase() };
}

// ------------------------------------------------------- ABAP positions ----

/* The ABAP of a line without its comment: null for a whole-line comment (`*`
 * in the first column, or a line starting with `"`), the code before a `"`
 * outside a literal otherwise. */
function abapCode(line) {
  if (/^\*/.test(line) || /^\s*"/.test(line)) return null;
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === quote) quote = null;
      continue;
    }
    if (c === '\'' || c === '`' || c === '|') quote = c;
    else if (c === '"') return line.slice(0, i);
  }
  return line;
}

/** The first line of the ABAP statement `line` (1-based) belongs to: up
 *  past lines that end no statement (no `.` at their end), over comment
 *  lines, stopping at a blank line or the statement before. The transpiler
 *  maps a statement spread over several lines to the line it ENDS on - the
 *  assertion's `exp = 3 ).` instead of its `cl_abap_unit_assert=>...`.
 *  Pure. */
export function statementStart(source, line) {
  const lines = String(source).split(/\r?\n/);
  if (!Number.isInteger(line) || line < 1 || line > lines.length) return line;
  let start = line;
  for (let i = line - 2; i >= 0 && line - i <= 60; i--) {
    const code = abapCode(lines[i]);
    if (code === null) continue;
    if (!code.trim() || /\.\s*$/.test(code)) break;
    start = i + 1;
  }
  return start;
}

/** The ABAP position of a generated position (`line`, `column` 1-based, as a
 *  stack prints them) by a source map's payload: `{ file, line }` - `file`
 *  the ABAP file's name, `line` the first line of its statement - or null.
 *  The transpiler maps a statement from a column of its own choosing (often
 *  the end of the JavaScript line, past the column V8 reports for the
 *  call), so a position before the line's first mapping takes the line's
 *  mapping rather than the previous line's. Pure. */
export function abapPosition(map, line, column) {
  const want = line - 1;
  let e = map.findEntry(want, Math.max(0, column - 1));
  if (!e || e.generatedLine !== want) e = map.findEntry(want, Number.MAX_SAFE_INTEGER);
  if (!e || e.generatedLine !== want || typeof e.originalSource !== 'string' || !Number.isInteger(e.originalLine)) return null;
  let file = e.originalSource;
  try {
    file = decodeURIComponent(file);
  } catch {
    /* not escaped */
  }
  const payload = map.payload || {};
  const i = Array.isArray(payload.sources) ? payload.sources.indexOf(e.originalSource) : -1;
  const content = i >= 0 && Array.isArray(payload.sourcesContent) ? payload.sourcesContent[i] : null;
  const abapLine = e.originalLine + 1;
  return { file: path.basename(file.replace(/\\/g, '/')), line: typeof content === 'string' ? statementStart(content, abapLine) : abapLine };
}

/* A locate function for parseUnitOutput over the build in `root`: reads
 * `<module>.map` beside a test include's module (the transpiler's
 * write_source_map; a build without maps answers nothing), only for a
 * module inside the build - the path comes from the child's stdout. */
function sourceLocator(root) {
  const maps = new Map();
  return (ref, line, column) => {
    let file = ref;
    if (/^file:/.test(file)) file = fileURLToPath(file);
    if (!path.isAbsolute(file) || !resolvedInside(root, file)) return null;
    if (!maps.has(file)) {
      let map = null;
      try {
        map = new SourceMap(JSON.parse(fs.readFileSync(`${file}.map`, 'utf8')));
      } catch {
        map = null;
      }
      maps.set(file, map);
    }
    const map = maps.get(file);
    return map ? abapPosition(map, line, column) : null;
  };
}

/**
 * Run the transpiled ABAP Unit tests: all of them, or the test classes of
 * the objects named (`className`, `classNames`), or one test method of them
 * (`method`). Needs a built backend. Resolves with the parsed results (see
 * parseUnitOutput) plus how the run ended. `keepGoing` (default true) runs
 * the wrapped runner that gives every method its own verdict; the answer's
 * `keepGoing` says whether it could.
 */
let runnerCopies = 0;

export async function runUnitTests({ className, classNames, method = null, keepGoing = true, signal, onLine, appsDir: ownApps = null } = {}) {
  /* Where the runner is. A checkout: node/output/index.mjs, the transpiler's
   * runner over the WHOLE tree, the framework's own suite included. The npm
   * backend: apps/index.mjs, the runner the transpiler wrote for the dev apps
   * alone (it lists no library object's tests) - booted through apps/init.mjs
   * on the package's runtime. The package's own output/index.mjs is the
   * framework's suite and is never run here. `appsDir` names another build
   * of the npm backend's (abap2ui5-unit builds a project into a directory of
   * its own inside the runtime directory). */
  let base;
  /* This server's own node on every path: a bare `node` is whichever the
   * PATH a desktop client hands its servers finds first - none at all, or
   * an older one than the server runs on. */
  const node = process.execPath;
  /* A run during build_backend loaded the output the build is replacing -
   * on the npm backend apps/ is swapped for the fresh build at its end, so
   * the runner could read the old half of a module graph and the new half
   * of another. Refused as a backend start is. (`appsDir` is a build of the
   * caller's own, which no build_backend touches.) */
  if (building && !ownApps) throw new Error(whileBuilding('run the unit tests', 'the tests would run the output the build is replacing'));
  if (ownApps) {
    if (!fs.existsSync(path.join(ownApps, 'init.mjs'))) throw new Error(`no build in ${ownApps} - build it first`);
    base = { cwd: path.dirname(ownApps), out: ownApps };
  } else if (backendKind() === 'npm') {
    const dir = npmRuntimeDir();
    if (!dir || !appsBuilt(dir)) throw new Error(`backend not built — call build_backend (it installs ${RUNTIME_PKG} and transpiles the deployed apps) before run_unit_tests`);
    base = { cwd: dir, out: appsDir(dir) };
  } else {
    const a2 = a2Local();
    if (!a2) throw new Error('abap2UI5 checkout not found — clone https://github.com/abap2UI5/abap2UI5 as a sibling of mcp-server or point A2UI5_HOME at an existing checkout');
    if (!backendBuilt()) throw new Error('backend not built — call build_backend before run_unit_tests');
    base = { cwd: a2, out: path.join(a2, 'node/output') };
  }
  const runner = path.join(base.out, 'index.mjs');
  if (!fs.existsSync(runner)) {
    throw new Error(`the built backend has no ${runner} — it was transpiled without write_unit_tests; run build_backend again`);
  }
  const wanted = [...(classNames || []), ...(className ? [className] : [])].map((c) => classNameOf(c).toUpperCase());
  const cls = wanted.length === 1 ? wanted[0] : null;
  /* One method of one class: a method name means nothing without the class
   * it is looked up in. */
  const selector = method === null || method === undefined || method === '' ? null : methodSelector(method);
  if (selector && wanted.length !== 1) throw new Error('method runs one test method of ONE class - name the class (class_name) with it');
  let entry = runner;
  let tmpEntry = null;
  let filtered = false;
  let text = fs.readFileSync(runner, 'utf8');
  let keptGoing = false;
  if (keepGoing) {
    const wrapped = keepGoingRunner(text);
    if (wrapped) {
      text = wrapped;
      keptGoing = true;
    } else if (onLine) {
      onLine('the generated runner has an unexpected shape — it runs as generated and stops at the first failure');
    }
  }
  if (wanted.length) {
    const patched = filteredRunner(text, wanted, { method: selector });
    if (patched) {
      text = patched;
      filtered = true;
    } else if (onLine) {
      onLine('the generated runner has an unexpected shape — running every test and filtering the report');
    }
  }
  if (filtered || keptGoing) {
    /* A name of this RUN's: it used to be the selection's alone, and two
     * runs at once over different class sets wrote one file - the first
     * child loaded the second call's filter, and the first call to finish
     * deleted the file under the other. Beside the runner, for its
     * relative imports. */
    runnerCopies += 1;
    tmpEntry = path.join(base.out, `index-mcp-${(cls || (wanted.length ? 'selection' : 'all')).toLowerCase()}-${process.pid}-${runnerCopies}.mjs`);
    fs.writeFileSync(tmpEntry, text);
    entry = tmpEntry;
  }
  let spawned;
  try {
    /* V8 keeps ten frames of a stack by default, and a failure a few calls
     * deep in the code under test loses the test class's frame - which is
     * what tells a failing setup from a failing test (parseUnitOutput). */
    spawned = await spawnWithTimeout(node, ['--stack-trace-limit=100', entry], { cwd: base.cwd, timeoutMs: timeoutOf('A2UI5_MCP_UNIT_TIMEOUT_MS'), signal, onLine, env: appChildEnv() });
  } finally {
    if (tmpEntry) fs.rmSync(tmpEntry, { force: true });
  }
  const { code, stdout, stderr, timedOut, aborted } = spawned;
  if (aborted) return { ok: false, aborted: true, class: cls, ran: 0, tests: [], error: 'run_unit_tests cancelled by the client — the runner\'s process tree was killed' };
  if (timedOut) {
    const where = timedOutIn(stdout, { keepGoing: keptGoing });
    return { ok: false, timedOut: true, class: cls, ran: 0, tests: [], error: `${timedOutError('the unit test runner', 'A2UI5_MCP_UNIT_TIMEOUT_MS')}${where ? `. ${where}` : ''}` };
  }
  const parsed = parseUnitOutput(stdout, code, { locate: sourceLocator(base.out), keepGoing: keptGoing });
  if (wanted.length && !filtered) {
    /* the unfiltered run: the report is narrowed instead (and to the method) */
    const mine = (t) => wanted.includes(t.object)
      && (!selector || (sameName(t.before || t.method, selector.method) && (!selector.localClass || sameName(t.localClass, selector.localClass))));
    parsed.tests = parsed.tests.filter(mine);
    parsed.failures = parsed.failures.filter(mine);
    const listed = new Set(parsed.tests.map((t) => testKey(t.object, t.localClass, t.method)));
    parsed.ran = parsed.tests.filter((t) => !t.skipped).length
      + new Set(parsed.failures.filter((f) => !f.fixture).map((f) => testKey(f.object, f.localClass, f.method)).filter((k) => !listed.has(k))).size;
    parsed.passed = parsed.tests.filter((t) => t.status === 'passed').length;
    parsed.skipped = parsed.tests.filter((t) => t.skipped).length;
    parsed.failed = parsed.failures[0] || null;
    parsed.ok = code === 0 && parsed.failures.length === 0;
  }
  return {
    ...parsed,
    class: cls,
    ...(wanted.length > 1 ? { classes: wanted } : {}),
    ...(selector ? { method: selector.localClass ? `${selector.localClass}->${selector.method}` : selector.method } : {}),
    filtered,
    keepGoing: keptGoing,
    ...(code !== 0 && !parsed.failed ? { error: (stderr || stdout).trim().slice(-2000) } : {}),
  };
}
