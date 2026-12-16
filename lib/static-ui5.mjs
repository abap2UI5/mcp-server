/*
 * build_static, self_contained: UI5 as files of the site.
 *
 * A static site loads UI5 from the CDN. A host that lets a page load from
 * nowhere but itself - an intranet without a route out, a page under a
 * content security policy that names no CDN (a Claude artifact is one) -
 * needs UI5 beside the page, and UI5 is not one file: the bootstrap, a
 * preload per library, their texts, the theme's style sheets, parameters
 * and fonts, the locale data. WHICH files is what only UI5 itself knows, so
 * the site is run once and UI5 is asked:
 *
 *   1. the site is served from 127.0.0.1 by a server that answers a file
 *      under resources/ it does not have with a redirect to the CDN
 *      (redirectTarget) - the page, already built to load resources/ beside
 *      it, boots in a headless Chromium as it will for a visitor;
 *   2. every answer that came from the CDN is written under resources/
 *      (resourcePathOf decides where, and refuses what is not UI5's);
 *   3. UI5 is then told to load the libraries the project's views name but
 *      the boot did not need (librariesOf), and the texts of the other
 *      languages asked for - through UI5's own loader, so the files are the
 *      ones it would ask for later;
 *   4. the site is booted a second time with every other host refused and
 *      no redirect: what is still asked for and missing is reported.
 *
 * The page does the fetching, not this process: a browser already knows the
 * machine's proxy and certificates.
 *
 * UI5's texts are .properties files, and a host that serves only the file
 * types it knows refuses that one (a Claude artifact answers 415). So a
 * self-contained site keeps each as <name>.properties.txt (storedName) and
 * its page asks for that name (lib/static-site/entry.mjs) - the content is
 * the same bytes.
 */
import fs from 'fs';
import http from 'http';
import path from 'path';
import { getBrowser, openPage, waitForBoot, trackRequests, firstViewSettled } from './browser.mjs';

export const UI5_CDN = 'https://sdk.openui5.org';

/** The CDN folder a release's files are under - the newest without a release. */
export function ui5Base(version = null) {
  return `${UI5_CDN}/${version ? `${version}/` : ''}resources/`;
}

/**
 * The path under the site's resources/ an answer from `base` belongs to, or
 * null: another host, another release, a path that climbs out, a name with
 * anything but the characters UI5's files have. Pure.
 */
export function resourcePathOf(url, base) {
  const href = String(url || '');
  if (!href.startsWith(base)) return null;
  const rel = href.slice(base.length).split(/[?#]/)[0];
  if (!rel || rel.length > 300 || rel.endsWith('/')) return null;
  const parts = rel.split('/');
  if (parts.some((p) => !p || p === '.' || p === '..' || !/^[A-Za-z0-9_.@~-]+$/.test(p))) return null;
  return parts.join('/');
}

/** The name a UI5 file has in the site: a .properties file is kept as .properties.txt. Pure. */
export function storedName(rel) {
  return /\.properties$/.test(rel) ? `${rel}.txt` : rel;
}

/**
 * The bytes a UI5 file is stored with. A JavaScript or JSON file of UI5 can
 * carry U+FFFD as a literal character (sap-ui-core.js returns it from its
 * CSS.escape stand-in), and a host that checks uploads for a botched
 * encoding refuses the file for it - the artifact publisher does. Inside a
 * string, a regular expression or a comment the escape \uFFFD means the
 * same, and an identifier cannot hold the character, so the escape is
 * written instead. Every other file, and a file without it, is unchanged.
 * Pure.
 */
export function storedBody(rel, body) {
  if (!/\.(js|json)$/.test(rel) || !body.includes(REPLACEMENT_UTF8)) return body;
  return Buffer.from(body.toString('utf8').split(String.fromCodePoint(0xfffd)).join('\\uFFFD'), 'utf8');
}
const REPLACEMENT_UTF8 = Buffer.from([0xef, 0xbf, 0xbd]);

/** Where the crawl's server sends a request for a file it does not have, or null. Pure. */
export function redirectTarget(pathname, base) {
  const at = String(pathname || '').indexOf('/resources/');
  if (at !== 0) return null;
  const asked = pathname.slice('/resources/'.length).replace(/\.properties\.txt$/, '.properties');
  const rel = resourcePathOf(base + asked, base);
  return rel ? base + rel : null;
}

/**
 * The UI5 libraries the sources name: every `sap.x.y` literal (a namespace
 * of a view - xmlns:form = sap.ui.layout.form) answers the longest library
 * of `known` it starts with. Pure.
 */
export function librariesOf(sources, known) {
  const libs = new Set();
  const names = [...known].sort((a, b) => b.length - a.length);
  for (const src of sources) {
    for (const m of String(src).matchAll(/[`'"](sap(?:\.[a-z][A-Za-z0-9_]*)+)[`'"]/g)) {
      const ns = m[1];
      const lib = names.find((n) => ns === n || ns.startsWith(`${n}.`));
      if (lib) libs.add(lib);
    }
  }
  return [...libs].sort();
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.wasm': 'application/wasm',
  '.properties': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.png': 'image/png', '.gif': 'image/gif',
};

/** The file of `root` a request path names, or null (outside it, or a folder). Pure over the file system. */
export function siteFile(root, pathname) {
  let rel;
  try {
    rel = decodeURIComponent(String(pathname || '/'));
  } catch {
    return null;
  }
  if (rel.endsWith('/')) rel += 'index.html';
  const at = path.resolve(root, `.${rel}`);
  if (at !== root && !at.startsWith(root + path.sep)) return null;
  try {
    return fs.statSync(at).isFile() ? at : null;
  } catch {
    return null;
  }
}

/**
 * Serve `root` on 127.0.0.1. `state.redirect` (a CDN base, or null) decides
 * what a missing file under resources/ gets: a redirect there, or a 404
 * that is noted in `state.missing`. Resolves { port, close }.
 */
export function serveSite(root, state) {
  const server = http.createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://127.0.0.1');
    const file = siteFile(root, pathname);
    if (file) {
      res.writeHead(200, { 'content-type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
      fs.createReadStream(file).pipe(res);
      return;
    }
    const to = state.redirect ? redirectTarget(pathname, state.redirect) : null;
    if (to) {
      res.writeHead(302, { location: to, 'cache-control': 'no-store', 'access-control-allow-origin': '*' });
      res.end();
      return;
    }
    if (pathname.startsWith('/resources/')) state.missing.add(pathname.slice('/resources/'.length));
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('not found');
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({
      port: server.address().port,
      close: () => new Promise((done) => {
        server.closeAllConnections();
        server.close(() => done());
      }),
    }));
  });
}

/* In the page: load a library the way UI5 would later, on any release. */
const LOAD_LIBRARY = (name) => new Promise((resolve) => {
  const done = (ok) => resolve(ok);
  try {
    window.sap.ui.require(['sap/ui/core/Lib'], (Lib) => {
      Promise.resolve(Lib.load({ name })).then(() => done(true), () => done(false));
    }, () => {
      // a release without sap/ui/core/Lib (before 1.118)
      Promise.resolve(window.sap.ui.getCore().loadLibrary(name, { async: true })).then(() => done(true), () => done(false));
    });
  } catch {
    done(false);
  }
});

/* In the page: ask for files by their path under resources/ - a miss (a
 * library without texts in that language) is an answer too. */
const FETCH_ALL = (paths) => Promise.all(paths.map((p) => fetch(`resources/${p}`).then((r) => r.ok, () => false)));

/**
 * The texts and locale data a site of `languages` holds for `libraries`:
 * each library's bundle per language and the fallback without one, and the
 * locale data per language. UI5 loads a bundle when a control first asks
 * for a text, so the boot alone names only some of them. Pure.
 */
export function textPaths(libraries, languages) {
  const paths = [];
  for (const lib of libraries) {
    const dir = lib.split('.').join('/');
    for (const lang of languages) paths.push(`${dir}/messagebundle_${lang}.properties`);
    paths.push(`${dir}/messagebundle.properties`);
  }
  for (const lang of languages) paths.push(`sap/ui/core/cldr/${lang}.json`);
  return paths;
}

const LOADED_LIBRARIES = () => {
  try {
    return Object.keys(window.sap.ui.getCore().getLoadedLibraries());
  } catch {
    return [];
  }
};

/**
 * Fill `<outDir>/resources/` with the UI5 files the site loads. Resolves
 * { ok, version, files, bytes, libraries, languages, missing, notLoaded } or
 * { ok: false, reason }.
 */
export async function collectUi5({ outDir, ui5 = null, sources = [], libs = [], languages = ['en'], timeoutMs = 120000, onLine = () => {}, signal } = {}) {
  const base = ui5Base(ui5);
  const root = path.resolve(outDir);
  const resources = path.join(root, 'resources');
  const state = { redirect: base, missing: new Set() };
  const written = new Map();
  const pending = [];
  let browser;
  try {
    browser = await getBrowser();
  } catch (e) {
    return { ok: false, reason: `no Chromium to run the site in (${String((e && e.message) || e).split('\n')[0]}) - self_contained needs the browser run_app uses` };
  }
  const site = await serveSite(root, state);
  const url = `http://127.0.0.1:${site.port}/`;
  const save = (response) => {
    const from = resourcePathOf(response.url(), base);
    if (!from || response.status() !== 200) return;
    const rel = storedName(from);
    if (written.has(rel)) return;
    written.set(rel, 0);
    pending.push(response.body().then((body) => {
      const to = path.join(resources, ...rel.split('/'));
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.writeFileSync(to, storedBody(rel, body));
      written.set(rel, body.length);
    }, () => {
      written.delete(rel);
    }));
  };
  const flush = async () => {
    while (pending.length) await Promise.allSettled(pending.splice(0));
  };
  let first = null;
  let second = null;
  try {
    // 1. the boot against the CDN, every answer kept
    onLine(`static: collecting UI5 from ${base} - the site runs once in a headless browser`);
    let inflight;
    first = await openPage(browser, { viewport: { width: 1280, height: 800 }, locale: languages[0] || 'en' }, signal, async (page) => {
      page.on('response', save);
      inflight = trackRequests(page, () => true);
    });
    await first.page.goto(url, { waitUntil: 'load', timeout: timeoutMs });
    try {
      await waitForBoot(first.page, timeoutMs);
    } catch {
      return { ok: false, reason: `the site did not boot against ${base} within ${Math.round(timeoutMs / 1000)} s - is the CDN reachable from this machine, and is ${ui5 || 'the newest release'} a release it has?` };
    }
    await firstViewSettled(first.page, inflight);
    // 2. what the boot did not need: the libraries the views name, the other languages
    let known = [];
    let version = ui5;
    try {
      const info = await first.page.evaluate(async () => (await fetch('resources/sap-ui-version.json')).json());
      known = (info.libraries || []).map((l) => l.name).filter(Boolean);
      version = info.version || version;
    } catch {
      // a release without the file: only the libraries named explicitly are loaded
    }
    const wanted = [...new Set([...librariesOf(sources, known), ...libs.map(String)])];
    const notLoaded = [];
    for (const name of wanted) {
      if (!/^[a-z][A-Za-z0-9_.]*$/.test(name)) {
        notLoaded.push(name);
        continue;
      }
      const ok = await first.page.evaluate(LOAD_LIBRARY, name).catch(() => false);
      if (!ok) notLoaded.push(name);
    }
    await firstViewSettled(first.page, inflight, { maxMs: 15000 });
    const libraries = await first.page.evaluate(LOADED_LIBRARIES).catch(() => []);
    await first.page.evaluate(FETCH_ALL, textPaths(libraries, languages)).catch(() => []);
    await firstViewSettled(first.page, inflight, { maxMs: 15000 });
    await flush();
    if (signal) signal.removeEventListener('abort', first.onAbort);
    await first.ctx.close().catch(() => {});
    first = null;
    if (!written.get('sap-ui-core.js')) {
      return { ok: false, reason: `nothing came from ${base} - the page did not load its UI5 from resources/ beside it` };
    }
    // 3. the proof: the same site with no other host and no redirect
    onLine(`static: ${written.size} UI5 file(s) kept - booting the site once more without the CDN`);
    state.redirect = null;
    state.missing.clear();
    let blocked = 0;
    second = await openPage(browser, { viewport: { width: 1280, height: 800 }, locale: languages[0] || 'en' }, signal, async (page) => {
      await page.route((u) => u.hostname !== '127.0.0.1', (route) => {
        blocked += 1;
        return route.abort();
      });
      inflight = trackRequests(page, () => true);
    });
    await second.page.goto(url, { waitUntil: 'load', timeout: timeoutMs });
    let booted = true;
    try {
      await waitForBoot(second.page, timeoutMs);
      await firstViewSettled(second.page, inflight);
    } catch {
      booted = false;
    }
    const missing = [...state.missing].sort();
    if (!booted) {
      return { ok: false, reason: `the site does not boot from its own files${missing.length ? ` - missing under resources/: ${missing.slice(0, 10).join(', ')}` : ''}` };
    }
    let bytes = 0;
    for (const n of written.values()) bytes += n;
    return {
      ok: true,
      version: version || null,
      files: written.size,
      bytes,
      libraries: libraries.sort(),
      languages,
      ...(notLoaded.length ? { notLoaded } : {}),
      ...(missing.length ? { missing: missing.slice(0, 50) } : {}),
      ...(blocked ? { requestsToOtherHosts: blocked } : {}),
    };
  } catch (e) {
    if (signal && signal.aborted) return { ok: false, aborted: true, reason: 'cancelled' };
    return { ok: false, reason: String((e && e.message) || e).split('\n')[0] };
  } finally {
    for (const p of [first, second]) {
      if (p) {
        if (signal) signal.removeEventListener('abort', p.onAbort);
        await p.ctx.close().catch(() => {});
      }
    }
    await site.close();
  }
}
