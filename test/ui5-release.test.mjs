// run_app { ui5 } (lib/ui5-release.mjs), the missing-module verdict of
// ui5LoadReport and the a11y report (lib/a11y.mjs) - the pure halves.
// Sibling-free: the browser halves run in interact-browser / the network tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseUi5Choice, newestPatch, resolveRelease, releaseUrl, resetOverview, OLDEST_MINOR } from '../lib/ui5-release.mjs';
import { ui5LoadReport } from '../lib/browser.mjs';
import { a11yReport, FIX } from '../lib/a11y.mjs';

test('parseUi5Choice: nothing, oldest, newest, both or a release - anything else is a sentence', () => {
  assert.equal(parseUi5Choice(undefined), null);
  assert.equal(parseUi5Choice(''), null);
  assert.equal(parseUi5Choice('Oldest'), 'oldest');
  assert.equal(parseUi5Choice('both'), 'both');
  assert.equal(parseUi5Choice('1.120.30'), '1.120.30');
  assert.throws(() => parseUi5Choice('1.71'), /"oldest" .*1\.71.*"newest", "both".*not "1\.71"/);
  assert.throws(() => parseUi5Choice('latest; rm'), /not "latest; rm"/);
});

test('newestPatch / resolveRelease: the newest 1.71 patch the CDN lists AND serves, looked up once', async () => {
  const overview = { patches: [{ version: '1.154.1' }, { version: '1.71.82' }, { version: '1.71.83' }, { version: '1.71.9' }, { version: 'x' }] };
  assert.equal(newestPatch(overview), '1.71.83');
  assert.equal(newestPatch({ patches: [] }), null);
  assert.equal(OLDEST_MINOR, '1.71');
  resetOverview();
  let calls = 0;
  const fetchJson = async () => { calls += 1; return overview; };
  const asked = [];
  // listed before the CDN serves it: 1.71.83 answers 404
  const served = async (v) => { asked.push(v); return v !== '1.71.83'; };
  assert.deepEqual(await resolveRelease('oldest', { fetchJson, served }), { release: '1.71.82' });
  assert.deepEqual(asked, ['1.71.83', '1.71.82']);
  assert.deepEqual(await resolveRelease('oldest', { fetchJson, served }), { release: '1.71.82' });
  assert.equal(calls, 1);
  assert.deepEqual(await resolveRelease('newest', { fetchJson }), { release: null });
  assert.deepEqual(await resolveRelease(null), { release: null });
  assert.deepEqual(await resolveRelease('1.96.40', { served: async () => true }), { release: '1.96.40' });
  // a release the CDN no longer serves: a sentence that names the way out
  assert.match((await resolveRelease('1.71.0', { served: async () => false })).error, /OpenUI5 1\.71\.0 is not on the CDN .*ui5: "oldest"/);
  // the CDN out of reach: the release is taken as asked, and the boot says what failed
  assert.deepEqual(await resolveRelease('1.96.40', { served: async () => { throw new Error('offline'); } }), { release: '1.96.40' });
  resetOverview();
  assert.match((await resolveRelease('oldest', { fetchJson, served: async () => false })).error, /serves none of the newest 1\.71 patches it lists \(1\.71\.83, 1\.71\.82, 1\.71\.9\)/);
  resetOverview();
  const down = await resolveRelease('oldest', { fetchJson: async () => { throw new Error('getaddrinfo ENOTFOUND'); } });
  assert.match(down.error, /could not be looked up .*ENOTFOUND.*pass a release, e\.g\. ui5: "1\.71\.82"/);
  resetOverview();
});

test('releaseUrl: the CDN\'s unversioned resources pointed at the release, the cachebuster dropped, anything else untouched', () => {
  assert.equal(releaseUrl('https://sdk.openui5.org/resources/sap-ui-cachebuster/sap-ui-core.js', '1.71.82'),
    'https://sdk.openui5.org/1.71.82/resources/sap-ui-core.js');
  assert.equal(releaseUrl('https://sdk.openui5.org/resources/~202610271306~/sap/m/Button.js', '1.71.82'),
    'https://sdk.openui5.org/1.71.82/resources/sap/m/Button.js');
  assert.equal(releaseUrl('https://sdk.openui5.org/resources/sap/m/themes/sap_horizon/library.css?v=1', '1.120.30'),
    'https://sdk.openui5.org/1.120.30/resources/sap/m/themes/sap_horizon/library.css?v=1');
  assert.equal(releaseUrl('https://sdk.openui5.org/1.136.0/resources/sap-ui-core.js', '1.71.82'), 'https://sdk.openui5.org/1.136.0/resources/sap-ui-core.js');
  assert.equal(releaseUrl('http://127.0.0.1:3000/resources/x.js', '1.71.82'), 'http://127.0.0.1:3000/resources/x.js');
  assert.equal(releaseUrl('https://sdk.openui5.org/resources/sap-ui-core.js', null), 'https://sdk.openui5.org/resources/sap-ui-core.js');
});

test('ui5LoadReport: a UI5 module answered 404 is an error that names it - not a note on a booted app', () => {
  const failed = [
    { url: 'https://sdk.openui5.org/resources/~202610271306~/sap/m/Buton.js', reason: 'HTTP 404' },
    { url: 'https://sdk.openui5.org/resources/sap/m/themes/sap_horizon/library.css', reason: 'HTTP 404' },
  ];
  const r = ui5LoadReport({ booted: true, sapLoaded: true, failed });
  assert.match(r.error, /^UI5 has no sap\/m\/Buton - the view names a control or module this UI5 release does not have/);
  assert.equal(r.note, null);
  // a preload or a theme alone stays a note
  const note = ui5LoadReport({ booted: true, sapLoaded: true, failed: [{ url: 'https://sdk.openui5.org/resources/sap/ui/layout/library-preload.js', reason: 'HTTP 404' }, failed[1]] });
  assert.equal(note.error, null);
  assert.match(note.note, /2 UI5 request\(s\) failed/);
  // refused rather than 404: the network, not the release - a note
  assert.equal(ui5LoadReport({ booted: true, sapLoaded: true, failed: [{ url: failed[0].url, reason: 'net::ERR_TUNNEL_CONNECTION_FAILED' }] }).error, null);
});

test('a11yReport: the probe\'s findings with their fix, Tab reach from the walk, theme contrast counted not listed', () => {
  const probe = {
    version: '1.71.82',
    checked: 9,
    findings: [{ rule: 'label', control: 'sap.m.Input', id: '__input0', generatedId: true, bound: 'value -> /NAME' }],
    keyboard: ['save', 'cancel', '__input0'],
    themeContrast: 2,
  };
  const r = a11yReport(probe, new Set(['save', '__input0-inner']), { tabs: 4 });
  assert.equal(r.ok, false);
  assert.equal(r.ui5, '1.71.82');
  assert.deepEqual(r.findings.map((f) => [f.rule, f.id]), [['label', '__input0'], ['keyboard', 'cancel']]);
  assert.equal(r.findings[0].fix, FIX.label);
  assert.match(r.themeContrast, /^2 text\(s\) of the theme/);
  assert.match(r.hint, /a\( n = `id`/);
  assert.match(r.notChecked, /not an audit/);
  const clean = a11yReport({ ...probe, findings: [], themeContrast: 0 }, new Set(['save', 'cancel', '__input0']));
  assert.equal(clean.ok, true);
  assert.equal(clean.themeContrast, undefined);
  assert.equal(a11yReport({ error: 'UI5 is not on the page' }, new Set()).error, 'UI5 is not on the page');
  const many = a11yReport({ ...probe, findings: Array.from({ length: 45 }, (_, i) => ({ rule: 'name', id: `b${i}` })), keyboard: [] }, new Set());
  assert.equal(many.findings.length, 40);
  assert.match(many.findingsCut, /^5 more/);
});

test('fatalMessage: the frontend\'s error overlay, named with its title and the start of its message', async () => {
  const { fatalMessage, FATAL_PROBE } = await import('../lib/browser.mjs');
  assert.equal(fatalMessage({ title: 'Unexpected Error Occurred - App Terminated', message: 'Error: Error found in View\n  XML node' }),
    'the app did not start - the frontend shows its error dialog "Unexpected Error Occurred - App Terminated": Error: Error found in View XML node');
  assert.match(fatalMessage({ message: 'x'.repeat(500) }), /^the app did not start - the frontend shows its error dialog: x{400}\.\.\.$/);
  assert.equal(typeof FATAL_PROBE, 'function');
});

test('the a11y probe names a control by the view\'s own id: generated only when its last segment is', async () => {
  const { PROBE } = await import('../lib/a11y.mjs');
  const src = String(PROBE);
  assert.match(src, /split\('--'\)\.pop\(\)/, 'the id the view gave is the last segment of __component0---mainView--city');
});
