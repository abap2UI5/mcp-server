// lib/flow.mjs and scripts/ci-flow.mjs: a recorded walk through an app,
// replayed. Sibling-free: the app is a fake client answering snapshots, so
// what is pinned is the comparison - what fails a replay (a changed
// behaviour) and what must not (row order, ids, a value that differs between
// two runs). The real loop - flow_record and flow_run on the flight demo, a
// reordered table passing, a changed popup title failing, verify_project's
// `flows` stage, abap2ui5-flow in a project - was run when it was written
// (CHANGELOG).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { essence, stableEssence, compareEssence, parseFlow, recordFlow, runFlow, flowFiles, flowsDirOf, FLOW_VERSION } from '../lib/flow.mjs';
import { parseArgs, replay, reportLines } from '../scripts/ci-flow.mjs';

const ROWS = [
  { CARRNAME: 'Lufthansa', CITYTO: 'New York', FLDATE: '2027-01-18' },
  { CARRNAME: 'Lufthansa', CITYTO: 'Berlin', FLDATE: '2027-01-21' },
  { CARRNAME: 'Delta', CITYTO: 'Frankfurt', FLDATE: '2027-01-17' },
];

/* A fake app: a list, a search, a row press opening a popup. `opts` changes
 * its behaviour the way an edit of the class would. */
function fakeApp(opts = {}) {
  let n = 0;
  const list = (search) => {
    let rows = ROWS.filter((r) => !search || r.CARRNAME.includes(search));
    if (opts.reverse) rows = [...rows].reverse();
    return rows;
  };
  const main = (search, extra = {}) => ({
    snapshotVersion: 1, session: `S${n += 1}`, app: 'ZCL_FLIGHTS', title: 'Flights', layer: 'main',
    fields: [{ id: `f${n}`, path: '/SEARCH', value: search }, ...(opts.clock ? [{ id: 'f9', path: '/NOW', value: String(Date.now()) }] : [])],
    actions: [{ id: `a${n}`, event: 'SEARCH', enabled: true, scope: 'screen' }, { id: 'a2', event: 'DETAIL', enabled: true, scope: 'row', table: 't1' }],
    tables: [{ id: 't1', path: '/T_FLIGHT', rowCount: list(search).length, rows: list(search) }],
    messages: [], texts: [], unsupported: [], ...extra,
  });
  const state = new Map();
  return {
    async start() {
      const s = main('');
      state.set(s.session, { search: '' });
      return s;
    },
    async act(session, { values, event, row }) {
      const was = state.get(session);
      if (!was) throw new Error(`no session ${session}`);
      const search = values && values['/SEARCH'] !== undefined ? values['/SEARCH'] : was.search;
      if (event === 'DETAIL') {
        const r = list(search)[row];
        const s = {
          ...main(search), title: opts.title ? opts.title(r) : `${r.CARRNAME} to ${r.CITYTO}`, layer: 'popup',
          fields: [], actions: [{ id: 'a1', event: '@CLOSE_POPUP', enabled: true, scope: 'screen' }], tables: [],
          texts: [`Date: ${r.FLDATE}`],
        };
        state.set(s.session, { search });
        return s;
      }
      if (event === 'BOOM') throw new Error('the backend refused the roundtrip - HTTP 500');
      const s = main(search);
      state.set(s.session, { search });
      return s;
    },
  };
}

const STEPS = [{ values: { '/SEARCH': 'Lufthansa' }, event: 'SEARCH' }, { event: 'DETAIL', row: 1 }];

test('a recorded flow replays green on the same app', async () => {
  const { flow, dropped } = await recordFlow(fakeApp(), { app: 'zcl_flights', name: 'search, detail', steps: STEPS }, { gapMs: 0 });
  assert.equal(flow.flowVersion, FLOW_VERSION);
  assert.equal(flow.app, 'ZCL_FLIGHTS');
  assert.deepEqual(dropped, []);
  assert.deepEqual(flow.steps[1].rowIs, ROWS[1], 'row 1 of the filtered list, recorded by its content');
  assert.equal(flow.steps[1].row, undefined, 'the index is not kept beside the content');
  assert.equal(flow.steps[1].expect.title, 'Lufthansa to Berlin');
  const res = await runFlow(fakeApp(), parseFlow(JSON.stringify(flow)));
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.deepEqual(res.steps.map((s) => s.step), ['start', '1 SEARCH', '2 DETAIL']);
});

test('row order is no behaviour: the rows compare as a multiset and the acted-on row is found by content', async () => {
  const { flow } = await recordFlow(fakeApp(), { app: 'zcl_flights', steps: STEPS }, { gapMs: 0 });
  const res = await runFlow(fakeApp({ reverse: true }), flow);
  assert.equal(res.ok, true, JSON.stringify(res));
});

test('a changed behaviour fails the step it shows in, with what was expected and what came', async () => {
  const { flow } = await recordFlow(fakeApp(), { app: 'zcl_flights', steps: STEPS }, { gapMs: 0 });
  const res = await runFlow(fakeApp({ title: (r) => `${r.CARRNAME} - ${r.CITYTO}` }), flow);
  assert.equal(res.ok, false);
  assert.equal(res.failedAt, '2 DETAIL');
  assert.deepEqual(res.steps[2].differences, [{ at: 'title', expected: 'Lufthansa to Berlin', actual: 'Lufthansa - Berlin' }]);
  assert.ok(res.steps.slice(0, 2).every((s) => s.ok));
});

test('a fact that differs between the recording runs is not asserted, and said so', async () => {
  const { flow, dropped } = await recordFlow(fakeApp({ clock: true }), { app: 'zcl_flights', steps: STEPS.slice(0, 1) }, { gapMs: 2 });
  assert.ok(!('/NOW' in flow.start.expect.fields));
  assert.ok(dropped.includes('start: fields./NOW'), dropped.join(', '));
  assert.equal((await runFlow(fakeApp({ clock: true }), flow)).ok, true);
});

test('a message whose text differs between the runs is asserted by its type, not as absent', async () => {
  // "Saved at <time>": dropping the message recorded "no message", and every replay of the unchanged app failed
  const app = (extra = [], text = (n) => `Saved at ${n}`) => {
    let n = 0;
    return {
      async start() { return { session: 'S', title: 'T', messages: [] }; },
      async act() {
        n += 1;
        return { session: 'S', title: 'T', messages: [{ type: 'success', text: text(Math.random() + n) }, { type: 'info', text: 'Order 1' }, ...extra] };
      },
    };
  };
  const { flow, dropped } = await recordFlow(app(), { app: 'zcl_a', steps: [{ event: 'SAVE' }] }, { gapMs: 0 });
  assert.deepEqual(dropped, ['step 1: messages.text']);
  assert.deepEqual(flow.steps[0].expect.messages, [{ text: 'Order 1', type: 'info' }, { type: 'success' }]);
  assert.equal((await runFlow(app(), flow)).ok, true);
  const extra = await runFlow(app([{ type: 'error', text: 'Posting failed' }]), flow);
  assert.deepEqual(extra.steps[1].differences.map((d) => d.at), ['messages'], 'an extra message is still a change');
  const gone = JSON.parse(JSON.stringify(flow));
  gone.steps[0].expect.messages.push({ type: 'success' });
  assert.equal((await runFlow(app(), gone)).ok, false, 'a message that does not come is one too');
  // runs that do not even agree on the messages' types assert none
  const a = essence({ messages: [{ type: 'error', text: 'x' }] });
  const { essence: s, dropped: d } = stableEssence(a, essence({ messages: [] }));
  assert.equal(s.messages, undefined);
  assert.deepEqual(d, ['messages']);
  assert.deepEqual(compareEssence(s, a), []);
});

/* A list whose rows are rebuilt per start, with what `cells(i, start)` says; PICK shows the picked row's ID. */
function listApp(cells, { reverse = () => false } = {}) {
  let starts = 0;
  let rows = [];
  const screen = (title) => ({
    session: 'S', title, actions: [{ id: 'a1', event: 'PICK', enabled: true, scope: 'row', table: 't1' }],
    tables: [{ id: 't1', path: '/T', rowCount: rows.length, rows }],
  });
  return {
    async start() {
      starts += 1;
      rows = [0, 1, 2].map((i) => cells(i, starts));
      if (reverse(starts)) rows.reverse();
      return screen('List');
    },
    async act(session, { row }) { return screen(`picked ${rows[row].ID}`); },
  };
}

test('the acted-on row is found by the cells that stay the same, not by a timestamp in it', async () => {
  let clock = 0;
  const stamped = (i) => ({ ID: `${i}`, NAME: `Name ${i}`, STAMP: `${clock += 1}` });
  const { flow, dropped } = await recordFlow(listApp(stamped), { app: 'zcl_a', steps: [{ event: 'PICK', row: 1 }] }, { gapMs: 0 });
  assert.deepEqual(flow.steps[0].rowIs, { ID: '1', NAME: 'Name 1' });
  assert.equal(flow.steps[0].row, undefined);
  assert.ok(dropped.includes('step 1: rowIs.STAMP'), dropped.join(', '));
  assert.equal((await runFlow(listApp(stamped, { reverse: () => true }), flow)).ok, true);
  const gone = await runFlow(listApp((i) => ({ ...stamped(i), ID: `${i + 7}` })), flow);
  assert.match(gone.steps[1].error, /not in the table any more/);

  // what is left fits several rows: the index tells them apart
  const alike = (i) => ({ ID: `${i}-${clock += 1}`, NAME: 'same' });
  const two = (await recordFlow(listApp(alike), { app: 'zcl_a', steps: [{ event: 'PICK', row: 1 }] }, { gapMs: 0 })).flow;
  assert.deepEqual([two.steps[0].rowIs, two.steps[0].row], [{ NAME: 'same' }, 1]);
  // no stable cell at all: the index alone
  const none = (await recordFlow(listApp(() => ({ ID: `${clock += 1}` })), { app: 'zcl_a', steps: [{ event: 'PICK', row: 2 }] }, { gapMs: 0 })).flow;
  assert.deepEqual([none.steps[0].rowIs, none.steps[0].row], [undefined, 2]);
});

test('the recording runs act on the same row wherever it is, as a replay does', async () => {
  const app = listApp((i) => ({ ID: `${i}` }), { reverse: (n) => n % 2 === 0 });
  const { flow, dropped } = await recordFlow(app, { app: 'zcl_a', steps: [{ event: 'PICK', row: 0 }] }, { gapMs: 0 });
  assert.deepEqual(dropped, []);
  assert.deepEqual(flow.steps[0].rowIs, { ID: '0' });
  assert.equal(flow.steps[0].expect.title, 'picked 0');
});

test('the ids of a screen are not kept: a step is written by model path and event name', async () => {
  // the change a replay must survive: a field and a button before the ones the flow used shift every id
  const app = ({ more = false, label = 'Sort down', gone = false } = {}) => {
    const values = {};
    const screen = (title) => {
      const fields = [...(more ? ['/NEW'] : []), '/FIRST', '/SECOND'].map((path, i) => ({ id: `f${i + 1}`, path, value: values[path] ?? '' }));
      const actions = [
        ...(more ? [{ event: 'DELETE', label: 'Delete' }] : []),
        { event: 'SAVE', label: 'Save' }, { event: 'SORT', label: 'Sort up', args: ['ASC'] },
        ...(gone ? [] : [{ event: 'SORT', label, args: ['DESC'] }]),
        { event: 'PICK', label: 'Pick', scope: 'row', table: 't1' }, { event: 'PICK', label: 'Pick', scope: 'row', table: 't2' },
      ].map((a, i) => ({ id: `a${i + 1}`, enabled: true, scope: 'screen', args: [], ...a }));
      const rows = [{ ID: '1' }];
      return { session: 'S', title, fields, actions, tables: [{ id: 't1', path: '/T_ONE', rowCount: 1, rows }, { id: 't2', path: '/T_TWO', rowCount: 1, rows },
        { id: 't3', path: '/T_ONE', rowCount: 1, rows, editableCells: ['ADR/CITY'] }] };
    };
    return {
      async start() { return screen('start'); },
      async act(session, { values: v, event, row }) {
        const now = screen('');
        for (const [k, x] of Object.entries(v || {})) values[(now.fields.find((f) => f.id === k) || { path: k }).path] = x;
        const a = now.actions.find((x) => x.id === event)
          || now.actions.find((x) => x.event === event && (x.scope === 'row') === (row !== undefined && row !== null));
        return screen(`${a.event} ${a.args.join()}${a.table || ''}`);
      },
    };
  };
  const steps = [{ values: { f2: 'B', 't1/0/ID': '9', 't3/0/ADR/CITY': 'Ulm' }, event: 'a1' }, { event: 'a2' }, { event: 'a3' }, { event: 'a4', row: 0 }, { event: 'a5', row: 0 }];
  const { flow } = await recordFlow(app(), { app: 'zcl_a', steps }, { gapMs: 0 });
  assert.deepEqual(flow.steps[0].values, { '/SECOND': 'B', '/T_ONE/0/ID': '9', '/T_ONE/0/ADR/CITY': 'Ulm' }, 'a field of a structure, in the second table that shows it, too');
  assert.deepEqual(flow.steps.map((s) => s.event), ['SAVE', 'SORT', 'SORT', 'PICK', 'PICK']);
  assert.deepEqual(flow.steps.map((s) => s.actionIs), [undefined, undefined,
    { label: 'Sort down', args: ['DESC'] }, undefined, { label: 'Pick', args: [], table: '/T_TWO' }], 'said only where the name alone fires another action');
  assert.equal(flow.steps[2].expect.title, 'SORT DESC');
  const moved = await runFlow(app({ more: true }), parseFlow(JSON.stringify(flow)));
  assert.equal(moved.ok, true, JSON.stringify(moved));
  assert.equal((await runFlow(app({ label: 'Sort down (3)' }), flow)).ok, true, 'the arguments name it when the label moved on');
  const gone = await runFlow(app({ gone: true }), flow);
  assert.equal(gone.failedAt, '3 SORT');
  assert.match(gone.steps[3].error, /not on the screen any more: SORT .*DESC/);
});

test('a step that is none is refused before anything runs', async () => {
  const never = { start: () => assert.fail('started') };
  await assert.rejects(recordFlow(never, { app: 'zcl_a', steps: [null] }), /step 1 is no object/);
  await assert.rejects(recordFlow(never, { app: 'zcl_a', steps: [{ event: 'A' }, { action: 'SAVE' }] }), /step 2 has 'action' - a step takes values, event, row and args/);
});

test('ignore: an essence path the flow names is never compared', () => {
  const a = essence({ title: 'T', fields: [{ path: '/A', value: 1 }], texts: ['x'] });
  const b = essence({ title: 'T', fields: [{ path: '/A', value: 2 }], texts: [] });
  assert.equal(compareEssence(a, b).length, 2);
  assert.deepEqual(compareEssence(a, b, ['fields./A', 'texts']), []);
});

test('what the recording did not hold is no failure; a recorded fact gone is', () => {
  const recorded = essence({ title: 'T', actions: [{ event: 'SAVE' }], fields: [{ path: '/A', value: 1 }] });
  const more = essence({ title: 'T', actions: [{ event: 'SAVE' }, { event: 'NEW' }], fields: [{ path: '/A', value: 1 }, { path: '/B', value: 2 }] });
  assert.deepEqual(compareEssence(recorded, more), []);
  const less = essence({ title: 'T', actions: [{ event: 'SAVE', enabled: false }], fields: [] });
  assert.deepEqual(compareEssence(recorded, less).map((d) => d.at), ['fields./A', 'actions']);
});

test('messages and rows are compared whole: an extra error message or row is a change', () => {
  const recorded = essence({ messages: [], tables: [{ path: '/T', rowCount: 1, rows: [{ A: 1 }] }] });
  const now = essence({ messages: [{ type: 'error', text: 'boom', source: 'toast' }], tables: [{ path: '/T', rowCount: 2, rows: [{ A: 1 }, { A: 2 }] }] });
  assert.deepEqual(compareEssence(recorded, now).map((d) => d.at), ['tables./T.rowCount', 'tables./T.rows', 'messages']);
});

test('ids, the session and the order of actions are no part of the essence', () => {
  const one = essence({ session: 'S1', actions: [{ id: 'a1', event: 'B' }, { id: 'a2', event: 'A' }], fields: [{ id: 'f1', path: '/X', value: 1 }] });
  const two = essence({ session: 'S2', actions: [{ id: 'a7', event: 'A' }, { id: 'a3', event: 'B' }], fields: [{ id: 'f4', path: '/X', value: 1 }] });
  assert.deepEqual(one, two);
});

test('a truncated table keeps its row count and no rows', () => {
  const e = essence({ tables: [{ path: '/T', rowCount: 500, rows: [{ A: 1 }], truncated: true }] });
  assert.deepEqual(e.tables['/T'], { rowCount: 500 });
});

test('stableEssence keeps what two runs share', () => {
  const a = essence({ title: 'x', texts: ['a', 'b'], tables: [{ path: '/T', rowCount: 1, rows: [{ A: 1 }] }] });
  const b = essence({ title: 'y', texts: ['a'], tables: [{ path: '/T', rowCount: 1, rows: [{ A: 2 }] }] });
  const { essence: s, dropped } = stableEssence(a, b);
  assert.equal(s.title, undefined);
  assert.deepEqual(s.texts, ['a']);
  assert.deepEqual(s.tables['/T'], { rowCount: 1 });
  assert.deepEqual(dropped, ['title', 'tables./T.rows', 'texts']);
});

test('a step whose act fails ends the replay there; a row that is gone too', async () => {
  const { flow } = await recordFlow(fakeApp(), { app: 'zcl_flights', steps: STEPS }, { gapMs: 0 });
  const boom = { ...flow, steps: [{ event: 'BOOM', expect: {} }, ...flow.steps] };
  const res = await runFlow(fakeApp(), boom);
  assert.equal(res.failedAt, '1 BOOM');
  assert.match(res.steps[1].error, /HTTP 500/);
  const gone = JSON.parse(JSON.stringify(flow));
  gone.steps[1].rowIs = { CARRNAME: 'Nobody' };
  const r2 = await runFlow(fakeApp(), gone);
  assert.equal(r2.ok, false);
  assert.match(r2.steps[2].error, /not in the table any more/);
});

test('a flow file is checked before it runs', () => {
  assert.throws(() => parseFlow('{'), /no JSON/);
  assert.throws(() => parseFlow('{"flowVersion":2,"app":"Z","steps":[]}'), /flowVersion 2/);
  assert.throws(() => parseFlow('{"flowVersion":1,"app":"bad name!","steps":[]}'), /class name/);
  assert.throws(() => parseFlow('{"flowVersion":1,"app":"ZCL_A","steps":{}}'), /steps/);
  assert.throws(() => parseFlow('{"flowVersion":1,"app":"ZCL_A","steps":[],"ignore":[1]}'), /ignore/);
  // not left to the replay: thrown there it ended the run of every other flow, naming no file
  assert.throws(() => parseFlow('{"flowVersion":1,"app":"ZCL_A","steps":[],"params":{"a b":1}}', 'x.flow.json'), /^Error: x\.flow\.json: params: 'a b'/);
  assert.equal(parseFlow('{"flowVersion":1,"app":"ZCL_A","steps":[]}').app, 'ZCL_A');
});

test('the flows folder: at or above the class, not past the repository root', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'flows-'));
  const repo = path.join(base, 'repo');
  fs.mkdirSync(path.join(repo, 'src', 'pkg'), { recursive: true });
  fs.mkdirSync(path.join(repo, '.git'));
  fs.writeFileSync(path.join(repo, 'src', 'pkg', 'zcl_a.clas.abap'), '');
  fs.mkdirSync(path.join(base, 'flows'));
  assert.equal(flowsDirOf(path.join(repo, 'src', 'pkg', 'zcl_a.clas.abap')), null, 'a flows folder above the repository is not this project\'s');
  fs.mkdirSync(path.join(repo, 'flows'));
  fs.writeFileSync(path.join(repo, 'flows', 'b.flow.json'), '{}');
  fs.writeFileSync(path.join(repo, 'flows', 'a.flow.json'), '{}');
  fs.writeFileSync(path.join(repo, 'flows', 'notes.md'), '');
  assert.equal(flowsDirOf(path.join(repo, 'src', 'pkg', 'zcl_a.clas.abap')), path.join(repo, 'flows'));
  assert.deepEqual(flowFiles(path.join(repo, 'flows')).map((f) => path.basename(f)), ['a.flow.json', 'b.flow.json']);
});

test('abap2ui5-flow: its arguments and its report', () => {
  assert.deepEqual(parseArgs([]), { paths: ['src'], flows: null, json: false });
  assert.deepEqual(parseArgs(['src', 'lib', '--flows', 'f', '--json']), { paths: ['src', 'lib'], flows: 'f', json: true });
  assert.throws(() => parseArgs(['--nope']), /unknown option/);
  assert.throws(() => parseArgs(['src', '--flows']), /--flows needs a folder/);
  assert.throws(() => parseArgs(['--flows', '--json']), /--flows needs a folder/);
  const lines = reportLines([
    { file: '/x/a.flow.json', name: 'ok one', ok: true, steps: [{ step: 'start', ok: true }] },
    { file: '/x/b.flow.json', ok: false, steps: [{ step: '2 DETAIL', ok: false, differences: [{ at: 'title', expected: 'a', actual: 'b' }] }] },
  ]);
  assert.deepEqual(lines, ['PASS a.flow.json - ok one', 'FAIL b.flow.json', '  step 2 DETAIL: the screen differs', '    title: expected "a", got "b"']);
});

test('abap2ui5-flow: a flow of a class the build does not hold says so and starts nothing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-replay-'));
  const files = ['ZCL_NOPE', 'ZCL_FLIGHTS'].map((app, i) => {
    const file = path.join(dir, `${i}.flow.json`);
    fs.writeFileSync(file, JSON.stringify({ flowVersion: 1, app, steps: [] }));
    return file;
  });
  const started = [];
  const client = { start: async (app) => { started.push(app); return { session: 'S' }; } };
  const standing = (app) => (app === 'ZCL_NOPE' ? { state: 'not-deployed', message: 'ZCL_NOPE is not in the build' } : { state: 'changed', message: 'older' });
  const [nope, ok] = await replay(files, client, { paths: ['src'], standing });
  assert.equal(nope.ok, false);
  assert.match(nope.error, /^ZCL_NOPE is not in the build; .*the folders it is given: src$/);
  assert.equal(ok.ok, true, 'the other flows are replayed');
  assert.deepEqual(started, ['ZCL_FLIGHTS']);
});

test('a flow recorded before a layout cell was described replays: its null COL<n> states nothing, the other columns still count', async () => {
  const essenceOf = (rows) => essence({ tables: [{ path: '/T', rowCount: rows.length, rows }] });
  const old = essenceOf([{ ID: '1', COL2: null }, { ID: '2', COL2: null }]);
  assert.deepEqual(compareEssence(old, essenceOf([{ ID: '1', NAME: 'a' }, { ID: '2', NAME: 'b' }])), []);
  assert.equal(compareEssence(old, essenceOf([{ ID: '1', NAME: 'a' }, { ID: '3', NAME: 'b' }])).length, 1, 'another ID is a change');
  assert.deepEqual(compareEssence(essenceOf([{ ID: '1', NAME: null }]), essenceOf([{ ID: '1' }])), [], 'a named one that held nothing: a list inside a row');
  // the row a step acted on, found by what was recorded of it
  const acted = [];
  const client = {
    async start() {
      return { session: 'S', actions: [{ event: 'DEL', scope: 'row', table: 't1' }], tables: [{ id: 't1', path: '/T', rowCount: 2, rows: [{ ID: '1', NAME: 'a' }, { ID: '2', NAME: 'b' }] }] };
    },
    async act(session, { row }) {
      acted.push(row);
      return { session };
    },
  };
  const res = await runFlow(client, { flowVersion: FLOW_VERSION, app: 'Z', steps: [{ event: 'DEL', rowIs: { ID: '2', COL2: null } }] });
  assert.deepEqual([res.ok, acted], [true, [1]]);
});

test('a model table shown as a list and as tiles is the list\'s rows, whichever comes last', () => {
  const list = { path: '/T', control: 'sap.m.List', rowCount: 1, rows: [{ TITLE: 'a' }] };
  const tiles = { path: '/T', control: 'sap.m.FlexBox', rowCount: 1, rows: [{ KEY: 'k' }] };
  for (const tables of [[list, tiles], [tiles, list]]) assert.deepEqual(essence({ tables }).tables['/T'].rows, [{ TITLE: 'a' }]);
  assert.deepEqual(essence({ tables: [tiles] }).tables['/T'].rows, [{ KEY: 'k' }]);
});

test('a step whose event tiles and a list both fire goes to the one that has the recorded row', async () => {
  const acted = [];
  const client = {
    async start() {
      return {
        session: 'S',
        actions: [{ id: 'a1', event: 'OPEN', enabled: true, scope: 'row', table: 't1' }, { id: 'a2', event: 'OPEN', enabled: true, scope: 'row', table: 't2' }],
        tables: [{ id: 't1', path: '/T', rowCount: 2, rows: [{ K: 'k0' }, { K: 'k1' }] }, { id: 't2', path: '/T', rowCount: 2, rows: [{ A: 'a0' }, { A: 'a1' }] }],
      };
    },
    async act(session, { event, row }) {
      acted.push([event, row]);
      return { ...(await this.start()), session };
    },
  };
  const replay = (rowIs) => runFlow(client, { flowVersion: FLOW_VERSION, app: 'Z', steps: [{ event: 'OPEN', rowIs }] });
  assert.equal((await replay({ A: 'a1' })).ok, true, 'recorded while the tiles were no table');
  assert.equal((await replay({ K: 'k1' })).ok, true);
  assert.deepEqual(acted, [['a2', 1], ['OPEN', 1]]);
  assert.match((await replay({ A: 'gone' })).steps[1].error, /is not in the table any more/);
});
