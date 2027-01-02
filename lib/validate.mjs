/*
 * validate — what validate_view does when the render gate cannot run at all.
 *
 * validate_view runs two gates through the linter: the property gate (pure
 * JavaScript, always there) and the render gate (UI5 in a headless Chromium,
 * which needs @abap2ui5/linter-render and a browser that launches). When the
 * second could not START - the runtime package not installed, a Chromium
 * that would not launch - the linter throws, and the tool used to return
 * that throw as its whole answer: an error, or Playwright's launch log (5 KB
 * of ANSI-coloured argv), and none of the property findings that had already
 * been computed. The one gate that did work was thrown away with the one
 * that did not.
 *
 * Now the check is repeated with render: false and the reason goes into the
 * notes: the agent gets the findings it can act on and one sentence on why
 * the picture half is missing. A render gate that RAN and found errors is
 * not this case - those are findings (renderErrors), and stay exactly as
 * they were. In lib/ so the fallback is testable (server.mjs connects stdio
 * at module scope and may not be imported by a test).
 */

/** The first meaningful line of a render-infrastructure error, without the
 *  terminal colour codes Playwright's launch log carries, capped. */
export function renderFailureReason(err) {
  const text = String((err && err.message) || err || 'unknown error')
    // eslint-disable-next-line no-control-regex
    .replace(/\u001b\[[0-9;]*[A-Za-z]/g, '');
  const line = text.split('\n').map((l) => l.trim()).find(Boolean) || 'unknown error';
  return line.length > 300 ? `${line.slice(0, 297)}...` : line;
}

/**
 * Run `withRender()`; when it throws and rendering was asked for, run
 * `withoutRender()` instead and say why. Resolves to `{ result, renderSkipped }`
 * where `renderSkipped` is the reason, or null when the render gate ran.
 * Rethrows when rendering was not asked for (then the throw is about
 * something else) or when the property-only retry fails too.
 */
export async function withRenderFallback({ render, withRender, withoutRender }) {
  try {
    return { result: await withRender(), renderSkipped: null };
  } catch (e) {
    if (render === false) throw e;
    const reason = renderFailureReason(e);
    const result = await withoutRender();
    return { result, renderSkipped: reason };
  }
}

/** The note validate_view adds when the render gate was skipped. */
export function renderSkippedNote(reason) {
  return `render gate skipped - it could not start (${reason}); these are the property findings only. `
    + 'The render gate needs @abap2ui5/linter-render installed beside the linter and a Chromium Playwright can launch '
    + '(the linter reads CHROMIUM_BIN for one); render: false skips it on purpose.';
}

/**
 * The render gate on a WARM renderer, retried cold when that renderer
 * failed: `warm()` runs the check on the shared browser, `cold()` runs it on
 * a browser of its own, `drop()` retires the warm one for the next call, and
 * `looksDead(result)` spots a browser that died without a throw (the HARNESS
 * lines). A throw out of the warm run - a wedged page the dead browser could
 * not reload - used to go straight to withRenderFallback, so the answer was
 * the property findings alone, with a note that the render gate "could not
 * start" and needs @abap2ui5/linter-render installed: wrong on both counts,
 * when a cold run renders fine. A throw of the cold run is the real answer.
 */
export async function warmThenCold({ warm, cold, drop, looksDead }) {
  let result;
  try {
    result = await warm();
  } catch {
    await drop();
    return cold();
  }
  if (looksDead(result)) {
    await drop();
    return cold();
  }
  return result;
}

/**
 * The one-line `hint` of a validate_view answer, from what is left in it.
 * It used to explain an event without a handler whenever ANY hint was left
 * - beside an unused namespace or a spelled-out get_event_arg( 1 ), neither
 * of which has anything to do with events - and never said that fix_view
 * clears the findings marked `fixable`. `findings` are the listed ones
 * (each with `type`, `severity` and, where fix_view can clear it, `fixable`).
 */
export function validateHint(counts, findings = []) {
  const fixable = findings.some((f) => f && f.fixable === true)
    ? '; fix_view clears the ones marked fixable: true'
    : '';
  if (counts.error === 0 && counts.warning > 0) {
    return `what is left is about the UI5 version you target: fix it, raise min_ui5 if the system is newer, or accept it via allow${fixable}`;
  }
  if (counts.error === 0 && counts.hint > 0) {
    const events = findings.some((f) => f && f.type === 'event-without-handler')
      ? ' - an event without a handler is intended when the roundtrip alone is the point'
      : '';
    return `hints are advisory, ok stays true${events}${fixable}`;
  }
  return undefined;
}

/**
 * The findings in the order an answer lists them: the most severe first
 * (`rankOf`: higher is more severe), and within a severity in source order -
 * line, then column, a finding the gate could not place last - which is the
 * order of the linter's own reports (report.mjs problemsOf). They came in
 * the order the gates produced them (a warning on line 140, a hint on line
 * 108, a warning on line 26), and a cut answer kept the most severe: a short
 * list and the head of a long one were sorted by different rules. Now a cut
 * answer is the head of the whole list. The input is never changed.
 */
export function bySeverity(findings, rankOf) {
  const list = Array.isArray(findings) ? findings : [];
  const pos = (v, none) => (typeof v === 'number' && Number.isFinite(v) ? v : none);
  return list
    .map((f, i) => ({ f, i, rank: rankOf(f) }))
    .sort((a, b) => (b.rank - a.rank)
      || (pos(a.f && a.f.line, Infinity) - pos(b.f && b.f.line, Infinity) || 0)
      || (pos(a.f && a.f.column, 0) - pos(b.f && b.f.column, 0))
      || (a.i - b.i))
    .map((x) => x.f);
}

/**
 * Why `xml` is no UI5 view at all, or null. Two inputs passed the property
 * gate as `ok: true` with no finding, because the gate looks at the controls
 * of a document and found none it knows: text that is not XML (a view still
 * in its markdown fence), and a root without a namespace, under which UI5
 * loads no control either. The render gate refuses both - but it is optional
 * and often not installed, and its words for the first are "XML parse Error
 * code: -1 reason: unknown error". Anything less certain than these two is
 * left to the gates.
 */
export function xmlProblem(xml) {
  const body = String(xml).replace(/^\uFEFF/, '').replace(/^(?:\s+|<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>]*>)+/i, '');
  const root = /^<(?:([\w.-]+):)?([\w.-]+)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?>)?/.exec(body);
  if (!root) {
    return body.startsWith('<')
      ? null
      : `xml is not an XML document: it starts with ${JSON.stringify(body.slice(0, 30))}, not with an element - `
        + 'pass the view alone, without a markdown fence or text around it';
  }
  const [, prefix, name, attributes, closed] = root;
  if (!closed) return null; // a tag the gates report as malformed
  const declares = new RegExp(`\\sxmlns${prefix ? `:${prefix.replace(/[.]/g, '\\.')}` : ''}\\s*=`).test(attributes);
  if (declares) return null;
  return `the root element <${prefix ? `${prefix}:` : ''}${name}> has no namespace (xmlns${prefix ? `:${prefix}` : ''} is not declared on it), so UI5 finds no control `
    + 'in the document and nothing in it could be checked - a view starts with '
    + '<mvc:View xmlns:mvc="sap.ui.core.mvc" xmlns="sap.m">, a fragment with <core:FragmentDefinition xmlns:core="sap.ui.core" xmlns="sap.m">';
}

/** The note of a validate_view answer that looked at no view: the source of
 *  a class whose view is an XML string, or is built in another class, came
 *  back `ok: true` and nothing said that no view was in it. Null when one
 *  was reconstructed, or when the answer says why not already. */
export function noViewNote({ docs = [], skippedRender, renderErrors = [] } = {}) {
  if (docs.length || skippedRender || renderErrors.length) return null;
  return 'no view was checked: the source holds no z2ui5_cl_ui5_view_builder chain to reconstruct one from. '
    + 'A view written as an XML string, or built in another class, is not read here - pass it as xml, or that class as abap_source';
}
