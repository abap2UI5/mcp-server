/*
 * test-data - plausible rows for the database tables of a project.
 *
 * An app that SELECTs from its own tables shows an empty screen everywhere
 * this server runs it: the local backend creates the tables of the sandbox
 * empty at every boot, a playground link carries no rows unless the folder
 * has them, and a static site starts from empty tables. The browser
 * playground already reads a table's rows from `<table>.tabu.json` beside
 * its `<table>.tabl.xml` - a JSON array of rows, one object per row, keyed
 * by field name, MANDT filled by the runtime when a row leaves it out (its
 * runtime: an unknown field or a value that does not fit the field is an
 * error naming the row). So that is the format here too, and the one place
 * the rows live (beside the table, or in a `data` folder beside the table's
 * folder - the playground reads both; test_data writes the second, so the
 * package folder abapGit pulls holds no test rows): test_data writes it from the table definitions, deploy_folder
 * carries it into the sandbox (as `<table>.tabl.rows.json`, a file of the
 * table that the transpiler's input filter does not read), the build inserts
 * the rows after it created the tables, and playground_link and build_static
 * take it with the folder.
 *
 * The values are made up from the field's type and its name - an ID is
 * numbered, an e-mail looks like one, a date is a date, a price has its
 * decimals, a field called STATUS takes a handful of states - deterministic
 * for a table, so two calls write the same rows and a diff shows only what
 * changed. A type that cannot be resolved here (a data element whose domain
 * is not in the folder and whose name says nothing) becomes text of the
 * field's length when the XML gives one, and is named in `notes`.
 *
 * Pure apart from the reads and writes of writeTestData.
 */
import fs from 'fs';
import path from 'path';
import { insideRoot, writeNoFollow } from './contain.mjs';

export const ROWS_DEFAULT = 12;
export const ROWS_MAX = 500;
/**
 * Where a table's rows are read from, in the browser playground's order: beside
 * the table (`<dir>/<table>.tabu.json`), then a `data` folder beside the table's
 * folder (`<dir>/../data/<table>.tabu.json`). The second is where test_data
 * writes: test rows are not an ABAP object, and a file in the package folder
 * would go to the system with the next abapGit pull. Pure.
 */
export function rowsCandidates(tablePath) {
  const dir = path.dirname(tablePath);
  const name = path.basename(tablePath).toLowerCase().replace(/\.tabl\.xml$/, '');
  return [path.join(dir, `${name}.tabu.json`), path.join(dir, '..', 'data', `${name}.tabu.json`)];
}

/* A rows file is refused when it - or the `data` folder - is a link out of
 * the project. The project is a checkout like any other, and the walks that
 * find its tables follow no link; but this file is found by NAME, not by the
 * walk, and its text goes into a playground link and the sandbox, while
 * test_data writes it. The package folder itself is the caller's and may be
 * a link, so each candidate is held to the folder it is named in. */
function containedRows(tablePath, file) {
  const dir = path.dirname(tablePath);
  const root = path.dirname(file) === path.normalize(dir) ? dir : path.join(dir, '..');
  // resolved first: a project reached through a link is no link out of it
  insideRoot(fs.realpathSync(root), path.relative(root, file), 'the project folder');
  return file;
}

/** The rows file a table has, or null. Throws for one that leaves the project through a symbolic link. */
export function rowsFileOf(tablePath) {
  const found = rowsCandidates(tablePath).find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
  return found ? containedRows(tablePath, found) : null;
}

/** The rows file of a table in the sandbox: a file of the TABL object, not transpiler input. */
export const SANDBOX_ROWS = (table) => `${table}.tabl.rows.json`;

const tag = (xml, name) => {
  const m = new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml);
  return m ? m[1].trim() : '';
};

/** A TABL's abapGit XML: { name, tabclass, fields: [{ name, key, rollname, datatype, leng, decimals }] }, or null. */
export function parseTable(xml) {
  const text = String(xml || '');
  const head = /<DD02V>([\s\S]*?)<\/DD02V>/.exec(text);
  if (!head) return null;
  const fields = [];
  for (const m of text.matchAll(/<DD03P>([\s\S]*?)<\/DD03P>/g)) {
    const f = m[1];
    const name = tag(f, 'FIELDNAME');
    // .INCLUDE / .APPEND rows name a structure, not a column
    if (!name || name.startsWith('.')) continue;
    fields.push({
      name: name.toUpperCase(),
      key: tag(f, 'KEYFLAG') === 'X',
      rollname: tag(f, 'ROLLNAME').toUpperCase(),
      datatype: tag(f, 'DATATYPE').toUpperCase(),
      leng: Number(tag(f, 'LENG')) || 0,
      decimals: Number(tag(f, 'DECIMALS')) || 0,
    });
  }
  return { name: tag(head[1], 'TABNAME').toLowerCase(), tabclass: tag(head[1], 'TABCLASS').toUpperCase(), fields };
}

/** A DTEL's abapGit XML: { name, datatype, leng, decimals, domain, label }, or null. */
export function parseDataElement(xml) {
  const m = /<DD04V>([\s\S]*?)<\/DD04V>/.exec(String(xml || ''));
  if (!m) return null;
  const d = m[1];
  return {
    name: tag(d, 'ROLLNAME').toUpperCase(),
    datatype: tag(d, 'DATATYPE').toUpperCase(),
    leng: Number(tag(d, 'LENG')) || 0,
    decimals: Number(tag(d, 'DECIMALS')) || 0,
    domain: tag(d, 'DOMNAME').toUpperCase(),
    label: tag(d, 'SCRTEXT_M') || tag(d, 'REPTEXT') || tag(d, 'DDTEXT'),
  };
}

/* Data elements and domains every system has, by what they hold. */
const KNOWN = {
  MANDT: { datatype: 'CLNT', leng: 3 },
  ABAP_BOOL: { datatype: 'CHAR', leng: 1 },
  ABAP_BOOLEAN: { datatype: 'CHAR', leng: 1 },
  BOOLE_D: { datatype: 'CHAR', leng: 1 },
  XFELD: { datatype: 'CHAR', leng: 1 },
  FLAG: { datatype: 'CHAR', leng: 1 },
  DATUM: { datatype: 'DATS', leng: 8 },
  DATS: { datatype: 'DATS', leng: 8 },
  SYDATUM: { datatype: 'DATS', leng: 8 },
  UZEIT: { datatype: 'TIMS', leng: 6 },
  SYUZEIT: { datatype: 'TIMS', leng: 6 },
  TIMESTAMP: { datatype: 'DEC', leng: 15 },
  TIMESTAMPL: { datatype: 'DEC', leng: 21, decimals: 7 },
  TZNTSTMPS: { datatype: 'DEC', leng: 15 },
  TZNTSTMPL: { datatype: 'DEC', leng: 21, decimals: 7 },
  WAERS: { datatype: 'CUKY', leng: 5 },
  WAERK: { datatype: 'CUKY', leng: 5 },
  MEINS: { datatype: 'UNIT', leng: 3 },
  LAND1: { datatype: 'CHAR', leng: 3 },
  SPRAS: { datatype: 'LANG', leng: 1 },
  STRING: { datatype: 'STRG', leng: 0 },
  XSTRING: { datatype: 'RSTR', leng: 0 },
  RAWSTRING: { datatype: 'RSTR', leng: 0 },
  SYSUUID_X16: { datatype: 'RAW', leng: 16 },
  SYSUUID_C32: { datatype: 'CHAR', leng: 32 },
  UNAME: { datatype: 'CHAR', leng: 12 },
  SYUNAME: { datatype: 'CHAR', leng: 12 },
  INT4: { datatype: 'INT4', leng: 10 },
  INT8: { datatype: 'INT8', leng: 19 },
};

/** A domain named after its type, the way systems name many: CHAR40, NUMC10, INT4, DEC15_2. */
function typeFromName(name) {
  const m = /^(CHAR|NUMC|DEC|INT|CURR|QUAN|RAW|STRG|STRING|DATS|TIMS)(\d*)(?:_(\d+))?$/.exec(name || '');
  if (!m) return null;
  const kind = m[1] === 'INT' ? (m[2] === '8' ? 'INT8' : 'INT4') : (m[1] === 'STRING' ? 'STRG' : m[1]);
  return { datatype: kind, leng: Number(m[2]) || (kind === 'DATS' ? 8 : kind === 'TIMS' ? 6 : 0), decimals: Number(m[3]) || 0 };
}

/** The type of a field: { datatype, leng, decimals, guessed }. `dtels` maps a data element's name to parseDataElement's answer. */
export function fieldType(field, dtels = new Map()) {
  if (field.datatype) return { datatype: field.datatype, leng: field.leng, decimals: field.decimals, guessed: false };
  const dtel = dtels.get(field.rollname);
  if (dtel) {
    if (dtel.datatype) return { datatype: dtel.datatype, leng: dtel.leng, decimals: dtel.decimals, guessed: false };
    const t = KNOWN[dtel.domain] || typeFromName(dtel.domain);
    if (t) return { decimals: 0, ...t, guessed: false };
  }
  const t = KNOWN[field.rollname] || typeFromName(field.rollname);
  if (t) return { decimals: 0, ...t, guessed: false };
  return { datatype: 'CHAR', leng: field.leng || 20, decimals: 0, guessed: true };
}

/* A small deterministic generator, so a table's rows are the same on every call. */
export function seeded(text) {
  let h = 2166136261;
  for (const c of String(text)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return () => {
    h = (h + 0x6D2B79F5) >>> 0;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS = {
  first: ['Anna', 'Ben', 'Clara', 'David', 'Elena', 'Felix', 'Greta', 'Hugo', 'Ines', 'Jonas', 'Karla', 'Lukas', 'Mia', 'Noah', 'Olga', 'Paul'],
  last: ['Schmidt', 'Meyer', 'Weber', 'Fischer', 'Wagner', 'Becker', 'Hoffmann', 'Koch', 'Richter', 'Klein', 'Wolf', 'Neumann'],
  city: ['Berlin', 'Hamburg', 'Munich', 'Cologne', 'Vienna', 'Zurich', 'Paris', 'Lyon', 'Madrid', 'Milan', 'London', 'Dublin', 'Boston', 'Toronto'],
  country: ['DE', 'AT', 'CH', 'FR', 'ES', 'IT', 'GB', 'IE', 'US', 'CA'],
  product: ['Notebook', 'Monitor', 'Keyboard', 'Mouse', 'Headset', 'Docking Station', 'Webcam', 'Printer', 'Router', 'Tablet', 'Desk Lamp', 'Office Chair'],
  category: ['Hardware', 'Accessories', 'Furniture', 'Software', 'Services'],
  status: ['NEW', 'OPEN', 'IN_PROCESS', 'DONE', 'CANCELLED'],
  company: ['Acme Corp', 'Globex', 'Initech', 'Umbrella', 'Stark Industries', 'Wayne Enterprises', 'Hooli', 'Vandelay'],
  street: ['Main Street', 'Station Road', 'Park Avenue', 'Mill Lane', 'Church Street', 'High Street'],
  word: ['alpha', 'beta', 'gamma', 'delta', 'review', 'draft', 'final', 'urgent', 'routine', 'follow-up'],
  currency: ['EUR', 'USD', 'CHF', 'GBP'],
  unit: ['PC', 'KG', 'L', 'M', 'H'],
};

const pick = (rnd, list) => list[Math.floor(rnd() * list.length)];
const fit = (s, leng) => (leng > 0 ? String(s).slice(0, leng) : String(s));
const pad = (n, len) => String(n).padStart(len, '0');

function dateOf(rnd) {
  const d = new Date(Date.UTC(2025, 0, 1) + Math.floor(rnd() * 730) * 86400000);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1, 2)}${pad(d.getUTCDate(), 2)}`;
}

/* A character key: letters of the field's name and the row's number. The number
 * is what makes it one, so a short field (BUKRS, WERKS: four characters) keeps
 * its digits and gives up the letters - cut at the end, every row had the key
 * "BUK0" and the table got one row. */
function shortKey(letters, n, leng) {
  const digits = leng > 0 ? Math.min(4, leng) : 4;
  return `${letters.slice(0, leng > 0 ? leng - digits : letters.length)}${pad(n, digits)}`;
}

/** One plausible value for a field of a type, row `i` (0-based) of a table. */
export function plausibleValue(field, type, i, rnd) {
  const name = field.name;
  const { datatype, leng, decimals } = type;
  const has = (re) => re.test(name);
  switch (datatype) {
    case 'CLNT': return undefined; // MANDT: the runtime fills the client
    case 'INT1': case 'INT2': case 'INT4': case 'INT8':
      if (field.key) return datatype === 'INT1' ? (i % 255) + 1 : i + 1;
      if (has(/QUAN|QTY|COUNT|AMOUNT|STOCK|NUMBER|MENGE/)) return 1 + Math.floor(rnd() * 200);
      if (has(/AGE/)) return 18 + Math.floor(rnd() * 50);
      if (has(/PRIO/)) return 1 + Math.floor(rnd() * 5);
      return Math.floor(rnd() * (datatype === 'INT1' ? 256 : 1000));
    case 'DEC': case 'CURR': case 'QUAN': case 'FLTP': case 'D16D': case 'D34D': {
      if ((has(/TIMESTAMP|TSTMP|_AT$|CHANGED|CREATED/) || /TIMESTAMP|TSTMP/.test(field.rollname)) && leng >= 15) return Number(`${dateOf(rnd)}${pad(Math.floor(rnd() * 24), 2)}${pad(Math.floor(rnd() * 60), 2)}00`);
      const usual = datatype === 'QUAN' || has(/QUAN|QTY|MENGE/) ? 500 : has(/PRICE|PREIS|AMOUNT|NETWR|VALUE|COST|TOTAL|SALARY/) || datatype === 'CURR' ? 2000 : 100;
      /* No more digits before the point than the field has: a rating of DEC 3,2
       * filled with 63.94 is stored by SQLite and dumps every SELECT that reads
       * it (CX_SY_CONVERSION_OVERFLOW). */
      const whole = leng > 0 && datatype !== 'FLTP' ? leng - (decimals || 0) : Infinity;
      const v = whole <= 0 ? rnd() * 0.9 : 1 + rnd() * Math.min(usual, 10 ** whole - 2);
      return Number(v.toFixed(datatype === 'FLTP' ? 2 : Math.min(decimals || 0, 3)));
    }
    // slice: row 10 of a one-digit number is "0", not "10" - the 11th repeats a key and is left out
    case 'NUMC': return field.key ? pad(i + 1, leng || 4).slice(-(leng || 4)) : pad(Math.floor(rnd() * 10 ** Math.min(leng || 4, 9)), leng || 4);
    case 'DATS': case 'DATN': return dateOf(rnd);
    case 'TIMS': case 'TIMN': return `${pad(8 + Math.floor(rnd() * 10), 2)}${pad(Math.floor(rnd() * 60), 2)}00`;
    case 'CUKY': return pick(rnd, WORDS.currency);
    case 'UNIT': return pick(rnd, WORDS.unit);
    case 'LANG': return 'E';
    // a byte string is hexadecimal as RAW is - of 16 bytes, as it has no length of its own
    case 'RAW': case 'LRAW': case 'RSTR': return Array.from({ length: datatype === 'RSTR' ? 16 : Math.max(1, leng) }, () => pad(Math.floor(rnd() * 256).toString(16), 2)).join('').toUpperCase();
    default: break;
  }
  // CHAR, SSTR, STRG and whatever else is text
  if (leng === 1) return has(/ACTIVE|FLAG|IS_|DONE|DELETED|BLOCKED|^X/) || /BOOL|FLAG/.test(field.rollname) ? (rnd() < 0.6 ? 'X' : '') : pick(rnd, ['A', 'B', 'C']);
  let v;
  if (field.key && !has(/NAME|TEXT|DESCR/)) v = has(/UUID|GUID/) ? `${pad(i + 1, 8)}-0000-4000-8000-${pad(i + 1, 12)}` : shortKey(name.replace(/_?(ID|KEY|NO|NR)$/, '').slice(0, 3) || 'K', i + 1, leng);
  else if (has(/MAIL/)) v = `${pick(rnd, WORDS.first).toLowerCase()}.${pick(rnd, WORDS.last).toLowerCase()}@example.com`;
  else if (has(/FIRST/)) v = pick(rnd, WORDS.first);
  else if (has(/LAST|SURNAME|FAMILY/)) v = pick(rnd, WORDS.last);
  else if (has(/CUSTOMER|PARTNER|PERSON|EMPLOYEE|USER|OWNER|AUTHOR|CONTACT|^NAME$|FULLNAME/)) v = `${pick(rnd, WORDS.first)} ${pick(rnd, WORDS.last)}`;
  else if (has(/COMPANY|VENDOR|SUPPLIER|FIRM/)) v = pick(rnd, WORDS.company);
  else if (has(/CITY|TOWN|ORT/)) v = pick(rnd, WORDS.city);
  else if (has(/COUNTRY|LAND/)) v = pick(rnd, WORDS.country);
  else if (has(/STREET|ADDRESS/)) v = `${pick(rnd, WORDS.street)} ${1 + Math.floor(rnd() * 120)}`;
  else if (has(/PHONE|TEL|MOBILE/)) v = `+49 30 ${pad(Math.floor(rnd() * 1e7), 7)}`;
  else if (has(/PRODUCT|MATERIAL|ARTICLE|ITEM/)) v = pick(rnd, WORDS.product);
  else if (has(/CATEG|GROUP|TYPE|KIND|CLASS/)) v = pick(rnd, WORDS.category);
  else if (has(/STATUS|STATE/)) v = pick(rnd, WORDS.status);
  else if (has(/CURR|WAERS/)) v = pick(rnd, WORDS.currency);
  else if (has(/UNIT|UOM|MEINS/)) v = pick(rnd, WORDS.unit);
  else if (has(/DATE|DATUM/)) v = dateOf(rnd);
  else if (has(/TITLE|SUBJECT/)) v = `${pick(rnd, ['Check', 'Order', 'Review', 'Update', 'Plan'])} ${pick(rnd, WORDS.product).toLowerCase()}`;
  else if (has(/TEXT|DESCR|NOTE|COMMENT|REMARK|BEZ|NAME/)) v = `${pick(rnd, WORDS.product)} - ${pick(rnd, WORDS.word)}`;
  else v = `${pick(rnd, WORDS.word)} ${i + 1}`;
  return fit(v, leng);
}

/**
 * The rows of a table: { rows, notes }. `table` is parseTable's answer,
 * `count` how many rows, `dtels` the data elements of the folder.
 */
export function generateRows(table, { count = ROWS_DEFAULT, dtels = new Map() } = {}) {
  const n = Math.max(1, Math.min(ROWS_MAX, Math.floor(Number(count) || ROWS_DEFAULT)));
  const rnd = seeded(table.name);
  const notes = [];
  const types = table.fields.map((f) => {
    const t = fieldType(f, dtels);
    if (t.guessed) notes.push(`${table.name}-${f.name.toLowerCase()}: type of ${f.rollname || 'the field'} not found here - filled as text of ${t.leng}`);
    return t;
  });
  const rows = [];
  const keys = new Set();
  for (let i = 0; rows.length < n && i < n * 4; i += 1) {
    const row = {};
    table.fields.forEach((f, k) => {
      const v = plausibleValue(f, types[k], i, rnd);
      if (v !== undefined) row[f.name] = v;
    });
    const key = JSON.stringify(table.fields.filter((f) => f.key && f.name in row).map((f) => row[f.name]));
    if (keys.has(key)) continue; // a key twice is a duplicate-key insert
    keys.add(key);
    rows.push(row);
  }
  if (rows.length < n) notes.push(`${table.name}: ${rows.length} rows, not ${n} - its key takes no more distinct values`);
  return { rows, notes };
}

/** The table definitions of a folder (recursively): { tables: [{ name, file, table }], dtels: Map }. */
export function tablesOfFolder(dir) {
  const root = path.resolve(String(dir || ''));
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new Error(`no folder ${root} - pass the project folder (e.g. src)`);
  const tables = [];
  const dtels = new Map();
  const walk = (d, depth) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        if (depth < 8 && e.name !== 'node_modules' && !e.name.startsWith('.')) walk(p, depth + 1);
        continue;
      }
      const lower = e.name.toLowerCase();
      if (lower.endsWith('.tabl.xml')) {
        const table = parseTable(fs.readFileSync(p, 'utf8'));
        if (table) tables.push({ name: table.name || lower.replace(/\.tabl\.xml$/, ''), file: p, table });
      } else if (lower.endsWith('.dtel.xml')) {
        const dtel = parseDataElement(fs.readFileSync(p, 'utf8'));
        if (dtel) dtels.set(dtel.name, dtel);
      }
    }
  };
  walk(root, 0);
  tables.sort((a, b) => a.name.localeCompare(b.name));
  return { root, tables, dtels };
}

/**
 * test_data: write `data/<table>.tabu.json` - in a `data` folder beside the
 * folder of every transparent table (or the one `table` names), outside the
 * package abapGit pulls. An existing rows file (there, or beside the table) is
 * kept unless `overwrite` - it may be the developer's own; overwritten where it
 * is. Answers what was written, paths relative to the folder (`../data/...`).
 */
export function writeTestData({ dir, table = null, rows = ROWS_DEFAULT, overwrite = false } = {}) {
  const { root, tables, dtels } = tablesOfFolder(dir);
  const want = table ? String(table).toLowerCase() : null;
  const chosen = tables.filter((t) => !want || t.name === want);
  if (want && !chosen.length) throw new Error(`no table ${want} under ${root} (found: ${tables.map((t) => t.name).join(', ') || 'none'})`);
  const written = [];
  const kept = [];
  const skipped = [];
  const notes = [];
  for (const t of chosen) {
    if (t.table.tabclass !== 'TRANSP') {
      skipped.push(`${t.name} (${t.table.tabclass || 'no TABCLASS'} - a structure has no rows)`);
      continue;
    }
    const existing = rowsFileOf(t.file);
    if (existing && !overwrite) {
      kept.push(path.relative(root, existing));
      continue;
    }
    // over an existing file where it is; a new one in the data folder beside the table's folder
    const out = containedRows(t.file, existing || rowsCandidates(t.file)[1]);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const gen = generateRows(t.table, { count: rows, dtels });
    writeNoFollow(out, `${JSON.stringify(gen.rows, null, 2)}\n`);
    notes.push(...gen.notes);
    written.push({ table: t.name, file: path.relative(root, out), rows: gen.rows.length, sample: gen.rows.slice(0, 2) });
  }
  return { root, written, kept, skipped, notes };
}

/* ---- the rows at boot ---- */

/** The columns of a CREATE TABLE statement, lower case, in order, each with its SQL type. Pure. */
function columnTypes(createSql) {
  const body = /\(([\s\S]*)\)\s*;?\s*$/.exec(String(createSql || ''));
  if (!body) return new Map();
  // a column is a name followed by its type; PRIMARY KEY('a','b') names columns without one
  return new Map([...body[1].matchAll(/(?:^|,)\s*'([a-z0-9_/]+)'\s+([A-Za-z]+(?:\([\d,\s]*\))?)/gi)].map((m) => [m[1].toLowerCase(), m[2]]));
}

/** The columns of a CREATE TABLE statement, lower case, in order. Pure. */
export const columnsOf = (createSql) => [...columnTypes(createSql).keys()];

/** The client column of a table's abapGit XML, lower case: its first field when
 *  that is one (MANDT in most tables, CLIENT or another name in many), else
 *  null. Pure. */
export function clientColumn(xml) {
  const first = (parseTable(xml) || { fields: [] }).fields[0];
  return first && fieldType(first).datatype === 'CLNT' ? first.name.toLowerCase() : null;
}

const sqlLiteral = (v) => {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'boolean') return v ? '\'X\'' : '\'\'';
  return `'${String(v).replace(/'/g, '\'\'')}'`;
};

/* What does not fit the column of a type, in words, or null. SQLite takes any
 * value for any column, so the row went in and the app paid for it: a date
 * written 2026-01-02 was read back as "2026-01-", a number with too many
 * digits dumped every SELECT on the table - far from the row that did it. */
function misfit(type, v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'object') return 'takes one value, not an object or a list';
  const shown = JSON.stringify(v).slice(0, 60);
  const chars = /^NCHAR\((\d+)\)/i.exec(type);
  if (chars) {
    const text = typeof v === 'boolean' ? '' : String(v).trimEnd();
    return text.length > Number(chars[1]) ? `takes ${chars[1]} character(s), not the ${text.length} of ${shown}` : null;
  }
  if (!/^(?:DECIMAL|INT|INTEGER|REAL)\b/i.test(type) || v === '') return null;
  const n = typeof v === 'boolean' || !String(v).trim() ? NaN : Number(v);
  if (!Number.isFinite(n)) return `takes a number, not ${shown}`;
  const packed = /^DECIMAL\((\d+),\s*(\d+)\)/i.exec(type);
  const whole = packed ? Number(packed[1]) - Number(packed[2]) : Infinity;
  return Math.abs(n) >= 10 ** whole ? `takes ${whole} digit(s) before the decimal point, not ${shown}` : null;
}

/**
 * The INSERT statements of a table's rows, given its CREATE TABLE. A row
 * that names a field the table does not have, or a value that does not fit
 * its field, is an error naming the row, as in the playground. A client
 * column (`client`, its name in lower case) a row leaves out gets
 * `MANDT_PLACEHOLDER`, which the boot code replaces with the runtime's
 * client. Pure.
 */
export const MANDT_PLACEHOLDER = '__A2UI5_MANDT__';
export function insertStatements(table, createSql, rows, { client = 'mandt' } = {}) {
  if (!Array.isArray(rows)) throw new Error(`${table}.tabu.json is not a JSON array of rows`);
  const types = columnTypes(createSql);
  const columns = [...types.keys()];
  const out = [];
  rows.forEach((row, n) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error(`${table}.tabu.json, row ${n + 1}: not an object`);
    const names = [];
    const values = [];
    for (const [k, v] of Object.entries(row)) {
      const c = k.toLowerCase();
      if (!columns.includes(c)) throw new Error(`${table}.tabu.json, row ${n + 1}: ${table.toUpperCase()} has no field ${k}`);
      const wrong = misfit(types.get(c), v);
      if (wrong) throw new Error(`${table}.tabu.json, row ${n + 1}: ${k.toUpperCase()} ${wrong}`);
      names.push(c);
      values.push(sqlLiteral(v));
    }
    if (columns.includes(client) && !names.includes(client)) {
      names.push(client);
      values.push(`'${MANDT_PLACEHOLDER}'`);
    }
    if (!names.length) return;
    out.push(`INSERT INTO '${table}' (${names.map((c) => `'${c}'`).join(', ')}) VALUES (${values.join(', ')})`);
  });
  return out;
}

/** The rows files of a sandbox for its tables: { table: rows } of the ones that have one. Throws on JSON that is not. */
export function sandboxRows(inputDir, tables) {
  const out = {};
  for (const t of tables) {
    const file = path.join(inputDir, SANDBOX_ROWS(t));
    if (!fs.existsSync(file)) continue;
    let rows;
    try {
      const text = fs.readFileSync(file, 'utf8');
      rows = JSON.parse(text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text);
    } catch (e) {
      throw new Error(`${t}.tabu.json is no JSON: ${e.message}`);
    }
    out[t] = rows;
  }
  return out;
}

/** The boot code that inserts the statements, the client filled in at run time. Pure. */
export function seedSource(statements, { what = 'the sandbox' } = {}) {
  if (!statements.length) return [];
  return [
    `// the rows of ${what}'s tables (<table>.tabu.json, written by test_data or by hand) - inserted at`,
    `// every boot, after the tables were created`,
    `{`,
    `  const seedDb = globalThis.abap && globalThis.abap.context && globalThis.abap.context.databaseConnections`,
    `    ? globalThis.abap.context.databaseConnections["DEFAULT"] : undefined;`,
    `  let mandt = "000";`,
    `  try { mandt = String(globalThis.abap.builtin.sy.get().mandt.get()); } catch { /* the default client */ }`,
    `  if (seedDb) await seedDb.execute(${JSON.stringify(statements)}.map((q) => q.split("${MANDT_PLACEHOLDER}").join(mandt.replace(/'/g, "''"))));`,
    `}`,
    ``,
  ];
}
