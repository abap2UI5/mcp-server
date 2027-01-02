/*
 * The tool handlers as modules (lib/handlers.mjs): one handler per tool,
 * reachable without booting the server.
 *
 * The handlers were one switch inside server.mjs, which connects the stdio
 * transport when it is imported - so nothing could call one in-process, and
 * nothing said when a tool of the TOOLS array had no case. Both are pinned
 * here: the map and the surface name the same tools, and a handler answers a
 * call made straight from a test.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { TOOL_NAMES } from '../lib/tools.mjs';
import { HANDLERS, HANDLER_GROUPS, handle } from '../lib/handlers.mjs';
import { registerHandlers } from '../lib/handler-registry.mjs';

const ROOT = path.join(import.meta.dirname, '..');

test('every tool has exactly one handler, and every handler is a tool', () => {
  assert.deepEqual([...HANDLERS.keys()].sort(), [...TOOL_NAMES].sort());
  const seen = new Map();
  for (const [group, handlers] of Object.entries(HANDLER_GROUPS)) {
    for (const name of Object.keys(handlers)) {
      assert.ok(!seen.has(name), `${name} is in ${seen.get(name)} and in ${group}`);
      seen.set(name, group);
    }
  }
  assert.equal(seen.size, TOOL_NAMES.length);
});

test('a second handler for one tool is refused, not taken', () => {
  assert.throws(() => registerHandlers({ tool_help: async () => null }), /two handlers for the tool tool_help/);
  assert.throws(() => registerHandlers({ not_a_function: 1 }), /is not a function/);
  assert.ok(!HANDLERS.has('not_a_function'));
});

test('a handler is called in-process: tool_help answers, an unknown tool is a tool error', async () => {
  const help = await handle('tool_help', { tool: 'run_app' });
  assert.ok(!help.isError, JSON.stringify(help).slice(0, 300));
  assert.match(help.content[0].text, /run_app/);
  const unknown = await handle('no_such_tool', {});
  assert.equal(unknown.isError, true);
  assert.match(unknown.content[0].text, /unknown tool: no_such_tool/);
});

test('a handler refuses a bad argument by throwing, as the dispatch expects', async () => {
  // the dispatch in server.mjs turns the throw into the tool error
  await assert.rejects(handle('build_log', { offset: 'abc' }), /offset/);
});

test('server.mjs holds the wiring and no handler: it stays the one place a tool result leaves', () => {
  const server = fs.readFileSync(path.join(ROOT, 'server.mjs'), 'utf8');
  assert.doesNotMatch(server, /^\s*case '/m, 'a tool handled inside server.mjs again - it belongs in lib/handlers-*.mjs');
  assert.match(server, /from '\.\/lib\/handlers\.mjs'/);
  for (const f of fs.readdirSync(path.join(ROOT, 'lib')).filter((n) => /^handlers?-.*\.mjs$/.test(n) || n === 'handlers.mjs')) {
    const src = fs.readFileSync(path.join(ROOT, 'lib', f), 'utf8');
    assert.doesNotMatch(src, /@modelcontextprotocol\/sdk/, `${f} imports the MCP SDK - a handler gets what it needs through ctx`);
  }
});
