/*
 * A2UI5_MCP_TOOLS (lib/toolsets.mjs): the tool list narrowed to the groups
 * a setup uses.
 *
 * The pure half (what a value selects, what it reports) and the wiring over
 * stdio: the list, the refusal of a switched-off tool by name, setup_status
 * saying what is off, and a stage of verify_app that still runs with its
 * group off.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { TOOLS, TOOL_NAMES } from '../lib/tools.mjs';
import { HANDLER_GROUPS } from '../lib/handlers.mjs';
import { serverInstructions } from '../lib/instructions.mjs';
import { TOOLSETS, ALWAYS_ON, TOOLSET_ENV, parseToolsets, selectTools, switchedOffMessage, toolsetNote, toolsetOf } from '../lib/toolsets.mjs';

const ROOT = path.join(import.meta.dirname, '..');

test('the groups are the handler modules\' groups, and together every tool once', () => {
  const byHandlers = Object.fromEntries(Object.entries(HANDLER_GROUPS).map(([g, h]) => [g, Object.keys(h).sort()]));
  const byToolsets = Object.fromEntries(Object.entries(TOOLSETS).map(([g, t]) => [g, [...t].sort()]));
  assert.deepEqual(byToolsets, byHandlers);
  const all = Object.values(TOOLSETS).flat();
  assert.deepEqual([...all].sort(), [...TOOL_NAMES].sort());
  assert.equal(new Set(all).size, all.length, 'a tool in two groups');
  for (const name of ALWAYS_ON) assert.ok(TOOL_NAMES.includes(name), `${name} is always on and no tool`);
  assert.equal(toolsetOf('run_app'), 'run');
  assert.equal(toolsetOf('nope'), null);
});

test('unset or blank selects every tool', () => {
  for (const v of [undefined, null, '', '   ']) {
    const s = parseToolsets(v);
    assert.equal(s.set, false);
    assert.equal(selectTools(TOOLS, s), TOOLS);
  }
  assert.equal(toolsetNote({}), null);
});

test('groups and tool names select their tools, setup_status and tool_help stay', () => {
  const s = parseToolsets(' knowledge , view,run_app ,view');
  assert.deepEqual(s.groups, ['knowledge', 'view']);
  assert.deepEqual(s.tools, ['run_app']);
  assert.deepEqual(s.problems, []);
  const names = selectTools(TOOLS, s).map((t) => t.name);
  assert.deepEqual([...names].sort(), [...new Set([...TOOLSETS.knowledge, ...TOOLSETS.view, 'run_app', ...ALWAYS_ON])].sort());
  // the list keeps the order of the TOOLS array
  assert.deepEqual(names, TOOLS.map((t) => t.name).filter((n) => names.includes(n)));
  assert.ok(JSON.stringify(selectTools(TOOLS, s)).length < JSON.stringify(TOOLS).length / 2, 'the narrowed list is under half the whole');
});

test('a name that is neither a group nor a tool is reported, and the rest still decides', () => {
  const s = parseToolsets('view,Knowledge,nonsense');
  assert.deepEqual(s.groups, ['view']);
  assert.equal(s.problems.length, 2);
  assert.match(s.problems[0], /'Knowledge' is neither a tool group \(knowledge, .*\) nor a tool/);
  assert.deepEqual([...s.names].sort(), [...new Set([...TOOLSETS.view, ...ALWAYS_ON])].sort());
  // nothing valid: the always-on tools alone, never every tool after all
  assert.deepEqual([...parseToolsets('nonsense').names].sort(), [...ALWAYS_ON].sort());
});

test('the refusal and the status name the variable, the group and what is off', () => {
  const s = parseToolsets('knowledge');
  const msg = switchedOffMessage('run_app', s);
  assert.match(msg, /run_app is switched off: A2UI5_MCP_TOOLS=knowledge/);
  assert.match(msg, /its group `run`/);
  const note = toolsetNote({ [TOOLSET_ENV]: 'knowledge,bogus' });
  assert.equal(note.from, 'A2UI5_MCP_TOOLS=knowledge,bogus');
  assert.deepEqual(note.groups, ['knowledge']);
  assert.deepEqual(note.switchedOff.view, TOOLSETS.view);
  assert.deepEqual(note.switchedOff.backend, TOOLSETS.backend.filter((t) => t !== 'setup_status'));
  assert.ok(!('knowledge' in note.switchedOff));
  assert.equal(note.problems.length, 1);
});

test('the narrowed instructions say so and stay within their budget', () => {
  const text = serverInstructions({ narrowed: true });
  assert.match(text, /A2UI5_MCP_TOOLS narrows the tool list/);
  assert.ok(text.length < 2500, `instructions of ${text.length} characters`);
  assert.doesNotMatch(serverInstructions(), /A2UI5_MCP_TOOLS/);
  assert.doesNotMatch(serverInstructions({ system: true, narrowed: true }), /A2UI5_MCP_TOOLS/);
});

async function withServer(env, run) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(ROOT, 'server.mjs')],
    env: { ...process.env, A2UI5_MCP_REMOTE: '0', ...env },
    stderr: 'ignore',
  });
  const client = new Client({ name: 'toolsets-test', version: '0' }, { capabilities: {} });
  await client.connect(transport);
  try {
    return await run(client);
  } finally {
    await client.close();
  }
}

test('over stdio: the list is narrowed, a switched-off tool is refused by name, setup_status says what is off', async () => {
  await withServer({ [TOOLSET_ENV]: 'view,bogus' }, async (client) => {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name).sort(), [...new Set([...TOOLSETS.view, ...ALWAYS_ON])].sort());
    assert.match(client.getInstructions(), /A2UI5_MCP_TOOLS narrows the tool list/);

    const off = await client.callTool({ name: 'build_log', arguments: {} });
    assert.equal(off.isError, true);
    assert.match(off.content[0].text, /build_log is switched off: A2UI5_MCP_TOOLS=view,bogus/);
    assert.match(off.content[0].text, /its group `backend`/);

    const unknown = await client.callTool({ name: 'no_such_tool', arguments: {} });
    assert.equal(unknown.isError, true);
    assert.match(unknown.content[0].text, /unknown tool: no_such_tool/);

    const status = JSON.parse((await client.callTool({ name: 'setup_status', arguments: {} })).content[0].text);
    assert.equal(status.tools.from, 'A2UI5_MCP_TOOLS=view,bogus');
    assert.deepEqual(status.tools.groups, ['view']);
    assert.equal(status.tools.problems.length, 1);
    assert.ok(status.tools.switchedOff.run.includes('run_app'));

    const help = await client.callTool({ name: 'tool_help', arguments: { tool: 'run_app' } });
    assert.ok(!help.isError, 'tool_help stays on and answers for a switched-off tool too');
  });
});

test('over stdio: without the variable every tool is listed and setup_status has no tools entry', async () => {
  await withServer({ [TOOLSET_ENV]: '' }, async (client) => {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name), TOOLS.map((t) => t.name));
    assert.doesNotMatch(client.getInstructions(), /A2UI5_MCP_TOOLS/);
    const status = JSON.parse((await client.callTool({ name: 'setup_status', arguments: {} })).content[0].text);
    assert.ok(!('tools' in status));
  });
});
