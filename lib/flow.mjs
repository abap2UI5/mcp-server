/*
 * flows - a verified walk through an app, kept as a file and replayed.
 *
 * WHY: an agent fires every event of an app once with app_start / app_act,
 * sees that it works, and then the knowledge is gone - the next change can
 * break the popup nobody opens again. A flow is that walk written down: the
 * start, then per step the values filled and the event fired, and what the
 * screen showed after it. Replaying it later - by the agent (flow_run), by
 * verify_app / verify_project, and in CI (the abap2ui5-flow bin) - fails
 * when the app behaves differently, and only then.
 *
 * WHY a file of snapshot facts and not a generated ABAP test class: the
 * snapshot (docs/agent-snapshot.md) IS what the agent verified - fields,
 * actions, tables, messages, read from the app's own JSON protocol - so a
 * recorded flow states exactly that, with nothing translated. An ABAP test
 * of a screen needs a client double that interprets the view
 * (z2ui5_cl_ui5_test is deprecated, its successor headless-frontend is an
 * addon a project may not have), and its assertions would be a second
 * spelling of the snapshot in ABAP. The snapshot client also runs against a
 * real system (the VS Code extension vendors it), so a flow is not tied to
 * the local backend.
 *
 * WHAT is compared - the ESSENCE of a snapshot (essence()): the title, the
 * layer (main or popup), the field values by model path, the events the
 * screen offers, each table's row count and rows, the messages and the
 * static texts. NOT compared: ids (f1, a3, t1 - per snapshot), the session,
 * labels of controls that bind nothing.
 *
 * A step names its fields by model path and its action by event name: an id
 * an agent passed (app_act takes f2 and a3) is written as what it meant on
 * the screen it was recorded on. The next button of the page shifts the ids,
 * and a flow that said a3 pressed another one.
 *
 * WHAT is noise - three rules, so a flow does not fail on what the app does
 * not promise:
 *   - row order: rows are compared as a multiset (sorted canonically), and
 *     a step's `row` is recorded as the row's content (`rowIs`), found again
 *     by content on replay - by the cells that came out the same in every
 *     recording run, a row with a timestamp in it is found by the others;
 *   - anything that differs between two runs of the same steps: recordFlow
 *     runs the flow twice more, a second apart, and drops every fact that
 *     did not come out the same (a timestamp, a generated id, a counter).
 *     Of a message only the text goes: its type is kept, so the message must
 *     still come, and an extra one is still a change;
 *   - what the flow names under `ignore` (a list of essence paths, e.g.
 *     "texts", "fields./S_SCREEN/CREATED_AT", "tables./T_LOG.rows") - the
 *     agent or a person adds what the double run cannot see.
 * Facts the app shows that the recording did not hold (a new field, an
 * extra button, a longer text list) are not a failure; a recorded fact that
 * is missing or different is. Messages and table rows are compared whole:
 * an extra error message or an extra row is a changed behaviour.
 */
import fs from 'fs';
import path from 'path';
import { startParams } from './args.mjs';
import { isListControl } from './snapshot.mjs';

export const FLOW_VERSION = 1;
export const FLOW_SUFFIX = '.flow.json';
/** Rows per table a replay reads - the snapshot's ceiling. */
export const FLOW_MAX_ROWS = 200;
/** At most this many steps per flow. */
export const MAX_STEPS = 50;

const canon = (v) => JSON.stringify(sortKeys(v));
function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]));
  return v;
}
const sortedCanon = (list) => [...list].sort((a, b) => (canon(a) < canon(b) ? -1 : canon(a) > canon(b) ? 1 : 0));

/** The comparable facts of a snapshot. Pure. */
export function essence(snapshot) {
  const s = snapshot || {};
  const fields = {};
  for (const f of s.fields || []) if (f && f.path) fields[f.path] = f.value === undefined ? null : f.value;
  const tables = {};
  for (const t of s.tables || []) {
    const key = t.path || t.name || t.label;
    if (!key) continue;
    // one model table shown twice, as a list and as tiles: the list speaks for
    // it, as it did when the tiles were not in a snapshot - whichever is last
    if (key in tables && t.control && !isListControl(t.control)) continue;
    tables[key] = {
      rowCount: t.rowCount ?? (t.rows || []).length,
      ...(t.truncated ? {} : { rows: sortedCanon(t.rows || []) }),
    };
  }
  const actions = [...new Set((s.actions || []).filter((a) => a && a.enabled !== false && a.event).map((a) => a.event))].sort();
  const messages = sortedCanon((s.messages || []).map((m) => ({ type: m.type, text: m.text })));
  const texts = [...new Set((s.texts || []).map(String))].sort();
  return { title: s.title ?? null, layer: s.layer || 'main', fields, actions, tables, messages, texts };
}

/* multiset intersection of two canonically sorted lists */
function intersect(a, b) {
  const rest = b.map(canon);
  const out = [];
  for (const x of a) {
    const i = rest.indexOf(canon(x));
    if (i >= 0) {
      rest.splice(i, 1);
      out.push(x);
    }
  }
  return out;
}

/* `messages` with each text dropped that `other` does not repeat; null when
 * the two do not even carry the same number of messages of each type.
 * Leaving the message out instead would assert that it does NOT come -
 * messages are compared whole - so "Saved at <time>" failed every replay. */
function stableMessages(messages, other) {
  const common = intersect(messages, other);
  const rest = [...messages];
  const otherRest = other.map(canon);
  for (const m of common) {
    rest.splice(rest.findIndex((x) => canon(x) === canon(m)), 1);
    otherRest.splice(otherRest.indexOf(canon(m)), 1);
  }
  const types = (list) => canon(list.map((m) => String(m.type)).sort());
  if (types(rest) !== types(otherRest.map((x) => JSON.parse(x)))) return null;
  return sortedCanon([...common, ...rest.map((m) => ({ type: m.type }))]);
}

/* Whether the messages are the recorded ones and no other; a recorded
 * message without a text stands for any one of its type. */
function sameMessages(expected, actual) {
  const rest = [...actual];
  for (const e of [...expected.filter((m) => m.text !== undefined), ...expected.filter((m) => m.text === undefined)]) {
    const i = rest.findIndex((m) => (e.text === undefined ? m.type === e.type : canon(m) === canon(e)));
    if (i < 0) return false;
    rest.splice(i, 1);
  }
  return !rest.length;
}

/**
 * `base` with every fact dropped that `other` (the same steps, run again)
 * does not repeat. Answers { essence, dropped: [paths] }. Pure.
 */
export function stableEssence(base, other) {
  const dropped = [];
  const e = JSON.parse(JSON.stringify(base));
  if (canon(e.title) !== canon(other.title)) {
    delete e.title;
    dropped.push('title');
  }
  for (const k of Object.keys(e.fields)) {
    if (!(k in other.fields) || canon(e.fields[k]) !== canon(other.fields[k])) {
      delete e.fields[k];
      dropped.push(`fields.${k}`);
    }
  }
  for (const k of Object.keys(e.tables)) {
    const o = other.tables[k];
    if (!o || o.rowCount !== e.tables[k].rowCount) {
      delete e.tables[k];
      dropped.push(`tables.${k}`);
    } else if (e.tables[k].rows && canon(e.tables[k].rows) !== canon(o.rows)) {
      delete e.tables[k].rows;
      dropped.push(`tables.${k}.rows`);
    }
  }
  if (e.messages) {
    const kept = stableMessages(e.messages, other.messages || []);
    if (!kept) {
      delete e.messages;
      dropped.push('messages');
    } else if (canon(kept) !== canon(e.messages)) {
      e.messages = kept;
      dropped.push('messages.text');
    }
  }
  for (const k of ['actions', 'texts']) {
    const kept = intersect(e[k], other[k] || []);
    if (kept.length !== e[k].length) dropped.push(k);
    e[k] = kept;
  }
  return { essence: e, dropped };
}

/*
 * Rows as a flow recorded them beside the rows of today. A flow recorded
 * while a cell that is a layout (an HBox with a text and a button) was one
 * column COL<n>, null in every row, still holds that column; the snapshot
 * describes the controls inside the cell by now - and a list inside a row
 * was columns under their own names, null as well. A recorded null nobody
 * shows any more states nothing, and the columns that came for it are facts
 * the recording did not hold: both are left out, the rest is compared whole.
 */
function asRecorded(recorded, rows) {
  const gone = [...new Set(recorded.flatMap((r) => Object.keys(r || {})))]
    .filter((k) => recorded.every((r) => r[k] === null || r[k] === undefined) && !rows.some((r) => r && k in r));
  if (!gone.length) return { recorded, rows };
  const keys = new Set(recorded.flatMap((r) => Object.keys(r)).filter((k) => !gone.includes(k)));
  const pick = (r) => Object.fromEntries(Object.entries(r || {}).filter(([k]) => keys.has(k)));
  return { recorded: recorded.map(pick), rows: rows.map(pick) };
}

const ignored = (ignore, p) => ignore.some((i) => p === i || p.startsWith(`${i}.`));

/**
 * What of `expected` the `actual` essence does not hold: [{ at, expected,
 * actual }]. Recorded facts only - see the header for what counts. Pure.
 */
export function compareEssence(expected, actual, ignore = []) {
  const diffs = [];
  const miss = (at, exp, act) => {
    if (!ignored(ignore, at)) diffs.push({ at, expected: exp, actual: act === undefined ? null : act });
  };
  if ('title' in expected && canon(expected.title) !== canon(actual.title)) miss('title', expected.title, actual.title);
  if ('layer' in expected && expected.layer !== actual.layer) miss('layer', expected.layer, actual.layer);
  for (const [k, v] of Object.entries(expected.fields || {})) {
    if (!(k in actual.fields)) miss(`fields.${k}`, v, '(no such field on the screen)');
    else if (canon(v) !== canon(actual.fields[k])) miss(`fields.${k}`, v, actual.fields[k]);
  }
  for (const [k, t] of Object.entries(expected.tables || {})) {
    const a = actual.tables[k];
    if (!a) {
      miss(`tables.${k}`, `${t.rowCount} row(s)`, '(no such table on the screen)');
      continue;
    }
    if (t.rowCount !== a.rowCount) miss(`tables.${k}.rowCount`, t.rowCount, a.rowCount);
    if (t.rows && !ignored(ignore, `tables.${k}.rows`)) {
      if (!a.rows) {
        miss(`tables.${k}.rows`, `${t.rows.length} row(s)`, '(more rows than a replay reads)');
      } else {
        const { recorded, rows } = asRecorded(t.rows, a.rows);
        const gone = recorded.filter((r) => !intersect([r], rows).length);
        const extra = rows.filter((r) => !intersect([r], recorded).length);
        if (gone.length || extra.length || recorded.length !== rows.length) {
          miss(`tables.${k}.rows`, { missing: gone.slice(0, 5) }, { unexpected: extra.slice(0, 5) });
        }
      }
    }
  }
  const lacking = (expected.actions || []).filter((e) => !(actual.actions || []).includes(e));
  if (lacking.length) miss('actions', lacking, '(not offered)');
  if (expected.messages && !sameMessages(expected.messages, actual.messages || [])) miss('messages', expected.messages, actual.messages);
  const textsGone = (expected.texts || []).filter((t) => !(actual.texts || []).includes(t));
  if (textsGone.length) miss('texts', textsGone, '(not shown)');
  return diffs;
}

/** A flow read from text, validated; throws with what is wrong. */
export function parseFlow(text, where = 'flow') {
  let flow;
  try {
    flow = JSON.parse(text);
  } catch (e) {
    throw new Error(`${where} is no JSON: ${e.message}`);
  }
  if (!flow || typeof flow !== 'object' || Array.isArray(flow)) throw new Error(`${where} is no flow object`);
  if (flow.flowVersion !== FLOW_VERSION) throw new Error(`${where}: flowVersion ${JSON.stringify(flow.flowVersion)} - this server reads ${FLOW_VERSION}`);
  if (typeof flow.app !== 'string' || !/^[A-Za-z][A-Za-z0-9_/]{0,29}$/.test(flow.app)) throw new Error(`${where}: app must be the class name`);
  if (!Array.isArray(flow.steps) || flow.steps.length > MAX_STEPS) throw new Error(`${where}: steps must be a list of at most ${MAX_STEPS}`);
  /* here, where the file is named and only this flow fails: thrown by the
   * replay it ended the whole run, every other flow's result with it */
  try {
    startParams(flow.params);
  } catch (e) {
    throw new Error(`${where}: ${e.message}`);
  }
  if (flow.ignore !== undefined && (!Array.isArray(flow.ignore) || flow.ignore.some((i) => typeof i !== 'string'))) {
    throw new Error(`${where}: ignore must be a list of essence paths`);
  }
  for (const [i, s] of flow.steps.entries()) {
    if (!s || typeof s !== 'object') throw new Error(`${where}: step ${i + 1} is no object`);
    if (s.event !== undefined && typeof s.event !== 'string') throw new Error(`${where}: step ${i + 1}: event must be an event name`);
  }
  return flow;
}

/** The action `event` (an action id or an event name) fires - app_act's own rule (findAction in lib/appclient.mjs). */
function actionOf(snapshot, event, row) {
  const actions = snapshot.actions || [];
  const byId = actions.find((a) => a.id === event);
  if (byId) return byId;
  const named = actions.filter((a) => a.event === event);
  const enabled = named.filter((a) => a.enabled !== false);
  const pool = enabled.length ? enabled : named;
  const given = row !== undefined && row !== null;
  const pick = pool.find((a) => (a.scope === 'row') === given) || pool[0];
  const on = (a) => !a.enabledRows || a.enabledRows.includes(Number(row));
  return !given || !pick || on(pick) ? pick : pool.find((a) => a.scope === 'row' && a.table === pick.table && on(a)) || pick;
}

/* `values` with the ids of this screen written as the model paths they
 * stand for. A path app_act would not resolve to the same field (two
 * controls on one path, this one the editable) keeps the id. */
function valuesByPath(snapshot, values) {
  if (!values || typeof values !== 'object' || Array.isArray(values)) return values;
  return Object.fromEntries(Object.entries(values).map(([key, value]) => {
    const f = (snapshot.fields || []).find((x) => x.id === key);
    if (f) return [f.path && (snapshot.fields.find((x) => x.path === f.path) || {}).id === f.id ? f.path : key, value];
    const cell = /^([^/]+)(\/\d+\/(.+))$/.exec(key);
    const t = cell && (snapshot.tables || []).find((x) => x.id === cell[1]);
    const named = t && t.path ? snapshot.tables.filter((x) => x.path === t.path) : [];
    const same = (named.find((x) => (x.editableCells || []).includes(cell[3])) || named[0]) === t; // app_act's own rule (resolveTarget)
    return [named.length && same ? `${t.path}${cell[2]}` : key, value];
  }));
}

/* The model path of the table a row action belongs to. */
const tableOf = (snapshot, a) => ((a.table && (snapshot.tables || []).find((t) => t.id === a.table)) || {}).path;

/* `event` as a flow keeps it: an action id as its event name - with what
 * else tells the action apart (`actionIs`) when that name alone would fire
 * another one: two SORT buttons with different arguments, a DELETE in each
 * of two tables. */
function eventByName(snapshot, event, row) {
  const a = (snapshot.actions || []).find((x) => x.id === event);
  if (!a || !a.event) return { event };
  if (actionOf(snapshot, a.event, row) === a) return { event: a.event };
  const table = tableOf(snapshot, a);
  return { event: a.event, actionIs: { label: a.label ?? '', args: a.args || [], ...(table ? { table } : {}) } };
}

/* The id of the action a step's `actionIs` describes, null when it is not on
 * the screen: the same arguments and label, else the only one with the same
 * arguments (a label may carry a counter), else the only one with the label. */
function actionMatching(snapshot, { event, actionIs }) {
  const named = (snapshot.actions || []).filter((a) => a.event === event && (!actionIs.table || tableOf(snapshot, a) === actionIs.table));
  const args = named.filter((a) => canon(a.args || []) === canon(actionIs.args || []));
  const label = named.filter((a) => (a.label ?? '') === actionIs.label);
  const both = args.filter((a) => label.includes(a));
  const hit = both[0] || (args.length === 1 && args[0]) || (label.length === 1 && label[0]);
  return hit ? hit.id : null;
}

/** The rows of the table the action `event` fires belongs to, in the snapshot's order. */
function rowsOfAction(snapshot, event) {
  const action = actionOf(snapshot, event, 0);
  if (!action || action.scope !== 'row') return null;
  const table = (snapshot.tables || []).find((t) => t.id === action.table);
  return table ? table.rows || [] : null;
}

/* The index of the row that holds every cell of `rowIs`, -1 for none. Of
 * several the one at `row`, which a recording keeps for exactly that case. */
function rowMatching(rows, rowIs, row) {
  const hits = rows.flatMap((r, i) => (r && Object.entries(rowIs).every(([k, v]) => canon(r[k]) === canon(v)) ? [i] : []));
  return hits.length ? (hits.includes(Number(row)) ? Number(row) : hits[0]) : -1;
}

/**
 * Replay `flow` through an app client (lib/appclient.mjs: start, act).
 * Answers { ok, app, steps: [{ step, ok, differences?, error? }], failedAt? }.
 * Stops at the first step whose act fails; a step whose screen differs is
 * reported and the replay goes on (the later steps may still say more).
 */
export async function runFlow(client, flow, { signal, query = '' } = {}) {
  const ignore = flow.ignore || [];
  const steps = [];
  let snap;
  try {
    snap = await client.start(flow.app, { values: flow.start && flow.start.values, maxRows: FLOW_MAX_ROWS, signal, query });
  } catch (e) {
    return { ok: false, app: flow.app, failedAt: 'start', steps: [{ step: 'start', ok: false, error: String((e && e.message) || e) }] };
  }
  const check = (label, expect) => {
    const differences = expect ? compareEssence(expect, essence(snap), ignore) : [];
    steps.push({ step: label, ok: !differences.length, ...(differences.length ? { differences } : {}) });
  };
  check('start', flow.start && flow.start.expect);
  for (const [i, s] of flow.steps.entries()) {
    const label = `${i + 1}${s.event ? ` ${s.event}` : ''}`;
    let row = s.row;
    let event = s.event;
    if (s.actionIs) {
      event = actionMatching(snap, s);
      if (!event) {
        steps.push({ step: label, ok: false, error: `the action this step fired is not on the screen any more: ${s.event} ${canon(s.actionIs).slice(0, 300)}` });
        return { ok: false, app: flow.app, failedAt: label, steps };
      }
    }
    if (s.rowIs) {
      const rowIn = (e) => {
        const rows = rowsOfAction(snap, e);
        const then = rows ? asRecorded([s.rowIs], rows) : null;
        return then ? rowMatching(then.rows, then.recorded[0], s.row) : -1;
      };
      let at = rowIn(event);
      /* A flow without `actionIs` named the one row action of that event. The
       * screen may have another by now - tiles over a list, both firing OPEN,
       * are a table since the flow was recorded: the one with that row. */
      if (at < 0 && !s.actionIs) {
        const other = (snap.actions || []).find((a) => a.event === event && a.scope === 'row' && a.enabled !== false && rowIn(a.id) >= 0);
        if (other) {
          event = other.id;
          at = rowIn(event);
        }
      }
      if (at < 0) {
        steps.push({ step: label, ok: false, error: `the row this step acted on is not in the table any more: ${canon(s.rowIs).slice(0, 300)}` });
        return { ok: false, app: flow.app, failedAt: label, steps };
      }
      row = at;
    }
    try {
      snap = await client.act(snap.session, { values: s.values, event, args: s.args, row, maxRows: FLOW_MAX_ROWS, signal });
    } catch (e) {
      steps.push({ step: label, ok: false, error: String((e && e.message) || e) });
      return { ok: false, app: flow.app, failedAt: label, steps };
    }
    check(label, s.expect);
  }
  const failed = steps.find((s) => !s.ok);
  return { ok: !failed, app: flow.app, ...(failed ? { failedAt: failed.step } : {}), steps };
}

/* Run the bare steps and keep each screen's essence (and the rows acted on).
 * `known` is what an earlier run acted on: the same row, where it is now. */
async function walk(client, { app, start, steps, query, signal }, known = []) {
  const out = [];
  let snap = await client.start(app, { values: start && start.values, maxRows: FLOW_MAX_ROWS, signal, query });
  // an edit at the start is applied already: the field shows it
  const values = start && start.values ? valuesByPath(snap, start.values) : undefined;
  out.push({ essence: essence(snap), values });
  for (const [i, s] of steps.entries()) {
    const step = { values: valuesByPath(snap, s.values), ...eventByName(snap, s.event, s.row) };
    let rowIs;
    let rows;
    let row = s.row;
    if (s.row !== undefined && s.row !== null) {
      rows = rowsOfAction(snap, s.event);
      const was = known[i + 1] && known[i + 1].rowIs;
      const at = rows && was ? rowMatching(rows, was, s.row) : -1;
      if (at >= 0) row = at;
      if (rows && rows[row]) rowIs = rows[row];
    }
    try {
      snap = await client.act(snap.session, { values: s.values, event: s.event, args: s.args, row, maxRows: FLOW_MAX_ROWS, signal });
    } catch (e) {
      throw new Error(`step ${i + 1}${s.event ? ` (${s.event})` : ''}: ${String((e && e.message) || e)}`);
    }
    out.push({ essence: essence(snap), step, rowIs, rows });
  }
  return out;
}

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Record a flow: run the steps three times (two more runs a little apart),
 * keep what all of them showed. Answers { flow, dropped } - `dropped` names
 * the facts that differed between the runs and are therefore not asserted.
 */
export async function recordFlow(client, { app, name, params, query = '', start = null, steps = [], ignore = [] }, { signal, gapMs = 1100, runs = 3 } = {}) {
  if (steps.length > MAX_STEPS) throw new Error(`at most ${MAX_STEPS} steps per flow`);
  for (const [i, s] of steps.entries()) {
    if (!s || typeof s !== 'object' || Array.isArray(s)) throw new Error(`step ${i + 1} is no object - { values?, event?, row?, args? }, as app_act takes them`);
    /* a misspelled key was dropped without a word: { "action": "SAVE" }
     * recorded a step that presses nothing, and replayed green */
    const unknown = Object.keys(s).filter((k) => !['values', 'event', 'row', 'args'].includes(k));
    if (unknown.length) throw new Error(`step ${i + 1} has ${unknown.map((k) => `'${k}'`).join(', ')} - a step takes values, event, row and args, as app_act does`);
  }
  const first = await walk(client, { app, start, steps, query, signal });
  const dropped = new Set();
  const kept = first.map((x) => x.essence);
  for (let r = 1; r < runs; r++) {
    await pause(gapMs);
    const again = await walk(client, { app, start, steps, query, signal }, first);
    again.forEach((x, i) => {
      /* a cell that differs between the runs cannot find the row again: with
       * it in `rowIs` every replay said the row was gone */
      for (const [k, v] of Object.entries(first[i].rowIs || {})) {
        if (x.rowIs && canon(x.rowIs[k]) === canon(v)) continue;
        first[i].rowIs = Object.fromEntries(Object.entries(first[i].rowIs).filter(([c]) => c !== k));
        dropped.add(`step ${i}: rowIs.${k}`);
      }
      const { essence: stable, dropped: d } = stableEssence(kept[i], x.essence);
      kept[i] = stable;
      for (const p of d) dropped.add(`${i === 0 ? 'start' : `step ${i}`}: ${p}`);
    });
  }
  /* the row by its content; by its index too when the content fits several
   * rows, and by that alone when no cell was stable */
  const rowOf = (s, { rowIs, rows }) => {
    if (s.row === undefined || s.row === null) return {};
    const cells = rowIs && Object.keys(rowIs).length ? rowIs : null;
    const unique = cells && rows.filter((_, i) => rowMatching(rows, cells, i) === i).length === 1;
    return { ...(cells ? { rowIs: cells } : {}), ...(unique ? {} : { row: s.row }) };
  };
  const flow = {
    flowVersion: FLOW_VERSION,
    ...(name ? { name } : {}),
    app: String(app).toUpperCase(),
    ...(params && Object.keys(params).length ? { params } : {}),
    ...(ignore.length ? { ignore } : {}),
    start: { ...(first[0].values ? { values: first[0].values } : {}), expect: kept[0] },
    steps: steps.map((s, i) => ({
      ...(s.values ? { values: first[i + 1].step.values } : {}),
      ...(s.event ? { event: first[i + 1].step.event } : {}),
      ...(first[i + 1].step.actionIs ? { actionIs: first[i + 1].step.actionIs } : {}),
      ...(s.args ? { args: s.args } : {}),
      ...rowOf(s, first[i + 1]),
      expect: kept[i + 1],
    })),
  };
  return { flow, dropped: [...dropped] };
}

/** The flow files of a folder (not recursive), sorted. */
export function flowFiles(dir) {
  try {
    return fs.readdirSync(dir).filter((f) => f.endsWith(FLOW_SUFFIX)).sort().map((f) => path.join(dir, f));
  } catch {
    return [];
  }
}

/**
 * The `flows` folder of the project a path belongs to: the first `flows`
 * folder at or above `from`, up to the repository root (a .git) or the
 * file system root. Null when there is none.
 */
export function flowsDirOf(from) {
  let dir = path.resolve(from);
  try {
    if (fs.statSync(dir).isFile()) dir = path.dirname(dir);
  } catch {
    return null;
  }
  for (;;) {
    const candidate = path.join(dir, 'flows');
    try {
      if (fs.statSync(candidate).isDirectory()) return candidate;
    } catch {
      // not here
    }
    if (fs.existsSync(path.join(dir, '.git'))) return null;
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}
