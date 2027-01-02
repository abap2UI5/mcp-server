// report_issue drafts, never posts: the link, the markdown and the search are
// pure or injected - no network in this test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { issueUrl, issueMarkdown, searchTerms, similarIssues, MAX_URL, ISSUE_REPOS } from '../lib/report-issue.mjs';

const FIELDS = {
  title: 'popup_display: a second popup closes the first',
  whatHappened: 'Opening a popup from a popup closes the first one. Expected: both stacked.',
  reproduction: 'CLASS zcl_repro DEFINITION PUBLIC.\n  PUBLIC SECTION.\n    INTERFACES z2ui5_if_app.\nENDCLASS.',
  version: '1.151.0',
  environment: 'local npm backend',
};

test('an issue form gets its fields by id; a repository without one gets title and body', () => {
  const { url, cut } = issueUrl('abap2UI5', FIELDS);
  assert.equal(cut, null);
  const u = new URL(url);
  assert.equal(u.origin + u.pathname, 'https://github.com/abap2UI5/abap2UI5/issues/new');
  assert.equal(u.searchParams.get('template'), 'bug_report.yml');
  assert.equal(u.searchParams.get('description'), FIELDS.whatHappened);
  assert.equal(u.searchParams.get('reproduction'), FIELDS.reproduction);
  assert.equal(u.searchParams.get('version'), '1.151.0');
  assert.match(u.searchParams.get('context'), /AI assistant/);
  const plain = new URL(issueUrl('samples', FIELDS).url);
  assert.equal(plain.searchParams.get('template'), null);
  assert.match(plain.searchParams.get('body'), /### How to reproduce\n\n```abap\nCLASS zcl_repro/);
});

test('a reproduction too long for a link is left out of it, and the answer says so', () => {
  const long = { ...FIELDS, reproduction: 'x'.repeat(MAX_URL) };
  const { url, cut } = issueUrl('abap2UI5', long);
  assert.equal(cut, 'the reproduction');
  assert.ok(url.length <= MAX_URL, `link of ${url.length}`);
  assert.match(new URL(url).searchParams.get('context'), /did not hold the reproduction/);
});

/* only the reproduction was ever left out: a console log in what_happened
 * made a link of 20,000 characters, and `cut` blamed a reproduction that was
 * not there */
test('a long report is shortened until the link holds it, whichever text is the long one', () => {
  const log = 'GET /sap/bc/z2ui5 500 \u00e4\ud83d\ude00 {"a":1}\n'.repeat(600);
  for (const repo of ['abap2UI5', 'samples']) {
    for (const long of [{ whatHappened: log }, { whatHappened: log, reproduction: '' }, { environment: log }, { whatHappened: log, environment: log, version: log }]) {
      const { url, cut } = issueUrl(repo, { ...FIELDS, ...long });
      assert.ok(url.length <= MAX_URL, `${repo}: link of ${url.length}`);
      assert.ok(url.length > MAX_URL * 0.8, `${repo}: link of ${url.length} - as much as fits`);
      assert.equal(cut, long.reproduction === '' ? 'the full text' : 'the reproduction and the full text');
      const q = new URL(url).searchParams;
      assert.ok(!url.includes('%EF%BF%BD'), 'no character cut in half');
      assert.match(q.get('context') || q.get('body'), /did not hold .*the full text/);
    }
  }
});

test('the markdown names every section given, and who found it', () => {
  const md = issueMarkdown(FIELDS);
  for (const h of ['What happened?', 'How to reproduce', 'Version', 'Environment', 'Found by']) assert.match(md, new RegExp(`### ${h}`));
  assert.doesNotMatch(issueMarkdown({ whatHappened: 'x' }), /How to reproduce/);
});

test('the search: the title\'s longer words in the repository\'s open issues; offline or failing, a sentence', async () => {
  assert.deepEqual(searchTerms('popup_display: a second popup closes'), ['popup_display', 'second', 'popup', 'closes']);
  let asked = null;
  const fetchImpl = async (url) => {
    asked = decodeURIComponent(url);
    return { ok: true, json: async () => ({ items: [{ number: 7, title: 'popups close', html_url: 'https://github.com/abap2UI5/abap2UI5/issues/7' }] }) };
  };
  const hit = await similarIssues('abap2UI5', FIELDS.title, { fetchImpl, env: {} });
  assert.deepEqual(hit.issues, [{ number: 7, title: 'popups close', url: 'https://github.com/abap2UI5/abap2UI5/issues/7' }]);
  assert.match(asked, /repo:abap2UI5\/abap2UI5 is:issue is:open popup_display/);
  assert.match((await similarIssues('abap2UI5', 'x y', { fetchImpl, env: { A2UI5_MCP_OFFLINE: '1' } })).error, /offline/);
  assert.match((await similarIssues('abap2UI5', FIELDS.title, { fetchImpl: async () => ({ ok: false, status: 403 }), env: {} })).error, /403/);
  assert.match((await similarIssues('abap2UI5', FIELDS.title, { fetchImpl: async () => { throw new Error('ENOTFOUND'); }, env: {} })).error, /ENOTFOUND/);
});

test('every repository it drafts for is one of the organisation\'s', () => {
  for (const r of Object.values(ISSUE_REPOS)) assert.equal(r.owner, 'abap2UI5');
});
