// run_app and interact_app on a backend that stops answering: it never
// delivers the page, or delivers it and never answers the app's first
// roundtrip (an endless loop in main( )). Both end with the cause. The
// backend is a fake checkout's express.mjs, as in test/backend.test.mjs - a
// file of its own because the port is fixed at module load. Needs a Chromium.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'a2ui5-hang-'));
const a2 = path.join(base, 'abap2UI5');
fs.mkdirSync(path.join(a2, 'node', 'srv'), { recursive: true });
fs.mkdirSync(path.join(a2, 'node', 'output'), { recursive: true });
fs.writeFileSync(path.join(a2, 'node', 'output', 'init.mjs'), '');
// the shell of a page: UI5 "up" with its few controls, and the first roundtrip on its way
fs.writeFileSync(path.join(a2, 'node', 'srv', 'express.mjs'), `
import http from 'http';
const PAGE = '<!doctype html><html><body>' + '<p data-sap-ui="x">x</p>'.repeat(5)
  + '<script>window.sap = { ui: { version: "fake" } }; fetch("/", { method: "POST", body: "{}" });</script></body></html>';
http.createServer((req, res) => {
  if (req.method === 'POST' || /zcl_no_page/i.test(req.url)) return; // never answered
  res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE);
}).listen(process.env.PORT, process.env.HOST, () => console.log('Listening on ' + process.env.PORT));
`);
process.env.A2UI5_MCP_PORT = '3923';
process.env.A2UI5_HOME = a2;
process.env.A2UI5_MCP_SCREENSHOT_DIR = path.join(base, 'shots');

const { runApp, interactApp, getBrowser, closeBrowser, stopBackend } = await import('../lib/runtime.mjs');
const { trackRoundtrips } = await import('../lib/browser.mjs');
const { PORT } = await import('../lib/sandbox.mjs');

const chromium = await getBrowser().then(() => true, () => false);
test.after(async () => {
  await closeBrowser();
  await stopBackend();
  fs.rmSync(base, { recursive: true, force: true });
});
// the guard against the hang itself, far above what the calls take
const LIMIT = { timeout: 60000 };

test('a page the backend never delivers ends the boot at timeout_ms with the cause, without a picture', LIMIT, async (t) => {
  if (!chromium) return t.skip('no Chromium for Playwright on this machine');
  const r = await runApp({ className: 'zcl_no_page', timeoutMs: 2000 });
  assert.equal(r.booted, false);
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0], /^boot: the backend did not deliver the app's page within 2 s: .*endless loop.*backend \{ action: "restart" \}/);
  assert.equal(r.screenshotPath, null, 'no path of a picture that was not taken');
  assert.equal(r.base64, null);
});

test('a first roundtrip that is never answered is an error, and no action is performed on the empty screen', LIMIT, async (t) => {
  if (!chromium) return t.skip('no Chromium for Playwright on this machine');
  const cause = /^the app's first roundtrip has not been answered for [\d.]+ s, .*endless loop.*backend \{ action: "restart" \}/;
  const r = await runApp({ className: 'zcl_loop', timeoutMs: 2000, a11y: true });
  assert.equal(r.booted, true, 'UI5 is up');
  assert.equal(r.ok, false, 'it was reported ok, with an empty picture');
  assert.match(r.errors[0], cause);
  assert.ok(r.base64, 'the picture can still be taken');
  assert.match(r.a11y.skipped, /nothing of it to check/);
  const i = await interactApp({ className: 'zcl_loop', timeoutMs: 2000, actions: [{ action: 'wait', ms: 1 }] });
  assert.equal(i.ok, false);
  assert.match(i.errors[0], cause);
  assert.deepEqual([i.actions.length, i.notPerformed], [0, 1]);
});

test('trackRoundtrips: the app\'s POSTs to the backend, the first one and the one out longest', () => {
  const page = new EventEmitter();
  const request = (method, url) => ({ method: () => method, url: () => url });
  const trips = trackRoundtrips(page);
  page.emit('request', request('GET', `http://127.0.0.1:${PORT}/`));
  page.emit('request', request('POST', 'http://elsewhere.test/'));
  assert.deepEqual([trips.first, trips.oldest()], [null, 0]);
  const one = request('POST', `http://127.0.0.1:${PORT}/`);
  const two = request('POST', `http://127.0.0.1:${PORT}/`);
  page.emit('request', one);
  assert.equal(trips.first, 'open');
  page.emit('requestfinished', one);
  assert.deepEqual([trips.first, trips.oldest()], ['answered', 0]);
  page.emit('request', two);
  assert.equal(trips.first, 'answered', 'a later roundtrip is not the first');
  page.emit('requestfailed', two);
  assert.equal(trips.oldest(), 0);
});
