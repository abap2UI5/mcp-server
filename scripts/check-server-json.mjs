#!/usr/bin/env node
/**
 * server.json is the listing in the official MCP Registry
 * (registry.modelcontextprotocol.io), published by release.yml after the npm
 * publish. It repeats four facts package.json already states - the version
 * (twice: the server's and the npm package's), the package name and the
 * registry name (`mcpName`, which is how the registry proves the npm package
 * belongs to the listing) - and every one of them is a publish that fails
 * AFTER npm already holds the immutable version when it drifts: the registry
 * fetches `@abap2ui5/mcp-server@<packages[].version>` from npm and compares
 * its `mcpName` with `name`.
 *
 * So this gate fails `npm test` (test/server-json.test.mjs) and the release
 * workflow when the copies disagree, and it keeps the listed environment
 * variables honest in both directions: a variable the listing names that the
 * server never reads is a lie on the registry page, and a variable the
 * server reads that the listing leaves out is a knob nobody finds. Variables
 * the server reads on purpose without listing them are named below, each
 * with its reason.
 *
 * The two directory manifests beside it are checked here too. smithery.yaml
 * (Smithery, smithery.ai) is RENDERED from server.json - the stdio start
 * command of the README's registration plus a configSchema with one property
 * per listed environment variable, same name, same description - so there is
 * one source and `--sync` rewrites it; the gate fails when the file on disk
 * is not what server.json renders to. glama.json (Glama, glama.ai) carries
 * only what its documentation asks for - the schema URL and the GitHub user
 * names of the maintainers - and the gate checks exactly that. The table of
 * the variables in docs/agents/environment.md is rendered the same way
 * (renderEnvTable below).
 *
 *   node scripts/check-server-json.mjs          (npm run check:server-json)
 *   node scripts/check-server-json.mjs --sync   (the `version` lifecycle script)
 *
 * --sync first writes package.json's version into both version fields of
 * server.json and renders smithery.yaml and the environment table. package.json's `version` script runs
 * it, so `npm version patch|minor|major` - which bumps package.json and the
 * lockfile, then runs that script, then commits and tags - brings server.json
 * and smithery.yaml along in the same commit (the script `git add`s them).
 * Nothing else is ever written.
 *
 * Exit 0 and one line when everything agrees, exit 1 and one line per
 * problem otherwise. No dependency, no network.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Read by the server, deliberately NOT in server.json. */
export const NOT_LISTED = {
  PORT: 'set by the server for the backend child it spawns (A2UI5_MCP_PORT is the knob)',
  A2UI5_HOST_BSP_DIRS: 'set by the server for the npm host it spawns: the addon BSP roots (A2UI5_MCP_BSP_DIRS is the knob)',
  CHROMIUM_BIN: "the linter's variable, read after A2UI5_MCP_CHROMIUM; listed under that one",
  GH_TOKEN: 'alias of GITHUB_TOKEN, named in its description',
  AI_DEMOKIT_HOME: 'pre-rename alias of SAMPLES_CONTROLS_HOME, still read for old setups',
  ABAP2UI5_MCP_HOME: "the VS Code extension's variable for a checkout of this repository; the server resolves nothing with it",
  NODE_USE_ENV_PROXY: "node's own switch for its HTTPS_PROXY support; the server only keeps it working for a pinned system",
};

/** In server.json, but read by a child the server spawns rather than by its own code.
 *  (OPENUI5_SRC was, until scope_of read it too: it names the checkout
 *  scope-of.mjs reads when the answer is UNRESOLVED.) */
export const PASSED_THROUGH = {};

const ENV_PATTERNS = [
  /process\.env\.([A-Z][A-Z0-9_]*)/g,
  /process\.env\[\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\]/g,
  // the timeouts are read through a helper by name (timeoutOf('A2UI5_MCP_...'))
  /\b(A2UI5_MCP_[A-Z0-9_]+)\b/g,
  // an injectable environment (`env = process.env` as a parameter, for the
  // tests): resolveUiKit reads UI_KIT_HOME that way, and the two patterns
  // above never saw it
  /\benv\.([A-Z][A-Z0-9_]*)/g,
  /\benv\[\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\]/g,
];

/** Every environment variable server.mjs and lib/ read, plus the repo-dirs.json overrides. */
export function envVarsReadByServer(root = ROOT) {
  const files = ['server.mjs', ...fs.readdirSync(path.join(root, 'lib')).filter((f) => f.endsWith('.mjs')).map((f) => `lib/${f}`)];
  const names = new Set();
  for (const f of files) {
    const text = fs.readFileSync(path.join(root, f), 'utf8');
    for (const re of ENV_PATTERNS) for (const m of text.matchAll(re)) names.add(m[1]);
  }
  const dirs = JSON.parse(fs.readFileSync(path.join(root, 'lib/repo-dirs.json'), 'utf8'));
  for (const repo of Object.values(dirs.repos)) for (const e of repo.env || []) names.add(e);
  return names;
}

/** Pure: the problems between package.json, server.json and the variables the code reads. */
export function serverJsonProblems({ pkg, server, envRead }) {
  const problems = [];
  const expect = (cond, msg) => { if (!cond) problems.push(msg); };

  expect(typeof pkg.mcpName === 'string' && pkg.mcpName.length > 0,
    'package.json has no "mcpName" - the registry validates npm ownership by it');
  expect(server.name === pkg.mcpName,
    `server.json name "${server.name}" differs from package.json mcpName "${pkg.mcpName}"`);
  const owner = /github\.com\/([^/]+)\//.exec(pkg.repository?.url || '')?.[1];
  expect(owner && server.name?.startsWith(`io.github.${owner}/`),
    `server.json name "${server.name}" is not in the namespace GitHub OIDC grants this repository (io.github.${owner}/*)`);
  expect(server.version === pkg.version,
    `server.json version ${server.version} differs from package.json version ${pkg.version}`);
  expect(typeof server.description === 'string' && server.description.length >= 1 && server.description.length <= 100,
    `server.json description must be 1-100 characters (is ${server.description?.length ?? 0})`);
  expect(/^[\x20-\x7e]*$/.test(server.description || ''),
    'server.json description must be plain ASCII (it is shown as-is in registry clients)');
  expect(/^https:\/\//.test(server.websiteUrl || 'https://'), 'server.json websiteUrl must use https');

  const npmPkgs = (server.packages || []).filter((p) => p.registryType === 'npm');
  expect(npmPkgs.length === 1, `server.json must list exactly one npm package (lists ${npmPkgs.length})`);
  for (const p of npmPkgs) {
    expect(p.identifier === pkg.name, `server.json package identifier "${p.identifier}" differs from package.json name "${pkg.name}"`);
    expect(p.version === pkg.version, `server.json package version ${p.version} differs from package.json version ${pkg.version}`);
    expect(p.transport?.type === 'stdio', `server.json package transport must be stdio (is ${p.transport?.type})`);
    expect(p.runtimeHint === 'npx', `server.json package runtimeHint must be npx (is ${p.runtimeHint})`);

    const listed = new Map();
    for (const v of p.environmentVariables || []) {
      expect(!listed.has(v.name), `server.json lists ${v.name} twice`);
      listed.set(v.name, v);
      expect(v.isRequired !== true, `server.json marks ${v.name} as required - every variable is optional, the server degrades without it`);
      expect(typeof v.description === 'string' && v.description.length > 0, `server.json ${v.name} has no description`);
      expect(!('default' in v), `server.json ${v.name} has a default - a client that sets it would make the guess authoritative (a set variable is never second-guessed)`);
      expect(envRead.has(v.name) || v.name in PASSED_THROUGH,
        `server.json lists ${v.name}, which the server never reads`);
    }
    for (const name of [...envRead].sort()) {
      expect(listed.has(name) || name in NOT_LISTED,
        `the server reads ${name}, but server.json does not list it (add it, or add it to NOT_LISTED in scripts/check-server-json.mjs with the reason)`);
    }
  }
  return problems;
}

/** The Smithery registration: the README's command, so one listing cannot differ from the other. */
export const SMITHERY_BIN = 'abap2ui5-mcp';

/** smithery.yaml as server.json renders it. Every string is a JSON string literal,
 *  which YAML reads as a double-quoted scalar, so nothing needs escaping by hand. */
export function renderSmithery({ pkg, server }) {
  const npm = (server.packages || []).find((p) => p.registryType === 'npm') || { environmentVariables: [] };
  const q = (v) => JSON.stringify(String(v));
  const lines = [
    '# smithery.yaml - the listing on Smithery (smithery.ai), which reads this file',
    '# from the repository root. GENERATED from server.json by',
    '# scripts/check-server-json.mjs --sync (npm run check:server-json fails when',
    '# the two differ): edit server.json, not this file.',
    '#',
    '# A stdio server started the way the README registers it, with one optional',
    '# configuration property per environment variable server.json lists - same',
    '# name, same meaning - which commandFunction hands to the process unchanged.',
    'startCommand:',
    '  type: stdio',
    '  configSchema:',
    '    type: object',
    '    additionalProperties: false',
    '    properties:',
  ];
  for (const v of npm.environmentVariables || []) {
    lines.push(`      ${v.name}:`);
    lines.push(`        type: ${v.format === 'number' ? 'number' : 'string'}`);
    if (v.choices) lines.push(`        enum: [${v.choices.map(q).join(', ')}]`);
    lines.push(`        description: ${q(v.description)}`);
  }
  lines.push(
    '  exampleConfig: {}',
    '  commandFunction: |-',
    '    (config) => ({',
    "      command: 'npx',",
    `      args: ['-y', '-p', ${JSON.stringify(pkg.name).replace(/"/g, "'")}, '${SMITHERY_BIN}'],`,
    '      env: Object.fromEntries(',
    '        Object.entries(config || {})',
    "          .filter(([, v]) => v !== undefined && v !== null && v !== '')",
    '          .map(([k, v]) => [k, String(v)]),',
    '      ),',
    '    })',
  );
  return `${lines.join('\n')}\n`;
}

/** The commandFunction of a rendered smithery.yaml, as a function (for the tests). */
export function smitheryCommandFunction(yamlText) {
  const m = /^  commandFunction: \|-\n((?:    .*\n?)+)/m.exec(yamlText);
  if (!m) throw new Error('smithery.yaml has no commandFunction block');
  return new Function(`return (${m[1].replace(/^    /gm, '')});`)();
}

/*
 * docs/agents/environment.md carries the table of every environment variable,
 * RENDERED from server.json between two marker comments. The variables were a
 * single running sentence in AGENTS.md that a new variable was appended to;
 * a table somebody writes by hand is the same list a second time. Like
 * smithery.yaml: one source, `--sync` rewrites the block, the gate fails when
 * the file on disk is not what server.json renders to. What the table cannot
 * say (which function reads the variable, what is refused) is prose below the
 * block, and stays hand-written.
 */
export const ENV_DOC = 'docs/agents/environment.md';
const ENV_DOC_START = '<!-- env-table:start - rendered from server.json by scripts/check-server-json.mjs --sync; do not edit by hand -->';
const ENV_DOC_END = '<!-- env-table:end -->';

/** A table cell: one line, a pipe escaped. */
const cell = (s) => String(s).replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim();

/** The block between the markers, as server.json (and NOT_LISTED) render it. */
export function renderEnvTable({ server }) {
  const vars = server.packages[0].environmentVariables || [];
  const lines = [
    ENV_DOC_START,
    '',
    `${vars.length} variables, none required. A set variable is authoritative: a value that cannot be used is reported, never replaced by a guess.`,
    '',
    '| Variable | What it does |',
    '| --- | --- |',
    ...vars.map((v) => {
      const notes = [
        ...(Array.isArray(v.choices) && v.choices.length ? [`Values: ${v.choices.map((c) => `\`${c}\``).join(', ')}.`] : []),
        ...(v.isSecret ? ['Secret.'] : []),
      ];
      return `| \`${v.name}\` | ${cell([v.description, ...notes].join(' '))} |`;
    }),
    '',
    'Read by the code and deliberately not in server.json:',
    '',
    '| Variable | Why it is not listed |',
    '| --- | --- |',
    ...Object.entries(NOT_LISTED).map(([name, why]) => `| \`${name}\` | ${cell(why)} |`),
    '',
    ENV_DOC_END,
  ];
  return lines.join('\n');
}

/** The rendered block inside `doc`, or null when the markers are not there. */
function envTableOf(doc) {
  const from = doc.indexOf(ENV_DOC_START);
  const to = doc.indexOf(ENV_DOC_END);
  return from < 0 || to < from ? null : doc.slice(from, to + ENV_DOC_END.length);
}

/** Pure: the problems of the environment table in docs/agents/environment.md. */
export function envDocProblems({ server, doc }) {
  const block = envTableOf(String(doc || ''));
  if (block === null) return [`${ENV_DOC} has no environment table (the env-table:start / env-table:end markers)`];
  return block === renderEnvTable({ server })
    ? []
    : [`the environment table in ${ENV_DOC} is not what server.json renders to - run: node scripts/check-server-json.mjs --sync`];
}

/** Pure: the problems of the two directory manifests. */
export function manifestProblems({ pkg, server, smithery, glama }) {
  const problems = [];
  const expect = (cond, msg) => { if (!cond) problems.push(msg); };

  expect(smithery === renderSmithery({ pkg, server }),
    'smithery.yaml is not what server.json renders to - run: node scripts/check-server-json.mjs --sync');
  expect(typeof pkg.bin?.[SMITHERY_BIN] === 'string' && /server\.mjs$/.test(pkg.bin[SMITHERY_BIN]),
    `package.json bin "${SMITHERY_BIN}" (the Smithery start command) must point at server.mjs`);

  expect(glama?.$schema === 'https://glama.ai/mcp/schemas/server.json',
    'glama.json $schema must be https://glama.ai/mcp/schemas/server.json');
  expect(Array.isArray(glama?.maintainers) && glama.maintainers.length > 0
    && glama.maintainers.every((m) => typeof m === 'string' && /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(m)),
    'glama.json maintainers must be a non-empty list of GitHub user names');
  expect(glama && Object.keys(glama).every((k) => k === '$schema' || k === 'maintainers'),
    'glama.json carries a key its documentation does not describe (only $schema and maintainers are)');
  return problems;
}

export function checkRepo(root = ROOT) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const server = JSON.parse(fs.readFileSync(path.join(root, 'server.json'), 'utf8'));
  const smithery = fs.existsSync(path.join(root, 'smithery.yaml')) ? fs.readFileSync(path.join(root, 'smithery.yaml'), 'utf8') : '';
  let glama = null;
  try { glama = JSON.parse(fs.readFileSync(path.join(root, 'glama.json'), 'utf8')); } catch { /* reported below */ }
  const envDoc = fs.existsSync(path.join(root, ENV_DOC)) ? fs.readFileSync(path.join(root, ENV_DOC), 'utf8') : '';
  const problems = [
    ...serverJsonProblems({ pkg, server, envRead: envVarsReadByServer(root) }),
    ...manifestProblems({ pkg, server, smithery, glama }),
    ...envDocProblems({ server, doc: envDoc }),
  ];
  return { pkg, server, smithery, glama, envDoc, problems };
}

/** Write package.json's version into server.json's two version fields; true when it changed. */
export function syncVersions(root = ROOT) {
  const file = path.join(root, 'server.json');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const before = fs.readFileSync(file, 'utf8');
  const server = JSON.parse(before);
  server.version = pkg.version;
  for (const p of server.packages || []) if (p.registryType === 'npm' && p.identifier === pkg.name) p.version = pkg.version;
  const after = `${JSON.stringify(server, null, 2)}\n`;
  if (after === before) return false;
  fs.writeFileSync(file, after);
  return true;
}

/** Render smithery.yaml from server.json; true when the file changed. */
export function syncSmithery(root = ROOT) {
  const file = path.join(root, 'smithery.yaml');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const server = JSON.parse(fs.readFileSync(path.join(root, 'server.json'), 'utf8'));
  const after = renderSmithery({ pkg, server });
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === after) return false;
  fs.writeFileSync(file, after);
  return true;
}

/** Render the environment table into docs/agents/environment.md; true when the file changed. */
export function syncEnvDoc(root = ROOT) {
  const file = path.join(root, ENV_DOC);
  if (!fs.existsSync(file)) return false;
  const before = fs.readFileSync(file, 'utf8');
  const block = envTableOf(before);
  if (block === null) return false;
  const server = JSON.parse(fs.readFileSync(path.join(root, 'server.json'), 'utf8'));
  const after = before.replace(block, () => renderEnvTable({ server }));
  if (after === before) return false;
  fs.writeFileSync(file, after);
  return true;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--sync')) {
    if (syncVersions()) console.log('server.json: versions synced from package.json');
    if (syncSmithery()) console.log('smithery.yaml: rendered from server.json');
    if (syncEnvDoc()) console.log(`${ENV_DOC}: the environment table rendered from server.json`);
  }
  const { pkg, server, problems } = checkRepo();
  if (problems.length) {
    for (const p of problems) console.error(`check-server-json: ${p}`);
    process.exit(1);
  }
  console.log(`server.json ok: ${server.name} ${server.version} = ${pkg.name}@${pkg.version}, ${server.packages[0].environmentVariables.length} environment variables; smithery.yaml, glama.json and ${ENV_DOC} agree`);
}
