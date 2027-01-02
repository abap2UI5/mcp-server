/*
 * capabilities — CAPABILITIES.md as a queryable, machine-readable index.
 *
 * CAPABILITIES.md is the hand-maintained source of truth (AGENTS.md §10 keeps
 * it honest: every entry names a proving port). This module parses its tables
 * ON EVERY QUERY, so there is no generated artifact that can drift — what the
 * agent sees is always exactly what the file says.
 *
 * Parsed shape per entry:
 *   { section, feature, status, statusText, how, evidence }
 * status: 'direct' | 'workaround' | 'needs-live-test' | 'not-expressible'
 * (the CAPABILITIES.md legend marks in that order).
 */
import fs from 'fs';
import path from 'path';
import { resolveSamplesControls } from './repos.mjs';
import { insideRoot } from './contain.mjs';
import { readCached } from './cache.mjs';
import { searchTerms, closestTo } from './query.mjs';

function capabilitiesFile() {
  const corpus = resolveSamplesControls();
  if (!corpus) throw new Error('samples-controls checkout not found — set SAMPLES_CONTROLS_HOME or clone it as a sibling (the capability map lives there)');
  const file = path.join(corpus, 'CAPABILITIES.md');
  // the checkout being there does not make the file there: an older revision,
  // a half-finished pull, a rename upstream. Name the file and the way out,
  // rather than letting a raw ENOENT reach the agent.
  if (!fs.existsSync(file)) {
    throw new Error(`the samples-controls checkout has no CAPABILITIES.md (looked in ${file}) — update it (git pull); the capability map lives there`);
  }
  // never through a link out of the checkout (lib/contain.mjs)
  return insideRoot(corpus, 'CAPABILITIES.md', 'the samples-controls checkout');
}

// status marks from the CAPABILITIES.md legend, built from code points so this
// source file stays 7-bit ASCII (repo convention for embedded/linted sources)
const MARK_DIRECT = String.fromCodePoint(0x2705); // white heavy check mark
const MARK_WORKAROUND = String.fromCodePoint(0x1f536); // large orange diamond
const MARK_LIVE_TEST = String.fromCodePoint(0x1f9ea); // test tube
const MARK_NO = String.fromCodePoint(0x274c); // cross mark

const STATUS_BY_MARK = [
  [MARK_DIRECT, 'direct'],
  [MARK_WORKAROUND, 'workaround'],
  [MARK_LIVE_TEST, 'needs-live-test'],
  [MARK_NO, 'not-expressible'],
];

function statusOf(cell) {
  for (const [mark, status] of STATUS_BY_MARK) {
    if (cell.includes(mark)) return status;
  }
  return null;
}

// split one markdown table row into cells; a \| escape inside a cell survives
const PIPE_TOKEN = '\u0001';
function cells(line) {
  return line
    .replace(/\\\|/g, PIPE_TOKEN)
    .split('|')
    .slice(1, -1)
    .map((c) => c.replaceAll(PIPE_TOKEN, '|').trim());
}

export function parseCapabilities(rawText = null) {
  // the file parse is mtime-cached (lib/cache.mjs): still re-read the moment
  // the checkout changes, one stat instead of a parse while it does not
  if (rawText === null) return readCached(capabilitiesFile(), (text) => parseEntries(text));
  return parseEntries(rawText);
}

function parseEntries(text) {
  const entries = [];
  let section = '';
  for (const line of text.split('\n')) {
    const h = line.match(/^##\s+(.*)/);
    if (h) {
      section = h[1].trim();
      continue;
    }
    if (!line.startsWith('|') || /^\|[\s:-]+\|/.test(line)) continue;
    const c = cells(line);
    if (c.length < 4 || c[0] === 'UI5 feature') continue;
    const status = statusOf(c[1]);
    if (!status) continue;
    entries.push({ section, feature: c[0], status, statusText: c[1], how: c[2], evidence: c[3] });
  }
  return entries;
}

const hay = (e) => `${e.section} ${e.feature} ${e.how} ${e.evidence}`.toLowerCase();

/** For a query with no match: the entries that carry the most of it
 *  (lib/query.mjs closestTo) - or null. */
export function closestCapabilities({ query, status } = {}) {
  const entries = parseCapabilities().filter((e) => !status || e.status === status);
  return closestTo({
    hays: entries.map(hay),
    terms: searchTerms(query, { controls: true }),
    search: (q) => searchCapabilities({ query: q, status }),
    // an entry is a paragraph: one word of it ("file" of "file upload") says nothing
    min: 2,
  });
}

export function searchCapabilities({ query, status, rawText = null } = {}) {
  let entries = parseCapabilities(rawText);
  if (status) entries = entries.filter((e) => e.status === status);
  if (query) {
    const terms = searchTerms(query, { controls: true });
    entries = entries.filter((e) => {
      const h = hay(e);
      return terms.every((t) => h.includes(t));
    });
  }
  return entries;
}

export function capabilitySummary() {
  const entries = parseCapabilities();
  const bySection = {};
  const byStatus = {};
  for (const e of entries) {
    bySection[e.section] = (bySection[e.section] || 0) + 1;
    byStatus[e.status] = (byStatus[e.status] || 0) + 1;
  }
  return { total: entries.length, bySection, byStatus };
}
