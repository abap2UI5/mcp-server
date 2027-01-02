// fix_view's core (lib/fixview.mjs) against the REAL linter sibling: the
// property gate runs, the mechanical fixes land, nothing is written anywhere.
// Skips itself when the linter checkout is absent or predates ./fix, the way
// the smoke test skips without the corpus - `npm test` stays green in a bare
// checkout and exercises the full path in a sibling workspace.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveViewCheck, importViewCheck } from '../lib/repos.mjs';
import { fixSource } from '../lib/fixview.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ANSWER_BUDGET } from '../lib/budget.mjs';

const HAVE_LINTER = Boolean(resolveViewCheck());
const HAVE_FIX = await (async () => {
  if (!HAVE_LINTER) return false;
  try {
    const fix = await importViewCheck('./fix');
    return typeof fix.applyFixes === 'function';
  } catch {
    return false;
  }
})();

const skip = !HAVE_LINTER
  ? 'linter sibling not found'
  : (!HAVE_FIX && 'linter sibling predates ./fix');

// two mechanical defects the linter documents as fixable: an obsolete binder
// call (renamed) and an obsolete model-update call (deleted, line and all)
const FIXABLE_APP = `CLASS zcl_fix_me DEFINITION PUBLIC FINAL CREATE PUBLIC.
  PUBLIC SECTION.
    INTERFACES z2ui5_if_app.
    DATA quantity TYPE string.
ENDCLASS.

CLASS zcl_fix_me IMPLEMENTATION.
  METHOD z2ui5_if_app~main.
    DATA(view) = z2ui5_cl_ui5_view_builder=>factory( ).
    view->ele( n = \`View\` ns = \`mvc\`
        )->a( n = \`xmlns\`     v = \`sap.m\`
        )->a( n = \`xmlns:mvc\` v = \`sap.ui.core.mvc\`
        )->tag( \`Text\`
            )->a( n = \`text\` v = client->_bind_edit( quantity ) ).
    client->view_display( view->stringify( ) ).
    client->popup_model_update( ).
  ENDMETHOD.
ENDCLASS.
`;

const OPT = { minUi5: '1.71', allow: [], properties: true };

test('fixSource applies the linter fixes and returns the corrected source', { skip }, async () => {
  const lib = await importViewCheck('.');
  const fix = await importViewCheck('./fix');
  const res = await fixSource({
    checkFiles: lib.checkFiles,
    applyFixes: fix.applyFixes,
    abapSource: FIXABLE_APP,
    opt: OPT,
  });
  assert.ok(res.applied >= 2, `expected at least the two seeded fixes, applied ${res.applied}`);
  assert.match(res.source, /client->_bind\( quantity \)/, 'the obsolete binder is renamed');
  assert.ok(!res.source.includes('_bind_edit'), 'the obsolete name is gone');
  assert.ok(!res.source.includes('popup_model_update'), 'the dead call is deleted');
  const fixedTypes = res.fixed.map((f) => f.type);
  assert.ok(fixedTypes.includes('obsolete-binder'), `fixed must name the rule: ${fixedTypes}`);
  assert.ok(fixedTypes.includes('obsolete-model-update'), `fixed must name the rule: ${fixedTypes}`);
  for (const f of res.fixed) {
    assert.ok(f.message, 'a fixed finding keeps its message');
  }
  assert.deepEqual(res.remaining, [], 'this fixture fixes clean');
});

test('fixSource leaves an unfixable finding standing and says so', { skip }, async () => {
  const lib = await importViewCheck('.');
  const fix = await importViewCheck('./fix');
  // binding a local variable is a decision (move it to an attribute), not a
  // mechanical fix - it must survive under `remaining` with the source intact
  const src = `CLASS zcl_fix_me2 DEFINITION PUBLIC FINAL CREATE PUBLIC.
  PUBLIC SECTION.
    INTERFACES z2ui5_if_app.
ENDCLASS.

CLASS zcl_fix_me2 IMPLEMENTATION.
  METHOD z2ui5_if_app~main.
    DATA lv_title TYPE string.
    DATA(view) = z2ui5_cl_ui5_view_builder=>factory( ).
    view->tag( \`Text\`
        )->a( n = \`text\` v = client->_bind( lv_title ) ).
    client->view_display( view->stringify( ) ).
  ENDMETHOD.
ENDCLASS.
`;
  const res = await fixSource({
    checkFiles: lib.checkFiles,
    applyFixes: fix.applyFixes,
    abapSource: src,
    opt: OPT,
  });
  assert.equal(res.applied, 0);
  assert.deepEqual(res.fixed, []);
  assert.ok(res.remaining.some((f) => f.type === 'binding-to-local'),
    `the unfixable finding stands: ${JSON.stringify(res.remaining.map((f) => f.type))}`);
  assert.equal(res.source, src, 'a source with nothing to fix comes back byte-identical');
});

/* A view of a few hundred defects: validate_view answered 538,000
 * characters and fix_view 584,000 - past what a client accepts, so the agent
 * saw none of them. The most severe findings that fit are listed, the
 * counts stay whole, and the cut is said. */
test('validate_view and fix_view fit a view of hundreds of findings into one answer', { skip }, async () => {
  const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const n = 600;
  const xml = '<mvc:View xmlns:mvc="sap.ui.core.mvc" xmlns="sap.m"><Page>'
    + Array.from({ length: n }, (_, i) => `<Button text="b${i}" notaprop${i}="x" icon="sap-icon://nonexistent${i}"/>`).join('')
    + '</Page></mvc:View>';
  const env = { ...process.env, A2UI5_MCP_REMOTE: '0' };
  const transport = new StdioClientTransport({ command: process.execPath, args: [path.join(ROOT, 'server.mjs')], env, stderr: 'ignore' });
  const client = new Client({ name: 'findings', version: '0' }, { capabilities: {} });
  await client.connect(transport);
  try {
    const v = await client.callTool({ name: 'validate_view', arguments: { xml, render: false } });
    const vt = v.content[0].text;
    assert.ok(vt.length < ANSWER_BUDGET, `validate_view answered ${vt.length} characters`);
    const vr = JSON.parse(vt);
    const total = vr.counts.error + vr.counts.warning + vr.counts.hint;
    assert.ok(total >= n, 'the counts carry every finding');
    assert.ok(vr.findings.length > 0 && vr.findings.length < total);
    assert.match(vr.findingsCut, new RegExp(`^${total - vr.findings.length} more finding\\(s\\) did not fit one answer`));
    assert.equal(vr.ok, false);
    const f = await client.callTool({ name: 'fix_view', arguments: { xml } });
    const ft = f.content[0].text;
    assert.ok(ft.length < ANSWER_BUDGET, `fix_view answered ${ft.length} characters`);
    const fr = JSON.parse(ft);
    assert.equal(typeof fr.source, 'string', 'the corrected source goes whole');
    assert.match(fr.remainingCut, /more remaining finding\(s\) did not fit one answer - validate_view the corrected source/);
  } finally {
    await client.close();
  }
});

/* The findings came back in the order the gates produced them - neither the
 * linter's report order (source order, report.mjs problemsOf) nor severity:
 * this app answered a warning on line 140, a hint on line 108, then a warning
 * on line 26. And a cut answer kept the most severe, so the head of a long
 * list and the whole of a short one were sorted by different rules. Both
 * tools list the most severe first, in source order within a severity - the
 * cut answer is the head of that list. */
test('validate_view and fix_view list the findings most severe first, in source order within a severity', { skip }, async () => {
  const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const fs = await import('node:fs');
  /* The working app with one call put back that abap2UI5 1.152.0 removed:
   * an error beside the app's own warning and hint, so the order is
   * checked across three severities and not only two. */
  const abap = fs.readFileSync(path.join(ROOT, 'test/fixtures/agent-app/zcl_agent_mcp.clas.abap'), 'utf8')
    .replace('client->follow_up_action( client->cs_event-popup_close )', 'client->_event_client( client->cs_event-popup_close )');
  assert.match(abap, /_event_client\(/, 'the fixture still has the popup close this test rewrites');
  const { severityOf, severityRank } = await importViewCheck('./findings');
  const sorted = (list) => list.every((f, i) => i === 0 || (() => {
    const a = list[i - 1];
    const ra = severityRank(severityOf(a));
    const rb = severityRank(severityOf(f));
    return ra > rb || (ra === rb && ((a.line ?? Infinity) < (f.line ?? Infinity) || ((a.line ?? Infinity) === (f.line ?? Infinity) && (a.column ?? 0) <= (f.column ?? 0))));
  })());
  const transport = new StdioClientTransport({ command: process.execPath, args: [path.join(ROOT, 'server.mjs')], env: { ...process.env, A2UI5_MCP_REMOTE: '0' }, stderr: 'ignore' });
  const client = new Client({ name: 'order', version: '0' }, { capabilities: {} });
  await client.connect(transport);
  try {
    const v = JSON.parse((await client.callTool({ name: 'validate_view', arguments: { abap_source: abap, render: false } })).content[0].text);
    const severities = new Set(v.findings.map((f) => severityOf(f)));
    assert.ok(v.findings.length >= 3 && severities.size >= 2, `the fixture has findings of more than one severity: ${JSON.stringify(v.findings.map((f) => [f.severity, f.line]))}`);
    assert.ok(sorted(v.findings), `validate_view: ${JSON.stringify(v.findings.map((f) => [f.severity, f.line]))}`);
    // fix_view's remaining: the same order
    const f = JSON.parse((await client.callTool({ name: 'fix_view', arguments: { abap_source: abap } })).content[0].text);
    assert.ok(sorted(f.remaining), `fix_view remaining: ${JSON.stringify(f.remaining.map((x) => [x.severity, x.line]))}`);
  } finally {
    await client.close();
  }
});

/* The findings got ANSWER_BUDGET - 10,000 whatever else the answer
 * carried, and explain: true adds a paragraph per rule that fired (about
 * 1,000 characters each): a view of a few hundred defects across fourteen
 * rules answered 61,900 characters. The rules are measured first and the
 * findings get what is left. */
test('validate_view with explain: true still fits one answer', { skip }, async () => {
  const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const one = (i) => `<Button text="b${i}" notaprop="x" icon="sap-icon://nonexistent${i}" type="Bogus"/><Bogus${i % 3}/>`
    + `<Link text="l" href="http://example.com/x${i}" /><Image src="img/x${i}.png"/><Text text="t" id="dup"/>`
    + '<Panel><contentx><Text text="a"/></contentx></Panel><smartfield:SmartField value="x"/>'
    + '<Input value="{/a}" valueLiveUpdate="maybe" maxLength="-3"/><html:div>raw</html:div><Label text="x" design="Shiny"/>'
    + '<Table><columns><Column/></columns><items><ColumnListItem><cells><Text text="a"/><Text text="b"/></cells></ColumnListItem></items></Table>'
    + `<MessagePage/><Text text="{path:'/a', type:'Foo'}"/><foo:Bar/><Text text="x" text="y"/>`;
  const xml = '<mvc:View xmlns:mvc="sap.ui.core.mvc" xmlns="sap.m" xmlns:unused="sap.ui.unused" xmlns:smartfield="sap.ui.comp.smartfield" xmlns:html="http://www.w3.org/1999/xhtml"><Page>'
    + Array.from({ length: 300 }, (_, i) => one(i)).join('') + '</Page></mvc:View>';
  const transport = new StdioClientTransport({ command: process.execPath, args: [path.join(ROOT, 'server.mjs')], env: { ...process.env, A2UI5_MCP_REMOTE: '0' }, stderr: 'ignore' });
  const client = new Client({ name: 'explain', version: '0' }, { capabilities: {} });
  await client.connect(transport);
  try {
    const t = (await client.callTool({ name: 'validate_view', arguments: { xml, render: false, explain: true } })).content[0].text;
    const r = JSON.parse(t);
    assert.ok(Object.keys(r.rules).length >= 10, `rules: ${Object.keys(r.rules).length}`);
    assert.ok(r.rules[Object.keys(r.rules)[0]].detail, 'the paragraphs are there');
    assert.ok(r.findingsCut && r.findings.length > 0);
    assert.ok(t.length < ANSWER_BUDGET, `validate_view answered ${t.length} characters`);
  } finally {
    await client.close();
  }
});

/* With the render gate off - or not installed, the usual state of an npx
 * install - a document the property gate knows no control in was `ok: true`. */
test('an xml argument that is no view is refused, not answered ok; a source without a view says so', { skip }, async () => {
  const { handle } = await import('../lib/handlers.mjs');
  const view = '<mvc:View xmlns:mvc="sap.ui.core.mvc" xmlns="sap.m"><Page title="p"/></mvc:View>';
  for (const tool of ['validate_view', 'fix_view', 'screenshot_view']) {
    const fenced = await handle(tool, { xml: `\`\`\`xml\n${view}\n\`\`\``, render: false }, {});
    assert.equal(fenced.isError, true, tool);
    assert.match(fenced.content[0].text, /not an XML document.*markdown fence/, tool);
    const bare = await handle(tool, { xml: '<View><Page titel="p"/></View>', render: false }, {});
    assert.equal(bare.isError, true, tool);
    assert.match(bare.content[0].text, /<View> has no namespace/, tool);
  }
  const ask = async (args) => JSON.parse((await handle('validate_view', { render: false, ...args }, {})).content[0].text);
  const ok = await ask({ xml: view });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.notes, []);
  const asString = await ask({
    abap_source: FIXABLE_APP.replace(/ {4}DATA\(view\)[\s\S]*popup_model_update\( \)\.\n/, '    client->view_display( `<mvc:View><Nope/></mvc:View>` ).\n'),
  });
  assert.equal(asString.reconstructedDocs, 0);
  assert.match(asString.notes.join('\n'), /no view was checked/);
  const nothing = JSON.parse((await handle('fix_view', { xml: view }, {})).content[0].text);
  assert.match(nothing.note, /^nothing to fix/);
});

test('xmlProblem leaves everything but a missing root or namespace to the gates', async () => {
  const { xmlProblem } = await import('../lib/validate.mjs');
  for (const xml of [
    '\uFEFF<?xml version="1.0" encoding="utf-8"?>\n<!-- a <b> -->\n<mvc:View\n  xmlns:mvc="sap.ui.core.mvc"\n  xmlns=\'sap.m\'>\n</mvc:View>',
    '<core:FragmentDefinition xmlns="sap.m" xmlns:core = "sap.ui.core"/>',
    '<View controllerName="a>b" xmlns="sap.ui.core.mvc"/>',
    '<View xmlns=sap.m>', // malformed: the gate names it
    '<',
  ]) assert.equal(xmlProblem(xml), null, xml);
  for (const xml of ['', 'a view', '<mvc:View xmlns="sap.m"/>', '<Page title="p">']) assert.equal(typeof xmlProblem(xml), 'string', xml);
});
