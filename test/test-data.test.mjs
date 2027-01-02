// test_data (lib/test-data.mjs) and how the rows reach the local backend:
// deploy_folder carries <table>.tabu.json as a file of the table, the build
// turns it into INSERTs after the CREATE TABLE. Sibling-free.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  parseTable, parseDataElement, fieldType, generateRows, writeTestData, columnsOf, clientColumn, insertStatements,
  sandboxRows, seedSource, MANDT_PLACEHOLDER, SANDBOX_ROWS, plausibleValue, seeded,
} from '../lib/test-data.mjs';
import { folderObjects } from '../lib/deploy.mjs';
import { filesOfFolder } from '../lib/playground-link.mjs';
import { appsInitSource, appsBootSource, seedStatements } from '../lib/npm-backend.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(HERE, 'fixtures', 'table-app', 'src');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'a2ui5-test-data-'));

const field = (name, xml) => `<DD03P>\n<FIELDNAME>${name}</FIELDNAME>\n${xml}\n</DD03P>`;
const tabl = (name, fields, tabclass = 'TRANSP') => `<abapGit><asx:abap><asx:values><DD02V><TABNAME>${name.toUpperCase()}</TABNAME>`
  + `<TABCLASS>${tabclass}</TABCLASS></DD02V><DD03P_TABLE>${fields.join('\n')}</DD03P_TABLE></asx:values></asx:abap></abapGit>`;

test('parseTable / parseDataElement: the fields of the fixture table and its data element', () => {
  const t = parseTable(fs.readFileSync(path.join(FIXTURE, 'zmcp_note.tabl.xml'), 'utf8'));
  assert.equal(t.name, 'zmcp_note');
  assert.equal(t.tabclass, 'TRANSP');
  assert.deepEqual(t.fields.map((f) => [f.name, f.key, f.rollname, f.datatype, f.leng]),
    [['MANDT', true, 'MANDT', '', 0], ['ID', true, '', 'CHAR', 10], ['TEXT', false, 'ZMCP_NOTE_TEXT', '', 0]]);
  const d = parseDataElement(fs.readFileSync(path.join(FIXTURE, 'zmcp_note_text.dtel.xml'), 'utf8'));
  assert.equal(d.name, 'ZMCP_NOTE_TEXT');
  assert.equal(d.domain, 'CHAR40');
  assert.equal(parseTable('<nothing/>'), null);
  // an .INCLUDE row is a structure, not a column
  assert.deepEqual(parseTable(tabl('zt', [field('.INCLUDE', '<ROLLNAME>ZS</ROLLNAME>'), field('A', '<DATATYPE>CHAR</DATATYPE><LENG>000005</LENG>')])).fields.map((f) => f.name), ['A']);
});

test('fieldType: the field\'s own type, the data element, a domain named after its type, the known ones, else text', () => {
  const dtels = new Map([['ZMCP_NOTE_TEXT', { datatype: '', domain: 'CHAR40' }], ['ZPRICE', { datatype: 'CURR', leng: 15, decimals: 2 }]]);
  assert.deepEqual(fieldType({ datatype: 'NUMC', leng: 8, decimals: 0 }), { datatype: 'NUMC', leng: 8, decimals: 0, guessed: false });
  assert.deepEqual(fieldType({ rollname: 'ZMCP_NOTE_TEXT' }, dtels), { datatype: 'CHAR', leng: 40, decimals: 0, guessed: false });
  assert.deepEqual(fieldType({ rollname: 'ZPRICE' }, dtels), { datatype: 'CURR', leng: 15, decimals: 2, guessed: false });
  assert.equal(fieldType({ rollname: 'MANDT' }).datatype, 'CLNT');
  assert.equal(fieldType({ rollname: 'DATS' }).datatype, 'DATS');
  assert.deepEqual(fieldType({ rollname: 'ZUNKNOWN', leng: 0 }), { datatype: 'CHAR', leng: 20, decimals: 0, guessed: true });
});

test('plausibleValue: by type and by name, within the field\'s length', () => {
  const rnd = seeded('x');
  const v = (name, type, extra = {}) => plausibleValue({ name, key: false, rollname: '', ...extra }, { decimals: 0, ...type }, 0, rnd);
  assert.match(v('EMAIL', { datatype: 'CHAR', leng: 60 }), /^[a-z]+\.[a-z]+@example\.com$/);
  assert.match(v('CREATED_ON', { datatype: 'DATS', leng: 8 }), /^20(25|26)\d{4}$/);
  assert.match(String(v('PRICE', { datatype: 'CURR', leng: 15, decimals: 2 })), /^\d+(\.\d{1,2})?$/);
  assert.ok(Number.isInteger(v('QUANTITY', { datatype: 'INT4', leng: 10 })));
  assert.equal(v('MANDT', { datatype: 'CLNT', leng: 3 }), undefined, 'the runtime fills the client');
  assert.ok(v('CITY', { datatype: 'CHAR', leng: 4 }).length <= 4);
  assert.match(v('ACTIVE', { datatype: 'CHAR', leng: 1 }), /^(X|)$/);
  assert.equal(plausibleValue({ name: 'ID', key: true }, { datatype: 'NUMC', leng: 6 }, 4, rnd), '000005');
});

test('plausibleValue: no value its field cannot hold - a decimal too long dumps every SELECT on the table', () => {
  const rnd = seeded('fits');
  const all = (name, type, extra = {}) => Array.from({ length: 300 }, (_, i) => plausibleValue({ name, key: false, rollname: '', ...extra }, { decimals: 0, ...type }, i, rnd));
  assert.ok(all('RATING', { datatype: 'DEC', leng: 2, decimals: 1 }).every((v) => v >= 0 && v < 10), 'DEC 2,1 is at most 9.9');
  assert.ok(all('PRICE', { datatype: 'CURR', leng: 5, decimals: 2 }).every((v) => v < 1000));
  assert.ok(all('SHARE', { datatype: 'DEC', leng: 3, decimals: 3 }).every((v) => v < 1));
  assert.ok(all('RATIO', { datatype: 'FLTP', leng: 16, decimals: 16 }).some((v) => v > 1), 'a float\'s decimals are no digits taken away');
  assert.ok(all('LEVEL', { datatype: 'INT1', leng: 3 }).every((v) => v <= 255));
  assert.ok(all('CONTENT', { datatype: 'RSTR', leng: 0 }).every((v) => /^[0-9A-F]{32}$/.test(v)), 'a byte string is hexadecimal');
  assert.ok(all('POS', { datatype: 'NUMC', leng: 1 }, { key: true }).every((v) => v.length === 1));
  assert.match(String(all('LAST_RUN', { datatype: 'DEC', leng: 15 }, { rollname: 'TIMESTAMP' })[0]), /^20(25|26)\d{10}$/);
  assert.equal(fieldType({ rollname: 'XSTRING' }).datatype, 'RSTR');
});

test('generateRows: a short character key keeps its number, so a table keyed by BUKRS has more than one row', () => {
  for (const [leng, first] of [[4, '0001'], [6, 'BU0001'], [10, 'BUK0001'], [3, '001']]) {
    const t = parseTable(tabl('zkeys', [field('BUKRS', `<KEYFLAG>X</KEYFLAG><DATATYPE>CHAR</DATATYPE><LENG>${leng}</LENG>`)]));
    const { rows, notes } = generateRows(t, { count: 12 });
    assert.equal(rows.length, 12, `CHAR${leng}`);
    assert.equal(rows[0].BUKRS, first);
    assert.deepEqual(notes, []);
  }
});

test('generateRows: as many rows as asked, unique keys, the same on every call, guessed types named', () => {
  const t = parseTable(tabl('zorders', [
    field('MANDT', '<KEYFLAG>X</KEYFLAG><ROLLNAME>MANDT</ROLLNAME>'),
    field('ORDER_ID', '<KEYFLAG>X</KEYFLAG><DATATYPE>NUMC</DATATYPE><LENG>000008</LENG>'),
    field('CUSTOMER', '<DATATYPE>CHAR</DATATYPE><LENG>000040</LENG>'),
    field('AMOUNT', '<DATATYPE>CURR</DATATYPE><LENG>000015</LENG><DECIMALS>000002</DECIMALS>'),
    field('STATUS', '<ROLLNAME>ZSTATUS_UNKNOWN</ROLLNAME>'),
  ]));
  const a = generateRows(t, { count: 30 });
  assert.equal(a.rows.length, 30);
  assert.equal(new Set(a.rows.map((r) => r.ORDER_ID)).size, 30);
  assert.ok(a.rows.every((r) => !('MANDT' in r)));
  assert.deepEqual(generateRows(t, { count: 30 }).rows, a.rows, 'deterministic');
  assert.match(a.notes.join('\n'), /zorders-status: type of ZSTATUS_UNKNOWN not found/);
  assert.equal(generateRows(t, { count: 100000 }).rows.length, 500, 'capped');
  // a key of one character takes few values: fewer rows, and said so
  const tiny = parseTable(tabl('ztiny', [field('K', '<KEYFLAG>X</KEYFLAG><DATATYPE>CHAR</DATATYPE><LENG>000001</LENG>')]));
  const few = generateRows(tiny, { count: 20 });
  assert.ok(few.rows.length < 20);
  assert.match(few.notes.join(''), /key takes no more distinct values/);
});

test('writeTestData: beside each transparent table, an existing file kept, structures skipped', () => {
  const dir = tmp();
  fs.cpSync(FIXTURE, path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'zmcp_s.tabl.xml'), tabl('zmcp_s', [field('A', '<DATATYPE>CHAR</DATATYPE><LENG>000002</LENG>')], 'INTTAB'));
  const first = writeTestData({ dir: path.join(dir, 'src'), rows: 5 });
  // in the data folder beside src - not in the package abapGit pulls
  assert.deepEqual(first.written.map((w) => [w.table, w.file, w.rows]), [['zmcp_note', path.join('..', 'data', 'zmcp_note.tabu.json'), 5]]);
  assert.ok(!fs.existsSync(path.join(dir, 'src', 'zmcp_note.tabu.json')));
  assert.match(first.skipped.join(), /zmcp_s \(INTTAB/);
  const rows = JSON.parse(fs.readFileSync(path.join(dir, 'data', 'zmcp_note.tabu.json'), 'utf8'));
  assert.equal(rows.length, 5);
  assert.ok(rows.every((r) => typeof r.ID === 'string' && r.ID.length <= 10 && typeof r.TEXT === 'string' && r.TEXT.length <= 40));
  const again = writeTestData({ dir: path.join(dir, 'src') });
  assert.deepEqual(again.written, []);
  assert.deepEqual(again.kept, [path.join('..', 'data', 'zmcp_note.tabu.json')]);
  assert.equal(writeTestData({ dir: path.join(dir, 'src'), overwrite: true, rows: 3 }).written[0].rows, 3);
  // a rows file the developer keeps beside the table wins, and is the one overwritten
  fs.writeFileSync(path.join(dir, 'src', 'zmcp_note.tabu.json'), '[]');
  assert.deepEqual(writeTestData({ dir: path.join(dir, 'src') }).kept, ['zmcp_note.tabu.json']);
  assert.equal(writeTestData({ dir: path.join(dir, 'src'), overwrite: true, rows: 2 }).written[0].file, 'zmcp_note.tabu.json');
  assert.throws(() => writeTestData({ dir: path.join(dir, 'src'), table: 'zmissing' }), /no table zmissing .*found: zmcp_note, zmcp_s/);
  assert.throws(() => writeTestData({ dir: path.join(dir, 'nope') }), /no folder/);
  fs.rmSync(dir, { recursive: true, force: true });
});

const CREATE = "CREATE TABLE 'zmcp_note' ('mandt' NCHAR(3) COLLATE RTRIM, 'id' NCHAR(10) COLLATE RTRIM, 'text' NCHAR(40) COLLATE RTRIM, PRIMARY KEY('mandt','id'))";

test('columnsOf / insertStatements: the columns of the CREATE TABLE, the client filled at boot, quotes escaped', () => {
  assert.deepEqual(columnsOf(CREATE), ['mandt', 'id', 'text']);
  const q = insertStatements('zmcp_note', CREATE, [{ ID: 'N1', text: 'it\'s here' }, { MANDT: '100', ID: 'N2', TEXT: 7 }]);
  assert.deepEqual(q, [
    `INSERT INTO 'zmcp_note' ('id', 'text', 'mandt') VALUES ('N1', 'it''s here', '${MANDT_PLACEHOLDER}')`,
    "INSERT INTO 'zmcp_note' ('mandt', 'id', 'text') VALUES ('100', 'N2', 7)",
  ]);
  assert.throws(() => insertStatements('zmcp_note', CREATE, [{ ID: 'N1' }, { NOPE: 1 }]), /zmcp_note\.tabu\.json, row 2: ZMCP_NOTE has no field NOPE/);
  assert.throws(() => insertStatements('zmcp_note', CREATE, { ID: 1 }), /not a JSON array/);
  assert.throws(() => insertStatements('zmcp_note', CREATE, [[1]]), /row 1: not an object/);
});

test('insertStatements: a value that does not fit its field is an error naming row and field', () => {
  const create = "CREATE TABLE 'zt' ('client' NCHAR(3) COLLATE RTRIM, 'd' NCHAR(8), 'p' DECIMAL(3,2), 'n' INT, 'txt' TEXT COLLATE RTRIM, PRIMARY KEY('client','d'))";
  const one = (row) => insertStatements('zt', create, [{ D: '20260102' }, row], { client: 'client' });
  assert.throws(() => one({ D: '2026-01-02' }), /zt\.tabu\.json, row 2: D takes 8 character\(s\), not the 10 of "2026-01-02"/);
  assert.throws(() => one({ P: 39.1 }), /row 2: P takes 1 digit\(s\) before the decimal point, not 39\.1/);
  assert.throws(() => one({ N: 'many' }), /row 2: N takes a number, not "many"/);
  assert.throws(() => one({ TXT: { a: 1 } }), /row 2: TXT takes one value, not an object/);
  assert.deepEqual(one({ D: '20260103  ', P: '-9.99', N: '', TXT: 'x'.repeat(50) }).length, 2, 'what fits goes in');
  assert.equal(one({ D: null, P: null, N: 7 })[0], `INSERT INTO 'zt' ('d', 'client') VALUES ('20260102', '${MANDT_PLACEHOLDER}')`, 'the client under its own name');
});

test('the client column is the first field of its type, whatever its name', () => {
  assert.equal(clientColumn(tabl('zt', [field('CLIENT', '<KEYFLAG>X</KEYFLAG><ROLLNAME>MANDT</ROLLNAME>'), field('ID', '<DATATYPE>CHAR</DATATYPE><LENG>4</LENG>')])), 'client');
  assert.equal(clientColumn(tabl('zt', [field('RCLNT', '<KEYFLAG>X</KEYFLAG><DATATYPE>CLNT</DATATYPE><LENG>3</LENG>')])), 'rclnt');
  assert.equal(clientColumn(tabl('zt', [field('ID', '<DATATYPE>CHAR</DATATYPE><LENG>4</LENG>')])), null);
  assert.equal(clientColumn('no xml'), null);
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'zt.tabl.xml'), tabl('zt', [field('CLIENT', '<KEYFLAG>X</KEYFLAG><ROLLNAME>MANDT</ROLLNAME>'), field('ID', '<DATATYPE>CHAR</DATATYPE><LENG>4</LENG>')]));
  fs.writeFileSync(path.join(dir, 'zt.tabl.rows.json'), '[{"ID":"A"}]');
  assert.deepEqual(seedStatements(dir, ['zt'], ["CREATE TABLE 'zt' ('client' NCHAR(3), 'id' NCHAR(4), PRIMARY KEY('client','id'))"]),
    [`INSERT INTO 'zt' ('id', 'client') VALUES ('A', '${MANDT_PLACEHOLDER}')`]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('folderObjects: <table>.tabu.json is a file of the table, as <table>.tabl.rows.json - and nothing without its table', () => {
  const dir = tmp();
  fs.cpSync(FIXTURE, dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'zmcp_note.tabu.json'), '[]');
  fs.writeFileSync(path.join(dir, 'zorphan.tabu.json'), '[]');
  const { objects, skipped } = folderObjects(dir);
  const t = objects.find((o) => o.name === 'zmcp_note' && o.type === 'tabl');
  assert.deepEqual(t.files.map((f) => f.name).sort(), ['zmcp_note.tabl.rows.json', 'zmcp_note.tabl.xml']);
  // the rows in a data folder beside the project folder count too
  const proj = tmp();
  fs.cpSync(FIXTURE, path.join(proj, 'src'), { recursive: true });
  fs.mkdirSync(path.join(proj, 'data'));
  fs.writeFileSync(path.join(proj, 'data', 'zmcp_note.tabu.json'), '[{"ID":"A"}]');
  const t2 = folderObjects(path.join(proj, 'src')).objects.find((o) => o.name === 'zmcp_note' && o.type === 'tabl');
  assert.deepEqual(t2.files.map((f) => [f.name, path.relative(proj, f.path)]).sort(),
    [['zmcp_note.tabl.rows.json', path.join('data', 'zmcp_note.tabu.json')], ['zmcp_note.tabl.xml', path.join('src', 'zmcp_note.tabl.xml')]]);
  const link = filesOfFolder(path.join(proj, 'src'));
  assert.deepEqual(link.files.find((f) => f.name === 'zmcp_note.tabu.json'), { name: 'zmcp_note.tabu.json', source: '[{"ID":"A"}]' });
  fs.rmSync(proj, { recursive: true, force: true });
  assert.equal(SANDBOX_ROWS('zmcp_note'), 'zmcp_note.tabl.rows.json');
  assert.ok(!objects.some((o) => o.name === 'zorphan'));
  assert.ok(skipped.some((s) => s.startsWith('zorphan.tabu.json')), skipped.join());
  fs.rmSync(dir, { recursive: true, force: true });
});

test('seedStatements and the boot sources: the rows inserted after the tables, the client from the runtime', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'zmcp_note.tabl.rows.json'), JSON.stringify([{ ID: 'N1', TEXT: 'one' }]));
  assert.deepEqual(sandboxRows(dir, ['zmcp_note', 'zother']), { zmcp_note: [{ ID: 'N1', TEXT: 'one' }] });
  const seed = seedStatements(dir, ['zmcp_note'], [CREATE]);
  assert.equal(seed.length, 1);
  const init = appsInitSource(['zcl_a.clas.mjs'], { schema: [CREATE], seed });
  assert.ok(init.indexOf('CREATE TABLE IF NOT EXISTS') < init.indexOf('INSERT INTO'), 'tables first');
  assert.ok(init.indexOf('INSERT INTO') < init.indexOf('await import("./zcl_a.clas.mjs")'), 'rows before the apps load');
  assert.match(init, /mandt = String\(globalThis\.abap\.builtin\.sy\.get\(\)\.mandt\.get\(\)\)/);
  assert.match(appsBootSource(['zcl_a.clas.mjs'], { seed }), /INSERT INTO 'zmcp_note'/);
  assert.doesNotMatch(appsInitSource(['zcl_a.clas.mjs'], { schema: [CREATE] }), /INSERT/);
  assert.deepEqual(seedSource([]), []);
  fs.writeFileSync(path.join(dir, 'zmcp_note.tabl.rows.json'), '{ broken');
  assert.throws(() => seedStatements(dir, ['zmcp_note'], [CREATE]), /zmcp_note\.tabu\.json is no JSON/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the generated boot code inserts the rows into a database that takes statements, the client replaced', async () => {
  const seed = insertStatements('zmcp_note', CREATE, [{ ID: 'N1', TEXT: 'one' }]);
  const executed = [];
  globalThis.abap = {
    context: { databaseConnections: { DEFAULT: { execute: async (q) => executed.push(...q) } } },
    builtin: { sy: { get: () => ({ mandt: { get: () => '123' } }) } },
  };
  try {
    // the snippet as the boot module carries it, run as an async function body
    const run = new Function(`return (async () => {\n${seedSource(seed).join('\n')}\n})();`);
    await run();
  } finally {
    delete globalThis.abap;
  }
  assert.deepEqual(executed, ["INSERT INTO 'zmcp_note' ('id', 'text', 'mandt') VALUES ('N1', 'one', '123')"]);
});
