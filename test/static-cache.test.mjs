// build_static from the second build on (lib/static-cache.mjs): the key of a
// collected UI5 set, the cache round trip, and what changed in a site.
// Sibling-free: temp folders only. The whole loop (a crawl, then a rebuild
// that keeps the UI5 and answers `changes: app.js`) was run against the CDN
// when it was written (CHANGELOG).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { ui5CacheKey, namedNamespaces, cachedUi5, storeUi5, siteHashes, siteChanges, CACHE_KEEP, LATEST_TTL_MS } from '../lib/static-cache.mjs';

const APP = "CLASS zcl_a DEFINITION. ENDCLASS. CLASS zcl_a IMPLEMENTATION. METHOD x. v = `sap.ui.layout.form`. ENDMETHOD. ENDCLASS.";

test('the key of a UI5 set: what decides the crawl, and nothing of the app\'s other code', () => {
  const base = { ui5: '1.136.11', runtime: '1.152.0', libs: [], languages: ['en'], sources: [APP] };
  const key = ui5CacheKey(base);
  assert.match(key, /^[0-9a-f]{24}$/);
  assert.equal(ui5CacheKey({ ...base, sources: [APP.replace('METHOD x.', 'METHOD x. y = 1.')] }), key, 'an edit of the logic keeps the key');
  assert.equal(ui5CacheKey({ ...base, runtime: '1.153.0' }), key, 'with a release named, the runtime does not matter');
  assert.notEqual(ui5CacheKey({ ...base, ui5: '1.136.12' }), key, 'another release');
  assert.notEqual(ui5CacheKey({ ...base, languages: ['en', 'de'] }), key, 'another language');
  assert.notEqual(ui5CacheKey({ ...base, libs: ['sap.ui.table'] }), key, 'another library');
  assert.notEqual(ui5CacheKey({ ...base, sources: [APP.replace('sap.ui.layout.form', 'sap.f')] }), key, 'a view naming another namespace');
  assert.equal(ui5CacheKey({ ...base, libs: ['sap.f', 'sap.f'] }), ui5CacheKey({ ...base, libs: ['sap.f'] }));
  const latest = { ...base, ui5: null };
  assert.notEqual(ui5CacheKey(latest), ui5CacheKey({ ...latest, runtime: '1.153.0' }), 'without a release the runtime decides the default');
  assert.deepEqual(namedNamespaces([APP, '"sap.m" `sap.m`']), ['sap.m', 'sap.ui.layout.form']);
});

function fakeResources(dir, marker = 'core') {
  fs.mkdirSync(path.join(dir, 'sap', 'm'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'sap-ui-core.js'), marker);
  fs.writeFileSync(path.join(dir, 'sap', 'm', 'library-preload.js'), 'm');
}

test('a stored set comes back whole; a set without the core, or a newest one past a day, does not', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'static-cache-'));
  const cache = path.join(base, 'cache');
  const res = path.join(base, 'resources');
  fakeResources(res);
  const now = Date.parse('2026-12-01T10:00:00Z');
  storeUi5(cache, 'k1', res, { version: '1.136.11', files: 2 }, { now });
  const hit = cachedUi5(cache, 'k1');
  assert.equal(hit.report.version, '1.136.11');
  assert.equal(fs.readFileSync(path.join(hit.resources, 'sap', 'm', 'library-preload.js'), 'utf8'), 'm');
  assert.equal(cachedUi5(cache, 'nope'), null);
  assert.ok(cachedUi5(cache, 'k1', { latest: true, now: now + LATEST_TTL_MS - 1 }), 'the newest, within a day');
  assert.equal(cachedUi5(cache, 'k1', { latest: true, now: now + LATEST_TTL_MS + 1 }), null, 'the newest, a day later: crawled again');
  fs.rmSync(path.join(cache, 'k1', 'resources', 'sap-ui-core.js'));
  assert.equal(cachedUi5(cache, 'k1'), null, 'a set without its core is no set');
  assert.deepEqual(fs.readdirSync(cache).filter((n) => n.startsWith('.')), [], 'no temp folder left behind');
});

test('the cache keeps the newest sets', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'static-cache-'));
  const cache = path.join(base, 'cache');
  const res = path.join(base, 'resources');
  fakeResources(res);
  for (let i = 0; i < CACHE_KEEP + 2; i++) {
    storeUi5(cache, `k${i}`, res, { files: 2 }, { now: Date.parse('2026-12-01T10:00:00Z') + i * 1000 });
    if (i === 3) cachedUi5(cache, 'k0', { now: Date.parse('2026-12-01T10:00:00Z') + 3500 });
  }
  assert.equal(fs.readdirSync(cache).length, CACHE_KEEP);
  assert.ok(fs.existsSync(path.join(cache, 'k0')), 'a set used since is kept');
  assert.ok(!fs.existsSync(path.join(cache, 'k1')) && !fs.existsSync(path.join(cache, 'k2')), 'the least recently used went first');
});

test('the changes of a site: changed, added and removed files; dot files are no part of the site', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'static-site-'));
  fs.writeFileSync(path.join(out, 'app.js'), 'one');
  fs.writeFileSync(path.join(out, 'index.html'), '<html>');
  fs.writeFileSync(path.join(out, '.abap2ui5-static.json'), '{}');
  fakeResources(path.join(out, 'resources'));
  const before = siteHashes(out);
  assert.deepEqual(Object.keys(before).sort(), ['app.js', 'index.html', 'resources/sap-ui-core.js', 'resources/sap/m/library-preload.js']);
  fs.writeFileSync(path.join(out, 'app.js'), 'two');
  fs.writeFileSync(path.join(out, 'new.css'), '');
  fs.rmSync(path.join(out, 'index.html'));
  fs.writeFileSync(path.join(out, '.abap2ui5-static.json'), '{"x":1}');
  assert.deepEqual(siteChanges(before, siteHashes(out)), { changed: ['app.js'], added: ['new.css'], removed: ['index.html'] });
  assert.deepEqual(siteChanges(before, before), { changed: [], added: [], removed: [] });
});
