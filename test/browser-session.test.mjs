// A browser interact_app kept open (keep_open / browser_session): calls on it
// take turns, its idle clock stands still while one runs, and a cancel ends
// the running one. On a fake page - what is asked here is the order of
// things, so a click ends when the test says so and no browser is needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createErrorLog, interactApp, keepSession, listSessions, closeSession, SESSION_IDLE_MS } from '../lib/browser.mjs';

const shots = fs.mkdtempSync(path.join(os.tmpdir(), 'session-'));
process.env.A2UI5_MCP_SCREENSHOT_DIR = shots;
test.after(() => fs.rmSync(shots, { recursive: true, force: true }));

const tick = () => new Promise((resolve) => setImmediate(resolve));
async function until(condition) {
  while (!condition()) await tick();
}

/** A kept session on a fake page: every click hangs until `clicks[i].end()` or the page is closed. */
function kept() {
  let closed = false;
  const clicks = [];
  const gone = () => new Error('Target page, context or browser has been closed');
  const page = {
    isClosed: () => closed,
    evaluate: async () => null,
    waitForTimeout: async () => { if (closed) throw gone(); await tick(); },
    screenshot: async () => { if (closed) throw gone(); return Buffer.from('png'); },
    locator: (selector) => ({ first: () => ({
      click: () => new Promise((resolve, reject) => { clicks.push({ selector, end: resolve, fail: reject }); }),
    }) }),
  };
  const ctx = { close: async () => { closed = true; for (const c of clicks) c.fail(gone()); } };
  const app = { cls: 'zcl_x', page, ctx, booted: true, errors: createErrorLog(), files: [], pendingFiles: [], inflight: { n: 0, last: 0 },
    onAbort: () => {}, cancelled: () => new Error('interact_app cancelled by the client') };
  return { id: keepSession(app), app, clicks, ctx, closed: () => closed };
}
const click = (selector) => [{ action: 'click', selector }];
const LIMIT = { timeout: 20000 };

test('calls on one kept session take turns; a close waits, and what follows it is told the session is gone', LIMIT, async () => {
  const s = kept();
  const first = interactApp({ session: s.id, actions: click('#a') });
  const second = interactApp({ session: s.id, actions: click('#b') });
  const close = interactApp({ session: s.id, close: true });
  const late = interactApp({ session: s.id, actions: click('#c') }).catch((e) => e);
  await until(() => s.clicks.length);
  for (let i = 0; i < 20; i += 1) await tick();
  assert.deepEqual(s.clicks.map((c) => c.selector), ['#a'], 'the second call has not touched the page');
  assert.equal(s.closed(), false);
  s.clicks[0].end();
  assert.equal((await first).ok, true);
  await until(() => s.clicks.length === 2);
  s.clicks[1].end();
  const two = await second;
  assert.deepEqual(two.actions.map((a) => [a.selector, a.ok]), [['#b', true]]);
  assert.equal((await close).closed, s.id);
  assert.match((await late).message, /^no browser session '/);
});

test('a cancel ends the running action at once, and a waiting call without touching the running one', LIMIT, async () => {
  const s = kept();
  const running = new AbortController();
  const waiting = new AbortController();
  const first = interactApp({ session: s.id, actions: click('#a'), signal: running.signal }).catch((e) => e);
  const second = interactApp({ session: s.id, actions: click('#b'), signal: waiting.signal }).catch((e) => e);
  await until(() => s.clicks.length);
  waiting.abort();
  assert.match((await second).message, /cancelled by the client/);
  assert.equal(s.closed(), false, 'the running call goes on');
  // the click never ends by itself: without the cancel reaching the page this hangs
  running.abort();
  assert.match((await first).message, /cancelled by the client/);
  assert.equal(listSessions().some((x) => x.session === s.id), false);
});

test('the idle clock stands still while a call runs and starts again after it', LIMIT, async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const s = kept();
  const call = interactApp({ session: s.id, actions: click('#a') });
  await until(() => s.clicks.length);
  t.mock.timers.tick(SESSION_IDLE_MS + 1);
  assert.equal(s.closed(), false, 'not closed under the running call');
  s.clicks[0].end();
  assert.equal((await call).session, s.id);
  // a refused call starts it again as well
  await assert.rejects(interactApp({ session: s.id, actions: [{ action: 'nope' }] }), /unknown action/);
  t.mock.timers.tick(SESSION_IDLE_MS + 1);
  assert.equal(s.closed(), true);
});

test('a page closed under the script is said in words', LIMIT, async () => {
  const s = kept();
  const call = interactApp({ session: s.id, actions: click('#a') }).catch((e) => e);
  await until(() => s.clicks.length);
  await s.ctx.close();
  assert.match((await call).message, /^the page was closed while the script ran \(0 of 1 action\(s\) done\) - by a backend stop or build/);
  assert.equal(await closeSession(s.id), false);
});

test('an action whose roundtrip is still unanswered at the end is an error, not an ok with a note', LIMIT, async () => {
  const s = kept();
  s.app.roundtrips = { first: 'answered', oldest: () => 12600 };
  const call = interactApp({ session: s.id, actions: click('#a'), close: true });
  await until(() => s.clicks.length);
  s.clicks[0].end();
  const r = await call;
  assert.equal(r.ok, false);
  assert.match(r.errors[0], /^a roundtrip has not been answered for 12\.6 s, .*endless loop/);
});
