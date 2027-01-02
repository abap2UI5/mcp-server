/*
 * adaptive-card - the app tools' screen as an Adaptive Card 1.5, for chat
 * hosts that render cards rather than HTML (Microsoft Copilot, Teams, an
 * Outlook actionable message, a Bot Framework bot).
 *
 * Off by default: `format: "adaptive-card"` on app_start / app_describe /
 * app_act - or A2UI5_MCP_APP_FORMAT=adaptive-card for every call - adds the
 * card to the result as an EMBEDDED RESOURCE of the media type
 * application/vnd.microsoft.card.adaptive, after the unchanged text snapshot.
 *
 * The card is rendered by abap2UI5/protocol's Adaptive Cards renderer,
 * vendored under lib/vendor/adaptive-cards (scripts/vendor-adaptive-cards.mjs,
 * source.json, test/vendor.test.mjs), from the session's folded screen state
 * (`client.screen(session)` - the same views and models the snapshot is
 * derived from). Two things are added to what the renderer writes, both in
 * the `data` of each Action.Submit, so that a submitted payload names
 * everything app_act needs: `session` (the draft id the card was rendered
 * for) and, on a row's action, `row` (the 0-based index of the row in its
 * table - the renderer resolves a row's arguments into the card but does not
 * say which row it was).
 *
 * The way back is `cardSubmitToAct(snapshot, payload)`: a submitted payload
 * (the action's data merged with the card's input values, keyed by input id
 * = binding path) -> the arguments of ONE app_act call, which validates it
 * like any other act. The mapping (docs/agent-snapshot.md "Adaptive Cards"):
 *
 *   data.session                 -> session
 *   data.event                   -> event (the event name; the first enabled
 *                                   action of that name, the row action when
 *                                   `row` is given - app_act's own rule),
 *                                   or the action's id where `data.args` says
 *                                   another one of that name was pressed
 *   data.row                     -> row
 *   "/PATH": value               -> values["/PATH"], only when it differs from
 *   "/TAB/<row>/<COL>": value       the snapshot (a card submits every input);
 *                                   a multi-select's "a,b" becomes ["a","b"]
 *   data.box: "YES"              -> event: the message box's close action,
 *                                   args: its "$action" position = "YES"
 *                                   (a box without onClose: null - nothing to send)
 *   data.client: [CONTROL_GLOBAL, VIEW_SLOTS, destroy, POPUP|POPOVER]
 *                                -> event "@CLOSE_POPUP" / "@CLOSE_POPOVER"
 *   data.args, data.refs         -> not sent: app_act fills the arguments itself
 *                                   from the model at act time (after the
 *                                   edits), and refuses the ones only a
 *                                   browser computes, naming args[i]
 *
 * Every other frontend-only wire (`data.client`) is refused - app_act cannot
 * perform it, and neither can the agent client.
 */
import { renderCard } from './vendor/adaptive-cards/render.mjs';
import { inputsOf } from './vendor/adaptive-cards/submit.mjs';
import { getAt } from './snapshot.mjs';

export const CARD_MIME = 'application/vnd.microsoft.card.adaptive';
export const APP_FORMATS = ['snapshot', 'adaptive-card'];

/** The answer format of the app tools: the argument, else A2UI5_MCP_APP_FORMAT, else the snapshot alone. */
export function defaultAppFormat(env = process.env) {
  const v = String(env.A2UI5_MCP_APP_FORMAT || '').trim().toLowerCase();
  return APP_FORMATS.includes(v) ? v : 'snapshot';
}

/** The messages of the last response as the renderer takes them: toasts and message boxes of T_CUSTOM. */
export function messagesOf(state) {
  const out = [];
  for (const raw of (state && state.custom) || []) {
    const a = raw[0] === 'CONTROL_GLOBAL' ? raw.slice(1) : raw;
    if (a[0] === 'MESSAGE_TOAST') out.push({ kind: 'toast', text: String(a[2] ?? '') });
    else if (a[0] === 'MESSAGE_BOX') out.push({ kind: 'box', type: a[1], text: String(a[2] ?? ''), ...(a[3] && typeof a[3] === 'object' ? a[3] : {}) });
  }
  return out;
}

/* Adds `session` to every Action.Submit and `row` to those inside a row: a
 * TableRow of a Table (header row excluded), or a list's row Container
 * (`separator: true`, the renderer's row container; a run of them counts
 * from 0 and restarts after anything else). */
function annotate(items, session, row) {
  let listRow = -1;
  for (const e of items || []) {
    if (!e || typeof e !== 'object') continue;
    let r = row;
    if (row === undefined && e.type === 'Container' && e.separator === true) {
      listRow += 1;
      r = listRow;
    } else if (row === undefined) {
      listRow = -1;
    }
    if (e.type === 'Action.Submit' && e.data && typeof e.data === 'object') {
      e.data.session = session;
      if (r !== undefined && e.data.event !== undefined) e.data.row = r;
    }
    if (e.type === 'Table' && Array.isArray(e.rows)) {
      e.rows.forEach((tr, i) => {
        const idx = e.firstRowAsHeader ? i - 1 : i;
        for (const c of tr.cells || []) {
          annotate(c.selectAction ? [c.selectAction] : [], session, idx < 0 ? row : idx);
          annotate(c.items, session, idx < 0 ? row : idx);
        }
      });
    }
    annotate(e.items, session, r);
    annotate(e.actions, session, r);
    for (const c of e.columns || []) annotate(c.items, session, r);
    if (e.selectAction) annotate([e.selectAction], session, r);
    if (e.inlineAction) annotate([e.inlineAction], session, r);
  }
}

/* The state with every table the snapshot cut cut to the rows it shows: the
 * renderer writes every row of a list binding, so a table of 5,000 rows was
 * a card of 5,000 inputs - beyond any client's result cap, with the snapshot
 * in the same result - while the snapshot showed 20. Cut in a copy. */
function withShownRows(state, snapshot) {
  const cut = ((snapshot && snapshot.tables) || []).filter((t) => t.truncated && typeof t.path === 'string');
  if (!cut.length || !state || !state.models) return state;
  const copy = JSON.parse(JSON.stringify(state));
  for (const m of Object.values(copy.models)) {
    if (!m || !m.data) continue;
    for (const t of cut) {
      const rows = getAt(m.data, t.path);
      if (Array.isArray(rows) && rows.length > t.rows.length) rows.length = t.rows.length;
    }
  }
  return copy;
}

/** The card for a session's folded state: { card, unsupported } - with the
 *  snapshot of the same screen, its tables show the snapshot's rows only. */
export function appCard(state, session, snapshot = null) {
  const { card, unsupported } = renderCard(withShownRows(state, snapshot), { messages: messagesOf(state) });
  annotate(card.body, session || (state && state.id) || '', undefined);
  return { card, unsupported };
}

/** The card as the embedded-resource content block of a tool result. */
export function cardContent(card, session) {
  return {
    type: 'resource',
    resource: {
      uri: `abap2ui5://app-card/${encodeURIComponent(session || 'none')}`,
      mimeType: CARD_MIME,
      text: JSON.stringify(card),
    },
  };
}

const cellRe = /^(.*?)\/(\d+)\/([A-Za-z_][\w-]*(?:\/[A-Za-z_][\w-]*)*)$/;

function shownValue(snapshot, p) {
  const f = snapshot.fields.find((x) => x.path === p);
  if (f) return { found: true, value: f.value, field: f };
  const m = cellRe.exec(p);
  if (m) {
    // two tables may show the same model table (tiles above a list): the one that shows the cell
    const named = snapshot.tables.filter((x) => x.path === m[1]);
    const t = named.find((x) => x.columns.some((c) => c.name === m[3]) || x.editableCells.includes(m[3])) || named[0];
    const row = t && t.rows[Number(m[2])];
    if (row) return { found: true, value: row[m[3]] };
    if (t) return { found: false, hidden: true };
  }
  return { found: false };
}

const norm = (v) => (Array.isArray(v) ? v.map(String).join(',') : v === null || v === undefined ? '' : typeof v === 'boolean' ? String(v) : String(v));

/* What a snapshot action's argument was when the card was rendered:
 * { value }, or null for one only the app client or a browser works out. */
function renderedArg(snapshot, action, arg, row) {
  if (typeof arg !== 'string') return { value: arg };
  if (arg.startsWith('$row:')) {
    const t = snapshot.tables.find((x) => x.id === action.table);
    const cells = t && t.rows[row];
    const col = arg.slice('$row:'.length);
    return cells && col in cells ? { value: cells[col] } : null;
  }
  if (arg.startsWith('$model:')) {
    const shown = shownValue(snapshot, arg.slice('$model:'.length));
    return shown.found ? { value: shown.value } : null;
  }
  return /^\$(source:|parameters:|expr:|event$|action$)/.test(arg) ? null : { value: arg };
}

/* `event` for app_act. The payload has the event NAME, and of several
 * actions with it app_act takes the first: of two SORT buttons, "Down"
 * sorted up. The payload's `args` - resolved when the card was rendered -
 * tell which was pressed; the name stays wherever they do not contradict it
 * or fit no action better (a payload without them, an older card). */
function pressedEvent(snapshot, payload) {
  const event = String(payload.event);
  const row = Number.isInteger(payload.row) ? payload.row : undefined;
  const named = snapshot.actions.filter((a) => a.event === event);
  const enabled = named.filter((a) => a.enabled);
  const pool = enabled.length ? enabled : named;
  const inScope = pool.filter((a) => (a.scope === 'row') === (row !== undefined));
  if (inScope.length < 2) return event;
  const sent = Array.isArray(payload.args) ? payload.args : [];
  const text = (v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : norm(v));
  let best = null;
  for (const a of inScope) {
    const args = a.args || [];
    if (args.length !== sent.length) continue;
    const known = args.map((x) => renderedArg(snapshot, a, x, row));
    if (known.some((k, i) => k && text(k.value) !== text(sent[i]))) continue;
    const fits = known.filter(Boolean).length;
    if (!best || fits > best.fits) best = { a, fits };
  }
  return !best || best.a === inScope[0] ? event : best.a.id;
}

/**
 * A submitted card payload -> the arguments of one app_act call, or null when
 * nothing needs to go to the app (a message box without a close event).
 * Throws for a payload app_act cannot carry (a frontend action other than
 * the popup/popover close, no event at all).
 */
export function cardSubmitToAct(snapshot, payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('a card submit payload is an object');
  if (!snapshot || snapshot.snapshotVersion !== 1) throw new Error('the snapshot the card was rendered with is needed to map its inputs');
  const act = { session: String(payload.session || snapshot.session) };
  const values = {};
  for (const [p, raw] of inputsOf(payload)) {
    const shown = shownValue(snapshot, p);
    // a cell of a row the snapshot does not show is no edit: an untouched
    // card would write every such row back as it was rendered
    if (shown.hidden) continue;
    let v = raw;
    if (shown.field && shown.field.kind === 'multichoice') v = String(raw ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    else if (raw === 'true' || raw === 'false') {
      if ((shown.field && shown.field.kind === 'boolean') || typeof shown.value === 'boolean') v = raw === 'true';
    }
    if (shown.found && norm(v) === norm(shown.value)) continue;
    values[p] = v;
  }
  if (Object.keys(values).length) act.values = values;

  if (Array.isArray(payload.client)) {
    const [a, b, c, slot] = payload.client;
    if (a === 'CONTROL_GLOBAL' && b === 'VIEW_SLOTS' && c === 'destroy' && (slot === 'POPUP' || slot === 'POPOVER')) {
      act.event = `@CLOSE_${slot}`;
      return act;
    }
    throw new Error(`the frontend action ${payload.client.map(String).join(' ')} runs in a browser only - app_act cannot perform it`);
  }
  if (payload.box !== undefined) {
    const close = snapshot.actions.find((x) => x.control === 'sap.m.MessageBox' && Array.isArray(x.args) && x.args.includes('$action'));
    if (!close) return null;
    act.event = close.id;
    act.args = close.args.map((x) => (x === '$action' ? String(payload.box) : null));
    return act;
  }
  if (payload.event === undefined || payload.event === null || payload.event === '') throw new Error('the payload names no event - not an action of this card');
  act.event = pressedEvent(snapshot, payload);
  if (Number.isInteger(payload.row)) act.row = payload.row;
  return act;
}
