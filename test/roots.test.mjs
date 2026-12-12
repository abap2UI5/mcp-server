// MCP roots as the source of the lint config (lib/roots.mjs): which root is
// chosen, how the tracker asks a client (in process, over the SDK's
// InMemoryTransport - one client that offers roots, one that does not, one
// that fails and one that never answers), the precedence lintConfigOf
// documents, and the wiring in server.mjs over stdio against the real
// linter: validate_view judges by the client's root, not by the directory
// the server was started in.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ListRootsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { pickRootDir, createRootsTracker } from '../lib/roots.mjs';
import { lintConfigOf, resolveViewCheck } from '../lib/repos.mjs';
import { lintOptionsFor } from '../lib/lintopts.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const HAVE_LINTER = Boolean(resolveViewCheck());

function tmpTree(t) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'a2ui5-roots-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const dir = (name, config) => {
    const d = path.join(base, name);
    fs.mkdirSync(d, { recursive: true });
    if (config) fs.writeFileSync(path.join(d, 'abap2ui5lint.jsonc'), JSON.stringify(config));
    return d;
  };
  return { base, dir };
}

const rootOf = (dir, name) => ({ uri: pathToFileURL(dir).href, ...(name ? { name } : {}) });

// ------------------------------------------------------------ pickRootDir ----

test('pickRootDir: the first file:// root that holds a config, else the first root', (t) => {
  const { dir } = tmpTree(t);
  const plain = dir('plain');
  const project = dir('project', { ui5: '1.96' });
  const other = dir('other', { ui5: '1.120' });
  assert.equal(pickRootDir([rootOf(plain), rootOf(project), rootOf(other)]), project, 'the first root with a config wins over an earlier one without');
  assert.equal(pickRootDir([rootOf(plain), rootOf(dir('plain2'))]), plain, 'no root holds a config: the first root');
  assert.equal(pickRootDir([{ uri: 'https://example.com/x' }, rootOf(plain)]), plain, 'a root that is not a file URL is not a directory');
  assert.equal(pickRootDir([rootOf(path.join(plain, 'gone')), rootOf(project)]), project, 'a root that is not a directory here is passed over');
  assert.equal(pickRootDir([rootOf(path.join(plain, 'gone'))]), null);
  assert.equal(pickRootDir([]), null);
  assert.equal(pickRootDir(undefined), null);
  assert.equal(pickRootDir([null, { uri: 42 }, { name: 'no uri' }]), null, 'malformed entries are skipped, never thrown on');
});

// ------------------------------------------------------------ lintConfigOf ----

const finder = (...withConfig) => (dir) => (withConfig.includes(dir) ? `${dir}/abap2ui5lint.jsonc` : null);

test('lintConfigOf: project_dir, then the roots, then the working directory, then the corpus', () => {
  const find = finder('/app', '/root', '/cwd', '/corpus');
  assert.deepEqual(lintConfigOf(find, { projectDir: '/app', rootDir: '/root', cwd: '/cwd', corpus: '/corpus' }), { file: '/app/abap2ui5lint.jsonc', from: 'project_dir' });
  assert.deepEqual(lintConfigOf(find, { rootDir: '/root', cwd: '/cwd', corpus: '/corpus' }), { file: '/root/abap2ui5lint.jsonc', from: 'roots' });
  assert.deepEqual(lintConfigOf(find, { rootDir: null, cwd: '/cwd', corpus: '/corpus' }), { file: '/cwd/abap2ui5lint.jsonc', from: 'cwd' });
  assert.deepEqual(lintConfigOf(finder('/corpus'), { cwd: '/cwd', corpus: '/corpus' }), { file: '/corpus/abap2ui5lint.jsonc', from: 'corpus' });
  assert.deepEqual(lintConfigOf(finder(), { cwd: '/cwd', corpus: '/corpus' }), { file: null, from: null });
});

test('a workspace root without a config is taken at its word, like project_dir', () => {
  // the regression roots exist for: the server started in another
  // repository judged the agent's source by that repository's config
  assert.deepEqual(lintConfigOf(finder('/cwd', '/corpus'), { rootDir: '/my-app', cwd: '/cwd', corpus: '/corpus' }), { file: null, from: 'roots' });
});

// ------------------------------------------------------- the tracker, in process ----

/* A server with the tracker and a client over a linked in-memory pair. The
 * client offers roots when `roots` is given: a function answering
 * roots/list (it may throw or never resolve). */
async function connected(t, { roots, listChanged = true, tracker = {} } = {}) {
  const server = new Server({ name: 'roots-test', version: '0' }, { capabilities: { tools: {} } });
  const tr = createRootsTracker(server, tracker);
  const client = new Client({ name: 'roots-client', version: '0' }, { capabilities: roots ? { roots: { listChanged } } : {} });
  let calls = 0;
  if (roots) {
    client.setRequestHandler(ListRootsRequestSchema, async () => {
      calls += 1;
      return roots();
    });
  }
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await server.connect(st);
  await client.connect(ct);
  t.after(async () => {
    await client.close().catch(() => {});
    await server.close().catch(() => {});
  });
  return { server, client, tracker: tr, calls: () => calls };
}

test('a client that offers roots is asked once; list_changed asks again', async (t) => {
  const { dir } = tmpTree(t);
  const first = dir('first', { ui5: '1.96' });
  const second = dir('second', { ui5: '1.120' });
  let current = [rootOf(dir('plain')), rootOf(first)];
  const c = await connected(t, { roots: () => ({ roots: current }) });
  assert.equal(await c.tracker.projectDir(), first);
  assert.equal(await c.tracker.projectDir(), first);
  assert.equal(c.calls(), 1, 'the answer is kept while the client announces no change');
  current = [rootOf(second)];
  await c.client.sendRootsListChanged();
  // the notification is delivered asynchronously; wait for the handler, not the clock
  for (let i = 0; i < 100 && c.tracker.stats.changed === 0; i++) await new Promise((r) => setImmediate(r));
  assert.equal(c.tracker.stats.changed, 1);
  assert.equal(await c.tracker.projectDir(), second, 'the changed roots are read');
  assert.equal(c.calls(), 2);
});

test('a client without listChanged is asked again once the answer is old', async (t) => {
  const { dir } = tmpTree(t);
  const a = dir('a', {});
  let clock = 0;
  const c = await connected(t, { roots: () => ({ roots: [rootOf(a)] }), listChanged: false, tracker: { now: () => clock, ttlMs: 1000 } });
  assert.equal(await c.tracker.projectDir(), a);
  clock = 999;
  await c.tracker.projectDir();
  assert.equal(c.calls(), 1);
  clock = 1000;
  await c.tracker.projectDir();
  assert.equal(c.calls(), 2, 'roots that may change unannounced are not kept forever');
});

test('a client without roots is never asked', async (t) => {
  const c = await connected(t);
  assert.equal(await c.tracker.projectDir(), null);
  assert.equal(c.tracker.stats.asked, 0, 'roots/list is not sent to a client that did not declare the capability');
});

test('a client whose roots/list fails or never answers costs null, not the call', async (t) => {
  let clock = 0;
  const failing = await connected(t, { roots: () => { throw new Error('no roots today'); }, tracker: { now: () => clock, retryMs: 5000 } });
  assert.equal(await failing.tracker.projectDir(), null);
  assert.equal(await failing.tracker.projectDir(), null);
  assert.equal(failing.calls(), 1, 'a failure is remembered for a while, not asked on every call');
  clock = 5000;
  assert.equal(await failing.tracker.projectDir(), null);
  assert.equal(failing.calls(), 2, 'and asked again after it');

  const silent = await connected(t, { roots: () => new Promise(() => {}), tracker: { timeoutMs: 50 } });
  assert.equal(await silent.tracker.projectDir(), null, 'a timeout answers null');
  assert.equal(silent.tracker.stats.failed, 1);
});

test('a root list with nothing usable answers null', async (t) => {
  const c = await connected(t, { roots: () => ({ roots: [] }) });
  assert.equal(await c.tracker.projectDir(), null);
});

// ------------------------------------------------------- lintOptionsFor ----

test('lintOptionsFor takes the root\'s config, project_dir before it, the cwd after a failing tracker', { skip: !HAVE_LINTER && 'linter sibling not found' }, async (t) => {
  const { dir } = tmpTree(t);
  const root = dir('root', { ui5: '1.96' });
  const named = dir('named', { ui5: '1.120' });
  let asked = 0;
  const roots = { projectDir: async () => { asked += 1; return root; } };
  const byRoot = await lintOptionsFor({}, { roots });
  assert.equal(byRoot.configFile, path.join(root, 'abap2ui5lint.jsonc'));
  assert.equal(byRoot.configFrom, 'roots');
  assert.equal(byRoot.opt.minUi5, '1.96');

  asked = 0;
  const byName = await lintOptionsFor({ project_dir: named }, { roots });
  assert.equal(byName.configFrom, 'project_dir');
  assert.equal(byName.opt.minUi5, '1.120');
  assert.equal(asked, 0, 'a call that names its project does not ask the client');

  const broken = { projectDir: async () => { throw new Error('boom'); } };
  const fallback = await lintOptionsFor({}, { roots: broken });
  assert.notEqual(fallback.configFrom, 'roots', 'a throwing tracker falls through to the working directory');
});

// --------------------------------------------------------- over stdio ----

/* The real server: started in a directory whose config says 1.120, with a
 * client whose workspace root says 1.96. validate_view must name the root's
 * file - and the cwd's for a client without roots. */
test('validate_view over stdio judges by the client\'s workspace root', { skip: !HAVE_LINTER && 'linter sibling not found', timeout: 60_000 }, async (t) => {
  const { dir } = tmpTree(t);
  const started = dir('started-here', { ui5: '1.120' });
  const project = dir('project', { ui5: '1.96' });
  const env = { ...process.env, A2UI5_MCP_REMOTE: '0' };
  const xml = '<mvc:View xmlns:mvc="sap.ui.core.mvc" xmlns="sap.m"><Text text="x"/></mvc:View>';
  const run = async (capabilities, onRoots, args = {}) => {
    const transport = new StdioClientTransport({ command: process.execPath, args: [path.join(ROOT, 'server.mjs')], cwd: started, env, stderr: 'ignore' });
    const client = new Client({ name: 'roots-stdio', version: '0' }, { capabilities });
    if (onRoots) client.setRequestHandler(ListRootsRequestSchema, onRoots);
    await client.connect(transport);
    try {
      const res = await client.callTool({ name: 'validate_view', arguments: { xml, render: false, ...args } });
      assert.ok(!res.isError, res.content[0].text);
      return JSON.parse(res.content[0].text);
    } finally {
      await client.close();
    }
  };
  const withRoots = await run({ roots: { listChanged: true } }, async () => ({ roots: [rootOf(project, 'project')] }));
  assert.equal(withRoots.config, path.join(project, 'abap2ui5lint.jsonc'));
  assert.equal(withRoots.configFrom, 'roots');

  const without = await run({}, null);
  assert.equal(without.config, path.join(started, 'abap2ui5lint.jsonc'), 'no roots: the working directory, as before');
  assert.equal(without.configFrom, 'cwd');

  const failing = await run({ roots: {} }, async () => { throw new Error('roots unavailable'); });
  assert.equal(failing.configFrom, 'cwd', 'a failing roots/list falls through to the working directory');

  const named = await run({ roots: {} }, async () => ({ roots: [rootOf(project)] }), { project_dir: started });
  assert.equal(named.configFrom, 'project_dir');
});
