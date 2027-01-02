// "A wrong argument is answered in words" as something a test can fail on.
//
// A model gets an argument's type wrong more often than its name: a number
// where the class name belongs, a string for a flag, null for everything it
// has no value for, a list where one value is asked. Every tool has to answer
// that with a sentence (or with its defaults) - never with the text of an
// exception that escaped an argument it did not check: "Cannot read
// properties of null", "x.trim is not a function", a stack frame. The guard
// around the dispatch (test/answer-guard.test.mjs) turns such an escape into a
// tool error, so it would not take the server down; it would still be an
// answer nobody can act on.
//
// The sweep calls EVERY listed tool with each of its arguments swapped to a
// wrong type, all of them null, all of them a nested list, and all of them
// hostile values (a path that climbs, a NUL byte, a huge number). It reads
// the arguments from tools/list, so a new tool is covered the day it is
// listed.
//
// Runs everywhere: with the siblings cloned the calls reach further into each
// tool, without them they stop at the missing checkout - both are answers.
// Offline, a workspace of its own, no system mode. A tool that would start
// real work on an argument set it accepts (a build on all-null arguments is a
// build with the defaults) is left out of that one set, named below.
//
// Below the sweep: the right value under the name ANOTHER tool of this server
// uses for it (class for class_name, source for abap_source) is taken as meant.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { TOOLS } from '../lib/tools.mjs';
import { SYSTEM_TOOLS, SYSTEM_WRITE_TOOLS } from '../lib/system-tools.mjs';
import { ARG_SYNONYMS, renamedArgs, checkStringArgs } from '../lib/args.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/* What an escaped exception looks like in an answer. Deliberately narrow: the
 * knowledge tools answer documentation that talks ABOUT a TypeError or NaN,
 * which is no defect - an engine's own message, or a stack frame, is. */
export const ESCAPED = new RegExp([
  '\\b(?:Type|Reference|Range|Syntax)Error: ',
  'Cannot read propert(?:y|ies) of (?:undefined|null)',
  'Cannot destructure ',
  'Cannot convert (?:undefined|null|a Symbol|object) to ',
  // an engine names the expression: at the start, or after the prefix a tool put before the message
  '(?:^|: |\\()[\\w.$\\]\\[]+ is not (?:a function|iterable|a constructor)\\b',
  '\\bis not defined\\b',
  '\\n\\s+at (?:async )?[^\\n]*\\((?:file|node):',
  '^\\[object Object\\]$',
].join('|'), 'm');

const KINDS = {
  swap: (t) => (t === 'string' ? 42 : t === 'number' || t === 'integer' ? 'many' : t === 'boolean' ? 'yes' : t === 'array' ? { a: 1 } : t === 'object' ? 'text' : 7),
  null: () => null,
  nested: () => [[]],
  hostile: (t) => (t === 'string' ? `${'../'.repeat(40)}x\u0000y` : t === 'number' || t === 'integer' ? -1e12 : t === 'array' ? Array(50).fill('') : t === 'object' ? { constructor: 1, length: -1 } : 'true'),
};

/* Accepted argument sets that start real work: all-null is every default. */
const STARTS_WORK = { build_backend: ['null'], build_static: ['null'], verify_project: ['null'] };

const argsOf = (tool, kind) => Object.fromEntries(Object.entries(tool.inputSchema.properties || {})
  .map(([name, p]) => [name, KINDS[kind](Array.isArray(p.type) ? p.type[0] : p.type)]));

test('the pattern tells an escaped exception from documentation that mentions one', () => {
  for (const escaped of [
    "TypeError: Cannot read properties of null (reading 'trim')",
    'args.class_name.trim is not a function',
    'x is not iterable',
    'classNameOf is not defined',
    'failed\n    at handle (file:///srv/lib/handlers.mjs:12:3)',
    '[object Object]',
  ]) assert.match(escaped, ESCAPED, escaped);
  for (const fine of [
    'a call to a missing method is a TypeError there',
    'its modulo NaN and throws nothing',
    'class_name is required: the app class to run',
    'the view is not a function of the model alone',
    'unknown tool: no_such_tool',
  ]) assert.doesNotMatch(fine, ESCAPED, fine);
});

test('every tool answers wrong-typed, null, nested and hostile arguments in words, never with an escaped exception', { timeout: 10 * 60_000 }, async () => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'a2ui5-wrong-args-'));
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(ROOT, 'server.mjs')],
    stderr: 'ignore',
    // another port than the suites that boot a backend: the files run in parallel
    env: { ...process.env, A2UI5_MCP_WORKSPACE: ws, A2UI5_MCP_OFFLINE: '1', A2UI5_MCP_SYSTEM_URL: '', A2UI5_MCP_PORT: '4493', A2UI5_MCP_TOOLS: '' },
  });
  const client = new Client({ name: 'wrong-arguments', version: '0' }, { capabilities: {} });
  await client.connect(transport);
  try {
    const { tools } = await client.listTools();
    assert.ok(tools.length > 30, 'the whole surface is listed');
    const escaped = [];
    let calls = 0;
    for (const tool of tools) {
      for (const kind of Object.keys(KINDS)) {
        if ((STARTS_WORK[tool.name] || []).includes(kind)) continue;
        if (!Object.keys(tool.inputSchema.properties || {}).length && kind !== 'swap') continue; // no arguments: one call says it
        calls += 1;
        let text;
        try {
          const res = await client.callTool({ name: tool.name, arguments: argsOf(tool, kind) }, undefined, { timeout: 90_000 });
          text = (res.content || []).map((c) => (c.type === 'text' ? c.text : '')).join('\n');
          if (!text.trim() && !(res.content || []).some((c) => c.type !== 'text')) escaped.push(`${tool.name} (${kind}): an empty answer`);
        } catch (e) {
          // a protocol error or a timeout is no answer at all
          escaped.push(`${tool.name} (${kind}): ${String(e && e.message).slice(0, 200)}`);
          continue;
        }
        const hit = ESCAPED.exec(text);
        if (hit) escaped.push(`${tool.name} (${kind}): ...${text.slice(Math.max(0, hit.index - 120), hit.index + 160).replace(/\s+/g, ' ')}...`);
      }
    }
    assert.ok(calls > 100, `${calls} calls - the sweep shrank`);
    assert.deepEqual(escaped, [], 'an argument a tool did not check reached code that assumed its type');
    // and the server is still there to answer
    const after = await client.callTool({ name: 'setup_status', arguments: {} });
    assert.ok(!after.isError);
  } finally {
    await client.close().catch(() => {});
    fs.rmSync(ws, { recursive: true, force: true, maxRetries: 5 });
  }
});

/* The other half of "a model gets an argument wrong": the right value under
 * the name another tool of this server uses for it (lib/args.mjs
 * ARG_SYNONYMS). Taken as meant when there is no doubt, refused when the call
 * says two things. */
test('renamedArgs: a synonym becomes the one name of its group the tool declares - and only then', () => {
  const tool = (props) => ({ name: 't', inputSchema: { type: 'object', properties: Object.fromEntries(props.map((p) => [p, { type: 'string' }])) } });
  const deploy = tool(['class_name', 'abap_source', 'file']);
  assert.deepEqual(renamedArgs(deploy, { class: 'zcl_x', source: 'CLASS' }), { class_name: 'zcl_x', abap_source: 'CLASS' });
  assert.deepEqual(renamedArgs(deploy, { app: 'zcl_x', file: 'a.abap' }), { class_name: 'zcl_x', file: 'a.abap' });
  assert.deepEqual(renamedArgs(tool(['class', 'files']), { class_name: 'zcl_x' }), { class: 'zcl_x' });
  assert.deepEqual(renamedArgs(tool(['app']), { class_name: 'zcl_x' }), { app: 'zcl_x' });
  // nothing to rename: the same object, untouched
  const exact = { class_name: 'zcl_x' };
  assert.equal(renamedArgs(deploy, exact), exact);
  // the declared name given as well, or two synonyms: a call that says two things - left for the refusal
  const both = { class_name: 'zcl_a', class: 'zcl_b' };
  assert.equal(renamedArgs(deploy, both), both);
  assert.throws(() => checkStringArgs(deploy, renamedArgs(deploy, both)), /has no argument 'class'/);
  const two = { class: 'zcl_a', app: 'zcl_b' };
  assert.equal(renamedArgs(deploy, two), two);
  // a tool that declares none of a group, a name outside the groups, a typo: never guessed at
  assert.deepEqual(renamedArgs(tool(['query']), { class: 'x' }), { class: 'x' });
  assert.deepEqual(renamedArgs(deploy, { classname: 'x', src: 'y' }), { classname: 'x', src: 'y' });
  // the value is passed on as it is - its type is the check's business
  assert.throws(() => checkStringArgs(deploy, renamedArgs(deploy, { class: 42 })), /class_name must be a string, not 42/);
  for (const odd of [null, undefined, 'text', [1]]) assert.equal(renamedArgs(deploy, odd), odd);
  assert.equal(renamedArgs(null, exact), exact);
});

test('no tool declares two names of one synonym group - or the rename would have to choose', () => {
  for (const t of [...TOOLS, ...SYSTEM_TOOLS, ...SYSTEM_WRITE_TOOLS]) {
    for (const group of ARG_SYNONYMS) {
      const declared = group.filter((k) => Object.prototype.hasOwnProperty.call(t.inputSchema.properties || {}, k));
      assert.ok(declared.length <= 1, `${t.name} declares ${declared.join(' and ')}: a synonym of the two is ambiguous - take one out of ARG_SYNONYMS or rename the argument`);
    }
  }
});

test('over stdio: scaffold_app takes class_name for class, validate_view takes source for abap_source; two names for one thing are refused', async () => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'a2ui5-synonyms-'));
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(ROOT, 'server.mjs')],
    stderr: 'ignore',
    env: { ...process.env, A2UI5_MCP_WORKSPACE: ws, A2UI5_MCP_OFFLINE: '1', A2UI5_MCP_SYSTEM_URL: '', A2UI5_MCP_PORT: '4494', A2UI5_MCP_TOOLS: '' },
  });
  const client = new Client({ name: 'synonyms', version: '0' }, { capabilities: {} });
  await client.connect(transport);
  const text = (res) => (res.content || []).map((c) => c.text || '').join('\n');
  try {
    // the same call under the declared name and under the synonym: the same answer
    const declared = await client.callTool({ name: 'scaffold_app', arguments: { class: 'zcl_syn_hello' } });
    const synonym = await client.callTool({ name: 'scaffold_app', arguments: { class_name: 'zcl_syn_hello' } });
    assert.equal(text(synonym), text(declared));
    assert.doesNotMatch(text(synonym), /has no argument/);
    // without an app-template checkout the answer is the missing checkout - of both calls
    if (!declared.isError) assert.match(text(synonym), /zcl_syn_hello/i);
    // the source: whatever this setup answers for it (a linter may be missing), it is the declared name's answer
    const abap = 'CLASS zcl_syn DEFINITION PUBLIC.\nENDCLASS.\nCLASS zcl_syn IMPLEMENTATION.\nENDCLASS.\n';
    const view = await client.callTool({ name: 'validate_view', arguments: { source: abap } });
    assert.equal(text(view), text(await client.callTool({ name: 'validate_view', arguments: { abap_source: abap } })));
    assert.doesNotMatch(text(view), /has no argument/);
    // both names: which one is meant is not the server's to decide
    const both = await client.callTool({ name: 'scaffold_app', arguments: { class: 'zcl_a', class_name: 'zcl_b' } });
    assert.equal(both.isError, true);
    assert.match(text(both), /scaffold_app has no argument 'class_name'/);
    // a name no tool of this server uses stays unknown
    const typo = await client.callTool({ name: 'scaffold_app', arguments: { classname: 'zcl_a' } });
    assert.match(text(typo), /scaffold_app has no argument 'classname' - its arguments: /);
  } finally {
    await client.close().catch(() => {});
    fs.rmSync(ws, { recursive: true, force: true, maxRetries: 5 });
  }
});
