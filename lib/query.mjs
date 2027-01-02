/*
 * query - what a knowledge search looks for in the words it was asked with.
 *
 * Every search here AND-s its terms over committed prose, and a query is
 * typed the way a question is asked ("how do I show a popup?"), in the plural
 * ("popups") or pasted out of a class ("client->popup_destroy( )"). Split at
 * blanks and matched as they stood, one such word was enough to lose every
 * right answer: no sample says "how", a sample of the keyword `popup` does
 * not carry "popups", and no method is named `client->popup_destroy(`.
 *
 * Pure. lib/addons.mjs has a splitter of its own: it ranks on ANY term and
 * needs a harder stop list than a search that AND-s.
 */

/* Words that say a question is being asked and nothing about what. Short on
 * purpose: "show", "create", "open" can be what a page is about. */
const FILLER = new Set(['a', 'an', 'the', 'to', 'of', 'for', 'and', 'or', 'in', 'on', 'at', 'by', 'with', 'from', 'into',
  'is', 'are', 'it', 'its', 'my', 'me', 'i', 'we', 'you', 'how', 'do', 'does', 'can', 'could', 'should', 'what', 'which',
  'where', 'when', 'there', 'that', 'this', 'want', 'need',
  'use', 'using', 'build', 'make', 'abap2ui5']);

/* A plain plural as its singular - which every text with the plural contains
 * too, so this only widens. Words alone: the s of `get_params` is part of a
 * name; and not "press", "status", "analysis". */
const singular = (t) => (/^[a-z]{3,}s$/.test(t) && !/(?:ss|us|is)$/.test(t) ? t.slice(0, -1) : t);

/**
 * The lowercase terms of a query, without the filler (a query that is nothing
 * else keeps it), the receiver and parentheses of a pasted call, and the
 * quotes and punctuation around a word. `controls` also reads a UI5 module
 * path (sap/m/Dialog) as the control name the catalogues write (sap.m.Dialog).
 */
export function searchTerms(query, { controls = false } = {}) {
  const raw = String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const words = raw.join(' ')
    .replace(/(?:\bme->)?\b[a-z0-9_]*client(?:[-=]>|~)/g, '')
    .replace(/[()]/g, ' ')
    .split(' ')
    .map((w) => w.replace(/^["'`,;:!?-]+/, '').replace(/["'`,;:!?.]+$/, ''))
    .filter((w) => /[^=+#&|<>{}[\]/\\*.-]/.test(w))
    .map((w) => (controls && /^sap(?:\/[a-z0-9]+)+$/.test(w) ? w.replaceAll('/', '.') : w));
  const kept = words.filter((w) => !FILLER.has(w));
  const terms = kept.length ? kept : words;
  return terms.length ? [...new Set(terms.map(singular))] : raw;
}

/**
 * For a query no entry carries whole: the entries that carry the most of it,
 * best first, as `{ entries, absent }` - each entry with the `matchedTerms`
 * it was found by, and the terms no entry has at all. Null when nothing
 * carries any of them.
 *
 * `hays` are the (lowercase) texts of the entries, `search` the tool's own
 * search: it is asked for one set of terms after the other until `max` are
 * found, so within a set the order is the one a match has. A set with more
 * terms comes first, and of two with as many the one with the rarer terms -
 * "save data to database" is about saving before it is about data. `min` is
 * the fewest terms worth showing an entry for.
 */
export function closestTo({ hays, terms, search, max = 5, min = 1 }) {
  const counts = new Map(terms.map((t) => [t, 0]));
  const sets = new Map();
  for (const h of hays) {
    const has = terms.filter((t) => h.includes(t));
    for (const t of has) counts.set(t, counts.get(t) + 1);
    if (has.length >= min) sets.set(has.join(' '), has);
  }
  // less than one in total, so that it only decides between sets of one size
  const rarity = (has) => has.reduce((n, t) => n + 1 / (1 + counts.get(t)), 0) / (has.length + 1);
  const entries = new Map();
  for (const has of [...sets.values()].sort((a, b) => (b.length + rarity(b)) - (a.length + rarity(a)))) {
    for (const e of search(has.join(' '))) {
      const id = JSON.stringify(e.cls ?? e.path ?? e);
      if (entries.size < max && !entries.has(id)) entries.set(id, { matchedTerms: has, ...e });
    }
    if (entries.size >= max) break;
  }
  return entries.size ? { entries: [...entries.values()], absent: terms.filter((t) => !counts.get(t)) } : null;
}

/** What a tool says with such an answer: a sentence, and the entries under
 *  `closest` - never under the key a match is returned in. `what` names one
 *  entry ("sample"). */
export function closestAnswer(near, { what, query }) {
  return {
    hint: `no ${what} carries every term of "${query}" - \`closest\` are the ones that carry the most of it (\`matchedTerms\`)`
      + (near.absent.length ? `; no ${what} has ${near.absent.map((t) => `"${t}"`).join(', ')} at all - what is searched here is in English` : ''),
    closest: near.entries,
  };
}
