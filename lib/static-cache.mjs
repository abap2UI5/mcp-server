/*
 * build_static, the second build onward: the UI5 of a self-contained site
 * kept between builds, and what changed in `out` since the build before.
 *
 * WHY: a self-contained site is some 10 MB of UI5 and a few hundred KB of
 * app. The crawl that collects the UI5 (lib/static-ui5.mjs) boots the site
 * twice in Chromium against the CDN - tens of seconds - and its result does
 * not depend on the app's code, only on WHICH UI5: the release, the
 * libraries, the languages. An agent that keeps a published preview current
 * rebuilds after every edit and has to republish what changed; it paid the
 * crawl every time and republished the whole folder because nothing said
 * which files were new.
 *
 * So:
 *   - the collected resources/ are stored under <workspace>/static-ui5/<key>,
 *     the key being what decides the crawl's result (ui5CacheKey). A build
 *     with the same key copies them instead of crawling - and a rebuild into
 *     a folder that already holds them for that key keeps them in place. A
 *     key without an explicit release (the CDN's newest, which moves) expires
 *     after a day. The newest CACHE_KEEP entries are kept.
 *   - the marker of a build records a hash per file; the next build answers
 *     `changes` - the files changed, added and removed since then - which is
 *     exactly the set to republish.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

/** How many collected UI5 sets the workspace keeps. */
export const CACHE_KEEP = 6;
/** How long a set collected without an explicit release (the CDN's newest) is used. */
export const LATEST_TTL_MS = 24 * 60 * 60 * 1000;

/** Every `sap.x.y` literal of the sources, sorted - the namespaces a view names. Pure. */
export function namedNamespaces(sources) {
  const all = new Set();
  for (const src of sources) for (const m of String(src).matchAll(/[`'"](sap(?:\.[a-z][A-Za-z0-9_]*)+)[`'"]/g)) all.add(m[1]);
  return [...all].sort();
}

/**
 * The key of a collected UI5 set: the release (or, without one, the
 * runtime that decides the page's default), the extra libraries, the
 * languages, and the namespaces the sources name (which decide the
 * libraries the crawl loads on top). The app's other code is no part of it.
 * Pure.
 */
export function ui5CacheKey({ ui5 = null, runtime = null, libs = [], languages = ['en'], sources = [] }) {
  const facts = {
    format: 2, // the stored bytes: 2 = U+FFFD escaped in .js/.json (storedBody)
    ui5: ui5 || null,
    runtime: ui5 ? null : runtime || null,
    libs: [...new Set(libs.map(String))].sort(),
    languages: languages.map(String),
    namespaces: namedNamespaces(sources),
  };
  return crypto.createHash('sha256').update(JSON.stringify(facts)).digest('hex').slice(0, 24);
}

/** A set the cache holds for `key`, or null (none, incomplete, or expired). */
export function cachedUi5(cacheDir, key, { latest = false, now = Date.now() } = {}) {
  const dir = path.join(cacheDir, key);
  let report;
  try {
    report = JSON.parse(fs.readFileSync(path.join(dir, 'report.json'), 'utf8'));
  } catch {
    return null;
  }
  if (!fs.existsSync(path.join(dir, 'resources', 'sap-ui-core.js'))) return null;
  if (latest && !(now - Date.parse(report.collectedAt || 0) < LATEST_TTL_MS)) return null;
  try {
    fs.utimesSync(dir, new Date(now), new Date(now)); // used: the last to be pruned
  } catch {
    // a read-only workspace still serves the set
  }
  return { dir, resources: path.join(dir, 'resources'), report };
}

/** Store the resources/ of a site under `key` - whole or not at all - and prune the oldest sets. */
export function storeUi5(cacheDir, key, resources, report, { now = Date.now() } = {}) {
  fs.mkdirSync(cacheDir, { recursive: true });
  const dir = path.join(cacheDir, key);
  const tmp = path.join(cacheDir, `.${key}.${process.pid}.${now}`);
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.cpSync(resources, path.join(tmp, 'resources'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'report.json'), JSON.stringify({ ...report, collectedAt: new Date(now).toISOString() }, null, 2) + '\n');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.renameSync(tmp, dir);
  fs.utimesSync(dir, new Date(now), new Date(now));
  const sets = fs.readdirSync(cacheDir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
    .map((e) => ({ name: e.name, at: fs.statSync(path.join(cacheDir, e.name)).mtimeMs }))
    .sort((a, b) => b.at - a.at);
  for (const old of sets.slice(CACHE_KEEP)) fs.rmSync(path.join(cacheDir, old.name), { recursive: true, force: true });
  return dir;
}

/** Every file of a site (its dot files left out) with a hash of its bytes: { '<path>': '<sha1>' }. */
export function siteHashes(outDir) {
  const hashes = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name.startsWith('.')) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) hashes[path.relative(outDir, p).split(path.sep).join('/')] = crypto.createHash('sha1').update(fs.readFileSync(p)).digest('hex');
    }
  };
  walk(outDir);
  return hashes;
}

/** What changed between two hash maps: { changed, added, removed }, each sorted. Pure. */
export function siteChanges(before, after) {
  const changed = [];
  const added = [];
  for (const [f, h] of Object.entries(after)) {
    if (!(f in before)) added.push(f);
    else if (before[f] !== h) changed.push(f);
  }
  const removed = Object.keys(before).filter((f) => !(f in after));
  return { changed: changed.sort(), added: added.sort(), removed: removed.sort() };
}
