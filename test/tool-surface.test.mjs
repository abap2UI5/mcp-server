// The tool surface has ONE source: the TOOLS array in lib/tools.mjs. It used
// to be hand-duplicated in four places - the server.mjs header comment, the
// README table, AGENTS.md, and the test name lists - and every copy drifted in
// its own way (AGENTS.md called that out as a known trap). This gate is what
// replaced the copies: the tests now IMPORT the names, and the two documents
// that still spell them out for humans (the README table) or count them
// (AGENTS.md) are checked here against the array on every `npm test`.
//
// Sibling-free on purpose: lib/tools.mjs is data, and the documents are in
// this repository, so a bare CI checkout runs the whole gate.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOOLS, TOOL_NAMES } from '../lib/tools.mjs';
import { SYSTEM_TOOLS, SYSTEM_TOOL_NAMES, SYSTEM_WRITE_TOOLS, SYSTEM_WRITE_TOOL_NAMES } from '../lib/system-tools.mjs';
import { RESOURCES, RESOURCE_URIS, RESOURCE_TEMPLATES } from '../lib/resources.mjs';
import { PROMPTS, PROMPT_NAMES } from '../lib/prompts.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('every tool has a name, a documenting description and an object schema', () => {
  assert.ok(TOOLS.length > 0);
  for (const t of TOOLS) {
    assert.match(t.name, /^[a-z][a-z0-9_]*$/, `tool name '${t.name}' must be a lowercase identifier`);
    // the description is the ONLY documentation the agent reads (AGENTS.md);
    // one that fits a tooltip is one that says nothing
    assert.ok(t.description && t.description.length > 60, `'${t.name}' needs a real description, not a label`);
    assert.equal(t.inputSchema?.type, 'object', `'${t.name}' input schema must be an object schema`);
  }
  assert.equal(new Set(TOOL_NAMES).size, TOOLS.length, 'tool names must be unique');
});

/** The `## ` section of a document that starts with `heading`, up to the next one. */
function section(doc, heading) {
  const start = doc.indexOf(`\n## ${heading}`);
  assert.ok(start >= 0, `README.md has no "## ${heading}" section`);
  const end = doc.indexOf('\n## ', start + 1);
  return doc.slice(start, end < 0 ? undefined : end);
}

/** The tool names of a section's table rows: | `tool_name` | what it does | */
const tableNames = (text) => [...text.matchAll(/^\| `([a-z0-9_]+)` \|/gm)].map((m) => m[1]).sort();

/* An array schema without `items` is valid JSON Schema and refused by clients
 * that check tool schemas before they offer the tool: VS Code reports "array
 * type must have items" and OpenAI-backed hosts reject the request ("array
 * schema missing items") - app_act's `args` had none. `items: {}` (any value)
 * is enough for both. */
test('every array in a tool schema declares its items', () => {
  const walk = (schema, at) => {
    if (!schema || typeof schema !== 'object') return;
    if (schema.type === 'array' || (Array.isArray(schema.type) && schema.type.includes('array'))) {
      assert.ok(schema.items && typeof schema.items === 'object', `${at} is an array schema without items`);
    }
    for (const [k, v] of Object.entries(schema.properties || {})) walk(v, `${at}.${k}`);
    if (schema.items) walk(schema.items, `${at}[]`);
    for (const key of ['anyOf', 'oneOf', 'allOf']) (schema[key] || []).forEach((s, i) => walk(s, `${at}.${key}[${i}]`));
  };
  for (const t of [...TOOLS, ...SYSTEM_TOOLS, ...SYSTEM_WRITE_TOOLS]) walk(t.inputSchema, t.name);
});

test('the README tool table lists exactly the TOOLS names', () => {
  assert.deepEqual(tableNames(section(read('README.md'), 'Tools')), TOOL_NAMES,
    'README.md "Tools" table and lib/tools.mjs disagree - update the table (one row per tool, `name` in backticks)');
});

test('the README system-mode tables list exactly the SYSTEM_TOOLS and the write tools\' names, and no other section has a tool table', () => {
  const readme = read('README.md');
  const systemSection = section(readme, 'System mode');
  /* Two tables in the one section: the tools the mode always lists, and -
   * under its own heading, which says experimental - the write half that
   * A2UI5_MCP_SYSTEM_WRITE=1 adds (lib/system-tools.mjs SYSTEM_WRITE_TOOLS). */
  const at = systemSection.indexOf('\n### Writing to the system');
  assert.ok(at > 0, 'README.md "System mode" has no "### Writing to the system" subsection for the write tools');
  assert.deepEqual(tableNames(systemSection.slice(0, at)), SYSTEM_TOOL_NAMES,
    'README.md "System mode" table and lib/system-tools.mjs disagree - update the table (one row per tool, `name` in backticks)');
  const writeSection = systemSection.slice(at);
  assert.deepEqual(tableNames(writeSection), SYSTEM_WRITE_TOOL_NAMES,
    'README.md "Writing to the system" table and SYSTEM_WRITE_TOOLS disagree - update the table');
  assert.match(writeSection, /experimental/i, 'the README marks the write tools experimental');
  assert.match(writeSection, /A2UI5_MCP_SYSTEM_WRITE=1/, 'the README names the opt-in');
  assert.match(writeSection.replace(/\s+/g, ' '), /fake system[^.]*never against a real/i, 'the README says what the write half was tested against');
  assert.equal(tableNames(readme).length, TOOL_NAMES.length + SYSTEM_TOOL_NAMES.length + SYSTEM_WRITE_TOOL_NAMES.length,
    'a tool table row outside the "Tools" and "System mode" sections is checked by nothing');
});

/* The same statement where an agent working on this repository reads it:
 * the system mode's page of the agent documentation. */
test('docs/agents/system-mode.md says the write half is opt-in, experimental and only tested against the fake system', () => {
  const page = read('docs/agents/system-mode.md').replace(/\s+/g, ' ');
  assert.match(page, /A2UI5_MCP_SYSTEM_WRITE=1/);
  assert.match(page, /only been tested against the fake system[^.]*not[^.]*real/i);
  for (const name of SYSTEM_WRITE_TOOL_NAMES) assert.ok(page.includes(`\`${name}\``), `docs/agents/system-mode.md names ${name}`);
});

/* AGENTS.md is the core an agent reads whole, and the pages under
 * docs/agents/ are what it points at. It was one file of 144 KB once - some
 * 36,000 tokens before the first line of code was read - because every fact
 * about one module was appended to it. The budget keeps the core a core; a
 * page the table does not name is a page nobody is sent to. */
const AGENTS_BUDGET = 20_000;
test('AGENTS.md stays a core: inside its budget, and its table names every page under docs/agents/', () => {
  const agents = read('AGENTS.md');
  assert.ok(agents.length <= AGENTS_BUDGET,
    `AGENTS.md is ${agents.length} characters, the budget is ${AGENTS_BUDGET} - a fact about one subsystem belongs on its page under docs/agents/`);
  const pages = fs.readdirSync(path.join(ROOT, 'docs', 'agents')).filter((f) => f.endsWith('.md')).sort();
  const linked = [...agents.matchAll(/\]\(docs\/agents\/([a-z0-9-]+\.md)\)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(linked)].sort(), pages, 'the pages AGENTS.md links and the files under docs/agents/ differ');
  for (const page of pages) {
    // a link written out as an example sits in a code span, and is no link
    const text = read(`docs/agents/${page}`).replace(/`[^`\n]*`/g, '');
    for (const [, target] of text.matchAll(/\]\(((?!https?:|#)[^)#]+)(?:#[^)]*)?\)/g)) {
      assert.ok(fs.existsSync(path.resolve(ROOT, 'docs', 'agents', target)), `docs/agents/${page} links ${target}, which does not exist`);
    }
  }
});

/* Anywhere a document writes the COUNT out ("14 tools"), it is making a claim
 * about the array - so every such phrase in the repo's prose must carry the
 * array's length. A count nobody re-derives is a count that drifts; this is
 * the re-derivation.
 *
 * Two holes this had, both found the same way - by a count that was wrong and
 * green:
 *
 * SPELLED-OUT numbers. The pattern only ever saw digits, so "sixteen tool
 * descriptions" (README, lib/prompts.mjs) sailed past a gate that would have
 * caught "16 tool descriptions". Prose reaches for the word, not the digit.
 *
 * THE FILE LIST. It covered the two documents and the server header and
 * stopped there, while lib/prompts.mjs - which tells an agent what it is
 * looking at - carried its own count of the surface in a file nothing scanned.
 * Every lib/*.mjs is read now.
 *
 * CHANGELOG.md is deliberately NOT read: its entries are statements about a
 * release that has happened, and a count that was right when it was written
 * stays right afterwards.
 */
const COUNT_FILES = [
  'README.md', 'AGENTS.md', 'server.mjs', 'CONTRIBUTING.md',
  ...fs.readdirSync(path.join(ROOT, 'docs', 'agents')).filter((f) => f.endsWith('.md')).map((f) => `docs/agents/${f}`),
  ...fs.readdirSync(path.join(ROOT, 'lib')).filter((f) => f.endsWith('.mjs')).map((f) => `lib/${f}`),
];

const WORD_NUMBERS = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
};

/* Phrases that count something OTHER than the surface, listed in full so the
 * exception cannot outlive the sentence it was written for. Each stays true
 * however many tools there are - that is what makes it an exception rather
 * than a count waiting to drift. The lookbehind keeps "level-1 tools" from
 * reading as a claim that there is one tool. */
const NOT_A_SURFACE_COUNT = [
  'two tools most work happens at', // validate_view + screenshot_view, the fast loop
  'two tools that answer neighbouring questions', // any such pair, as an argument about descriptions
];

function surfaceCounts(text, noun) {
  const number = `\\d+|${Object.keys(WORD_NUMBERS).join('|')}`;
  // "16 tools", "sixteen tool descriptions" - the plural of the noun itself, or
  // the singular in front of "description(s)", which is how both documents and
  // lib/prompts.mjs actually phrase it
  const re = new RegExp(`(?<![\\w-])(${number})\\s+(?:${noun}s|${noun} descriptions?)\\b[^.]{0,80}`, 'gi');
  // one line: prose wraps, and an exception has to be recognisable across the
  // line break it happens to fall on
  const flat = text.replace(/\s+/g, ' ');
  return [...flat.matchAll(re)]
    .filter((m) => !NOT_A_SURFACE_COUNT.some((p) => m[0].toLowerCase().startsWith(p)))
    .map((m) => ({
      phrase: m[0].slice(0, 60),
      count: WORD_NUMBERS[m[1].toLowerCase()] ?? Number(m[1]),
    }));
}

test('every written-out tool count matches the TOOLS array', () => {
  for (const file of COUNT_FILES) {
    // "16 tools" and "sixteen tool descriptions" are both claims about the array
    for (const { phrase, count } of surfaceCounts(read(file), 'tool')) {
      assert.equal(count, TOOLS.length,
        `${file} says "${phrase}" but lib/tools.mjs defines ${TOOLS.length} tools`);
    }
  }
});

/* A description quoting the SIZE of a sibling artifact is a count nothing
 * here re-measures: "the 669-line interface" was true when it was written and
 * the interface is at 900+ and growing - the same trap lib/repos.mjs's own
 * comment describes for sample counts. Sizes belong to the sibling that can
 * state its own; a description says WHAT the artifact is instead. */
test('no description pins a line count of a sibling artifact', () => {
  const NUMBERED_LINES = /\b\d+[\s-]lines?\b/i;
  for (const t of TOOLS) {
    assert.ok(!NUMBERED_LINES.test(t.description),
      `tool '${t.name}' quotes a line count that will rot - describe the artifact, not its size`);
  }
  for (const r of [...RESOURCES, ...RESOURCE_TEMPLATES]) {
    assert.ok(!NUMBERED_LINES.test(r.description),
      `resource '${r.uri || r.uriTemplate}' quotes a line count that will rot - describe the artifact, not its size`);
  }
});

/* The resource surface gets the same treatment as the tools the moment it
 * exists: one source (lib/resources.mjs), and the documents that spell it out
 * are checked against it. */
test('every resource has a stable URI, a name, a description and a mime type', () => {
  assert.ok(RESOURCES.length > 0);
  for (const r of RESOURCES) {
    // a document is an abap2ui5:// path; the one MCP Apps screen is a ui:// resource of its profile
    if (r.uri.startsWith('ui://')) {
      assert.match(r.uri, /^ui:\/\/abap2ui5\/[a-z0-9-]+$/, `UI resource URI '${r.uri}' must be ui://abap2ui5/<name>`);
      assert.equal(r.mimeType, 'text/html;profile=mcp-app', `'${r.uri}' is an MCP Apps resource`);
    } else {
      assert.match(r.uri, /^abap2ui5:\/\/[a-z0-9/-]+$/, `resource URI '${r.uri}' must be a stable abap2ui5:// path`);
    }
    assert.match(r.name, /^[a-z][a-z0-9-]*$/, `resource name '${r.name}' must be a lowercase identifier`);
    assert.ok(r.description && r.description.length > 60, `'${r.uri}' needs a real description, not a label`);
    assert.ok(r.mimeType, `'${r.uri}' must declare a mime type`);
  }
  assert.equal(new Set(RESOURCE_URIS).size, RESOURCES.length, 'resource URIs must be unique');
});

test('the README resources table lists exactly the RESOURCES URIs plus the templates', () => {
  const readme = read('README.md');
  const listed = [...readme.matchAll(/^\| `((?:abap2ui5|ui):\/\/[^`]+)` \|/gm)].map((m) => m[1]).sort();
  const expected = [...RESOURCE_URIS, ...RESOURCE_TEMPLATES.map((t) => t.uriTemplate)].sort();
  assert.deepEqual(listed, expected,
    'README.md "Resources" table and lib/resources.mjs disagree - update the table (one row per resource/template, URI in backticks)');
});

test('every written-out resource count matches the RESOURCES array', () => {
  for (const file of COUNT_FILES) {
    for (const { phrase, count } of surfaceCounts(read(file), 'resource')) {
      assert.equal(count, RESOURCES.length,
        `${file} says "${phrase}" but lib/resources.mjs defines ${RESOURCES.length} resources`);
    }
  }
});

/* And the prompt surface: one source (lib/prompts.mjs), checked against the
 * documents that name it. A prompt orchestrates the EXISTING tools, so every
 * tool a prompt sends the agent to must actually be in the TOOLS array — a
 * renamed tool must fail here, not in an agent's session. */
/* Each prompt renders through its OWN renderer, and the wrong brief is worse
 * than no brief: a prompt that told an agent to port a demo-kit sample it was
 * never given would send it looking for an original that does not exist.
 * Dispatch used to be a two-way ternary, so every name that was not the first
 * one got the porting brief - a third prompt would have been mis-briefed in
 * silence, and the count cap below hides that rather than preventing it. What
 * prevents it is this: every declared prompt must render, and each rendering
 * must carry its own job. */
test('every prompt renders its own brief, not another prompt\'s', async () => {
  const { getPrompt } = await import('../lib/prompts.mjs');
  const args = { 'build-an-abap2ui5-app': { task: 'a flight table' }, 'port-a-ui5-sample': { sample: 'sap.m.Wizard' } };
  const briefs = new Map();
  for (const p of PROMPTS) {
    assert.ok(args[p.name], `add a rendering fixture for the new prompt '${p.name}'`);
    const text = getPrompt(p.name, args[p.name]).messages.map((m) => m.content.text).join('\n');
    assert.ok(text.includes(Object.values(args[p.name])[0]),
      `'${p.name}' must render its own argument into its own brief`);
    for (const [other, seen] of briefs) {
      assert.notEqual(text, seen, `'${p.name}' renders the same text as '${other}'`);
    }
    briefs.set(p.name, text);
  }
  // building an app and porting a sample are the two jobs, and each brief has
  // to be the one for its job (this is exactly what the ternary got wrong)
  assert.match(briefs.get('build-an-abap2ui5-app'), /You are building an abap2UI5 app/);
  assert.match(briefs.get('port-a-ui5-sample'), /You are porting one official UI5 demo-kit sample/);

  // a prompt declared without a renderer fails by name instead of quietly
  // serving somebody else's brief
  assert.throws(() => getPrompt('a-third-prompt', {}), /unknown prompt/);
});

test('every prompt is declared in full and every prompt name in the README is real', () => {
  assert.ok(PROMPTS.length >= 1 && PROMPTS.length <= 2, 'one or two prompts, deliberately no more');
  const readme = read('README.md');
  for (const p of PROMPTS) {
    assert.match(p.name, /^[a-z][a-z0-9-]*$/, `prompt name '${p.name}' must be a lowercase identifier`);
    assert.ok(p.description && p.description.length > 60, `'${p.name}' needs a real description, not a label`);
    assert.ok(Array.isArray(p.arguments) && p.arguments.length, `'${p.name}' must declare its arguments`);
    assert.ok(readme.includes(`\`${p.name}\``), `README.md must document the prompt '${p.name}'`);
  }
  assert.equal(new Set(PROMPT_NAMES).size, PROMPTS.length, 'prompt names must be unique');
});

test('every tool a rendered prompt names exists in the TOOLS array', async () => {
  const { getPrompt } = await import('../lib/prompts.mjs');
  const args = { 'build-an-abap2ui5-app': { task: 'x' }, 'port-a-ui5-sample': { sample: 'x' } };
  for (const p of PROMPTS) {
    const text = getPrompt(p.name, args[p.name]).messages.map((m) => m.content.text).join('\n');
    const named = [...text.matchAll(/`([a-z][a-z0-9_]*)`/g)].map((m) => m[1]);
    assert.ok(named.length > 4, `prompt '${p.name}' must actually orchestrate tools`);
    for (const tool of named) {
      if (tool === 'client' || tool === 'z2ui5_if_app') continue; // API names, not tools
      assert.ok(TOOL_NAMES.includes(tool),
        `prompt '${p.name}' sends the agent to '${tool}', which lib/tools.mjs does not define`);
    }
  }
});

/* app_act resolves a `values` key by field id, model path or attribute name
 * (resolveTarget in lib/appclient.mjs) - never by label. The build brief told
 * the agent to "fill fields by label", and every value keyed so was refused. */
test('the build brief fills fields by the keys app_act resolves', async () => {
  const { getPrompt } = await import('../lib/prompts.mjs');
  const text = getPrompt('build-an-abap2ui5-app', { task: 'x' }).messages.map((m) => m.content.text).join('\n').replace(/\s+/g, ' ');
  const fill = /fill fields by ([^,]*(?:,[^,]*)?),/.exec(text);
  assert.ok(fill, 'the brief says how app_act fills fields');
  assert.doesNotMatch(fill[1], /label/, `app_act takes no label as a values key: "${fill[0]}"`);
  assert.match(fill[1], /model path/);
});

test('every written-out prompt count matches the PROMPTS array', () => {
  for (const file of COUNT_FILES) {
    for (const { phrase, count } of surfaceCounts(read(file), 'prompt')) {
      assert.equal(count, PROMPTS.length,
        `${file} says "${phrase}" but lib/prompts.mjs defines ${PROMPTS.length} prompts`);
    }
  }
});

/* The two stdio suites used to keep hand-written name lists of their own (the
 * fourth copy). They now import TOOL_NAMES; what is asserted here is that no
 * hand list has crept back in - a literal tool name in an assertion list is
 * the tell. (Importing the test files would re-register their tests, so the
 * check reads the source instead.) */
test('the stdio suites derive their name lists instead of keeping copies', () => {
  for (const file of ['test/smoke.test.mjs', 'test/missing-siblings.test.mjs']) {
    const text = read(file);
    assert.match(text, /TOOL_NAMES/, `${file} must assert the derived TOOL_NAMES`);
    assert.ok(!/\[\s*'app_guide'/.test(text), `${file} keeps a hand-written tool-name list again`);
  }
});

/* A tool description is the only documentation the agent reads, and the
 * paging was added tool by tool - examples, docs_search, pitfalls, read_app
 * and read_example declared `offset` / `from_line` without their
 * descriptions saying a word about paging, and four `...Cut` fields the
 * answers carry were named nowhere an agent looks. The cheap half of
 * keeping that true: every paging argument a schema declares is named in
 * its tool's description, and every `...Cut` field the code answers with is
 * in the vocabulary of docs/agents/maintenance-traps.md and in some tool's description. */
test('every paging argument a tool declares is named in its description', () => {
  for (const t of [...TOOLS, ...SYSTEM_TOOLS, ...SYSTEM_WRITE_TOOLS]) {
    for (const arg of ['offset', 'from_line', 'files']) {
      if (!(t.inputSchema.properties || {})[arg]) continue;
      assert.match(t.description, new RegExp(`\\b${arg}\\b`), `${t.name} declares ${arg} and its description never says it pages`);
    }
  }
});

test('every ...Cut field the answers carry is in the paging vocabulary (docs/agents/maintenance-traps.md) and in a tool description', () => {
  const code = [path.join(ROOT, 'server.mjs'), ...fs.readdirSync(path.join(ROOT, 'lib')).filter((f) => f.endsWith('.mjs')).map((f) => path.join(ROOT, 'lib', f))]
    .map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  const fields = [...new Set([...code.matchAll(/\b([a-z][A-Za-z]*Cut)\b\s*(?=:|\}|,)/g)].map((m) => m[1]))];
  assert.ok(fields.length >= 5, `found only ${fields.join(', ')} - the pattern no longer sees the answers`);
  const traps = fs.readFileSync(path.join(ROOT, 'docs', 'agents', 'maintenance-traps.md'), 'utf8');
  const vocabulary = /One vocabulary for it, in every tool[\s\S]*?A new paging field takes one of these names/.exec(traps);
  assert.ok(vocabulary, 'docs/agents/maintenance-traps.md lost its paging vocabulary paragraph');
  const descriptions = [...TOOLS, ...SYSTEM_TOOLS, ...SYSTEM_WRITE_TOOLS].map((t) => t.description).join('\n');
  for (const f of fields) {
    assert.ok(vocabulary[0].includes(`\`${f}\``), `${f} is answered but missing from the paging vocabulary in docs/agents/maintenance-traps.md`);
    assert.ok(descriptions.includes(`\`${f}\``), `${f} is answered but no tool description names it`);
  }
});

// lib/annotations.mjs: every tool of both surfaces carries its hints, and the
// maps name no tool that does not exist - a renamed tool would otherwise lose
// its read-only hint without a word.
import { TOOL_ANNOTATIONS, SYSTEM_TOOL_ANNOTATIONS, annotate } from '../lib/annotations.mjs';

const HINTS = ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint'];

for (const [label, tools, map] of [
  ['sandbox', TOOLS, TOOL_ANNOTATIONS],
  ['system', [...SYSTEM_TOOLS, ...SYSTEM_WRITE_TOOLS], SYSTEM_TOOL_ANNOTATIONS],
]) {
  test(`annotations: every ${label} tool has all four hints, and the map names only real tools`, () => {
    const names = tools.map((t) => t.name).sort();
    assert.deepEqual(Object.keys(map).sort(), names, `lib/annotations.mjs and the ${label} surface disagree`);
    for (const t of annotate(tools, map)) {
      for (const h of HINTS) assert.equal(typeof t.annotations[h], 'boolean', `${t.name}: ${h} missing`);
      // a read-only tool can be neither destructive nor non-idempotent
      if (t.annotations.readOnlyHint) {
        assert.equal(t.annotations.destructiveHint, false, `${t.name}: read-only and destructive`);
        assert.equal(t.annotations.idempotentHint, true, `${t.name}: read-only but not idempotent`);
      }
    }
  });
}

test('annotations: the tools that delete or replace what the user put there say so', () => {
  for (const name of ['deploy_app', 'deploy_folder', 'remove_app', 'verify_app']) {
    assert.equal(TOOL_ANNOTATIONS[name].destructiveHint, true, name);
  }
  // the same name, a different effect: an event on a real system can post data
  assert.equal(TOOL_ANNOTATIONS.app_act.destructiveHint, false);
  assert.equal(SYSTEM_TOOL_ANNOTATIONS.app_act.destructiveHint, true);
  assert.equal(SYSTEM_TOOL_ANNOTATIONS.system_write_class.destructiveHint, true);
});

test('annotate: copies, keeps a tool\'s own annotation fields over the map\'s', () => {
  const tools = [{ name: 'a', description: 'd', inputSchema: { type: 'object' }, annotations: { title: 'A', readOnlyHint: false } }];
  const [t] = annotate(tools, { a: { readOnlyHint: true, destructiveHint: false } });
  assert.deepEqual(t.annotations, { readOnlyHint: false, destructiveHint: false, title: 'A' });
  assert.equal(tools[0].annotations.destructiveHint, undefined, 'the source array is not mutated');
});
