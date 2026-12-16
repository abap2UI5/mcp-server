// build_static self_contained: the pure parts - which answer of the CDN is a
// file of the site and under which name, which libraries the sources name,
// which texts a language needs - and the crawl's server (a file, a redirect,
// a miss). The crawl itself runs a browser against the CDN; it was run end to
// end, and the site looked at under a content security policy that names no
// CDN, when it was written (CHANGELOG).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { ui5Base, resourcePathOf, storedName, storedBody, redirectTarget, librariesOf, siteFile, serveSite, textPaths } from '../lib/static-ui5.mjs';
import { bundleOptions, buildStatic } from '../lib/static-build.mjs';

const BASE = ui5Base('1.136.11');

test('the CDN folder: a release, or the newest', () => {
  assert.equal(BASE, 'https://sdk.openui5.org/1.136.11/resources/');
  assert.equal(ui5Base(), 'https://sdk.openui5.org/resources/');
});

test('an answer is a file of the site only when it is UI5\'s, of this release, and stays under resources/', () => {
  assert.equal(resourcePathOf(`${BASE}sap/m/library-preload.js`, BASE), 'sap/m/library-preload.js');
  assert.equal(resourcePathOf(`${BASE}sap/m/themes/sap_horizon/library.css?v=1#x`, BASE), 'sap/m/themes/sap_horizon/library.css');
  assert.equal(resourcePathOf('https://sdk.openui5.org/1.120.0/resources/sap-ui-core.js', BASE), null, 'another release');
  assert.equal(resourcePathOf('https://example.org/1.136.11/resources/sap-ui-core.js', BASE), null, 'another host');
  assert.equal(resourcePathOf(`${BASE}sap/../../secret.js`, BASE), null, 'a path that climbs');
  assert.equal(resourcePathOf(`${BASE}sap//m.js`, BASE), null, 'an empty part');
  assert.equal(resourcePathOf(`${BASE}sap/m/`, BASE), null, 'a folder');
  assert.equal(resourcePathOf(`${BASE}sap/m/a%20b.js`, BASE), null, 'a character UI5\'s files do not have');
  assert.equal(resourcePathOf(BASE, BASE), null);
  assert.equal(resourcePathOf(null, BASE), null);
});

test('a texts file is kept under a name a host of known file types serves', () => {
  assert.equal(storedName('sap/m/messagebundle_de.properties'), 'sap/m/messagebundle_de.properties.txt');
  assert.equal(storedName('sap/m/library-preload.js'), 'sap/m/library-preload.js');
  assert.equal(storedName('sap/m/properties.json'), 'sap/m/properties.json');
});

test('a file the crawl\'s server does not have goes to the CDN - under the name UI5 gave it', () => {
  assert.equal(redirectTarget('/resources/sap-ui-core.js', BASE), `${BASE}sap-ui-core.js`);
  assert.equal(redirectTarget('/resources/sap/m/messagebundle_de.properties.txt', BASE), `${BASE}sap/m/messagebundle_de.properties`);
  assert.equal(redirectTarget('/app.js', BASE), null, 'not UI5\'s');
  assert.equal(redirectTarget('/x/resources/sap-ui-core.js', BASE), null);
  assert.equal(redirectTarget('/resources/../app.js', BASE), null);
  assert.equal(redirectTarget('/resources/', BASE), null);
});

test('the libraries the sources name: a namespace answers the longest library it starts with', () => {
  const known = ['sap.m', 'sap.ui.core', 'sap.ui.layout', 'sap.ui.table', 'sap.f', 'sap.ui.unified'];
  const src = [
    "    )->a( n = `xmlns:form` v = `sap.ui.layout.form` )->a( n = `xmlns` v = `sap.m` ).",
    "    ns = 'sap.ui.table'. \" sap.f is only a comment here",
    '    lv = "sap.viz.ui5".',
  ];
  assert.deepEqual(librariesOf(src, known), ['sap.m', 'sap.ui.layout', 'sap.ui.table']);
  assert.deepEqual(librariesOf(['`sap.ui`', '`sap.mx`', '`sapXm`'], known), [], 'no library starts there');
  assert.deepEqual(librariesOf([], known), []);
});

test('the texts of a site: every library\'s bundle per language and the fallback, the locale data per language', () => {
  assert.deepEqual(textPaths(['sap.m', 'sap.ui.core'], ['en', 'de']), [
    'sap/m/messagebundle_en.properties', 'sap/m/messagebundle_de.properties', 'sap/m/messagebundle.properties',
    'sap/ui/core/messagebundle_en.properties', 'sap/ui/core/messagebundle_de.properties', 'sap/ui/core/messagebundle.properties',
    'sap/ui/core/cldr/en.json', 'sap/ui/core/cldr/de.json',
  ]);
  assert.deepEqual(textPaths([], []), []);
});

function site() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'static-ui5-'));
  fs.writeFileSync(path.join(root, 'index.html'), '<!DOCTYPE html><title>t</title>');
  fs.mkdirSync(path.join(root, 'resources', 'sap', 'm'), { recursive: true });
  fs.writeFileSync(path.join(root, 'resources', 'sap', 'm', 'messagebundle.properties.txt'), 'A=b');
  fs.writeFileSync(path.join(path.dirname(root), 'outside.txt'), 'no');
  return root;
}

test('a request names a file of the site, or nothing', () => {
  const root = site();
  assert.equal(siteFile(root, '/'), path.join(root, 'index.html'));
  assert.equal(siteFile(root, '/index.html'), path.join(root, 'index.html'));
  assert.equal(siteFile(root, '/resources/sap/m/messagebundle.properties.txt'), path.join(root, 'resources', 'sap', 'm', 'messagebundle.properties.txt'));
  assert.equal(siteFile(root, '/resources'), null, 'a folder');
  assert.equal(siteFile(root, '/../outside.txt'), null);
  assert.equal(siteFile(root, '/%2e%2e/outside.txt'), null);
  assert.equal(siteFile(root, '/%E0%A4%A'), null, 'a path that does not decode');
  assert.equal(siteFile(root, '/nope.js'), null);
});

test('the crawl\'s server: a file, a redirect to the CDN while collecting, a noted miss afterwards', async () => {
  const root = site();
  const state = { redirect: BASE, missing: new Set() };
  const server = await serveSite(root, state);
  const at = `http://127.0.0.1:${server.port}`;
  try {
    const page = await fetch(`${at}/`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /^text\/html/);
    const text = await fetch(`${at}/resources/sap/m/messagebundle.properties.txt`);
    assert.equal(await text.text(), 'A=b');
    const gone = await fetch(`${at}/resources/sap/m/library-preload.js`, { redirect: 'manual' });
    assert.equal(gone.status, 302);
    assert.equal(gone.headers.get('location'), `${BASE}sap/m/library-preload.js`);
    const texts = await fetch(`${at}/resources/sap/m/messagebundle_de.properties.txt`, { redirect: 'manual' });
    assert.equal(texts.headers.get('location'), `${BASE}sap/m/messagebundle_de.properties`);
    assert.equal((await fetch(`${at}/other.js`, { redirect: 'manual' })).status, 404, 'only resources/ is UI5\'s');
    assert.equal(state.missing.size, 0);
    state.redirect = null;
    assert.equal((await fetch(`${at}/resources/sap/m/library-preload.js`, { redirect: 'manual' })).status, 404);
    assert.deepEqual([...state.missing], ['sap/m/library-preload.js']);
  } finally {
    await server.close();
  }
});

test('the bundle of a self-contained site knows it, and its languages - any other bundle is unchanged', () => {
  const base = { target: '/rt/static', tools: '/tools/node_modules', runtime: '/rt/node_modules', outfile: '/out/app.js', startClass: 'zcl_app', ui5: null };
  assert.deepEqual(JSON.parse(bundleOptions({ ...base, selfContained: true, languages: ['en', 'de'] }).define.__A2UI5_STATIC__),
    { startClass: 'ZCL_APP', ui5: null, selfContained: true, languages: ['en', 'de'] });
  assert.deepEqual(JSON.parse(bundleOptions(base).define.__A2UI5_STATIC__), { startClass: 'ZCL_APP', ui5: null });
});

test('the page of a self-contained site: UI5 from beside it, texts under their stored name, a frame allowed', () => {
  const entry = fs.readFileSync(new URL('../lib/static-site/entry.mjs', import.meta.url), 'utf8');
  assert.match(entry, /CONFIG\.selfContained/);
  assert.match(entry, /new URL\('resources\/sap-ui-core\.js', BASE\)/);
  assert.match(entry, /data-sap-ui-frameOptions="allow"/);
  assert.match(entry, /rel="preconnect"/);
  assert.match(entry, /\.properties/);
});

test('a site folder that may not be written is refused before anything is collected', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'static-sc-'));
  const project = path.join(base, 'src');
  fs.mkdirSync(project);
  let collected = 0;
  const r = await buildStatic({ dir: project, out: project, selfContained: true, collect: async () => { collected += 1; return { ok: true }; } });
  assert.equal(r.ok, false);
  assert.equal(r.stage, 'out');
  assert.equal(collected, 0);
});

test('a UI5 script with a literal U+FFFD is stored with the escape - an upload check refuses the character', () => {
  const ch = String.fromCodePoint(0xfffd);
  const js = Buffer.from(`if(e==="\\0"){return"${ch}"}`, 'utf8');
  assert.equal(storedBody('sap-ui-core.js', js).toString('utf8'), 'if(e==="\\0"){return"\\uFFFD"}');
  assert.equal(storedBody('sap-ui-version.json', Buffer.from(`{"a":"${ch}"}`)).toString('utf8'), '{"a":"\\uFFFD"}');
  const font = Buffer.from([0x00, 0xef, 0xbf, 0xbd, 0x01]);
  assert.equal(storedBody('fonts/72-Regular.woff2', font), font, 'a binary file is never touched');
  const plain = Buffer.from('return "x"');
  assert.equal(storedBody('a.js', plain), plain, 'a script without it is the same buffer');
});
