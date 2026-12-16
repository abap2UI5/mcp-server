// The size of tools/list: a budget per tool and for the whole list, and the
// long text of every tool kept in lib/tool-help.mjs. Sibling-free: both are data.
//
// WHY: every client sends the whole tool list with every turn. On 1.5.0 it was
// about 72,000 characters of JSON (name, description, input schema) - some
// 18,000 tokens paid in every request of every session, most of it edge cases
// an agent needs once. The descriptions were cut to what picks the tool and
// calls it, and the rest moved to tool_help. Without a number in a test the
// list grows back one helpful sentence at a time; these numbers are that gate.
// Raise one only for a reason the short text cannot do without, and move
// anything longer into lib/tool-help.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TOOLS } from '../lib/tools.mjs';
import { TOOL_HELP, toolHelp, helpPointer } from '../lib/tool-help.mjs';

/** What a client receives per tool, in characters of JSON. */
const size = (t) => JSON.stringify({ name: t.name, description: t.description, inputSchema: t.inputSchema }).length;

const TOTAL_BUDGET = 32_000;
const TOOL_BUDGET = 1_400;
const DESCRIPTION_BUDGET = 450;
const ARGUMENT_BUDGET = 130;
/* interact_app declares the fields of an action step in its schema - a
 * client validates the script against them, so they stay. */
const TOOL_BUDGET_EXCEPTIONS = { interact_app: 3_000 };

test('tools/list stays inside its total budget', () => {
  const total = TOOLS.reduce((n, t) => n + size(t), 0);
  assert.ok(total <= TOTAL_BUDGET, `tools/list is ${total} characters of JSON, the budget is ${TOTAL_BUDGET} - move detail into lib/tool-help.mjs`);
});

test('every tool stays inside its own budget', () => {
  for (const t of TOOLS) {
    const budget = TOOL_BUDGET_EXCEPTIONS[t.name] || TOOL_BUDGET;
    assert.ok(size(t) <= budget, `${t.name} is ${size(t)} characters of JSON, the budget is ${budget}`);
    assert.ok(t.description.length <= DESCRIPTION_BUDGET,
      `${t.name}: a description of ${t.description.length} characters, the budget is ${DESCRIPTION_BUDGET}`);
  }
});

test('every argument description is a short phrase', () => {
  const walk = (props, where) => {
    for (const [k, p] of Object.entries(props || {})) {
      if (p.description) {
        assert.ok(p.description.length <= ARGUMENT_BUDGET,
          `${where}.${k}: ${p.description.length} characters, the budget is ${ARGUMENT_BUDGET}`);
      }
      if (p.items && p.items.properties) walk(p.items.properties, `${where}.${k}[]`);
    }
  };
  for (const t of TOOLS) walk(t.inputSchema.properties, t.name);
});

test('every tool has its long text in lib/tool-help.mjs, and every entry names a tool and its arguments', () => {
  const names = new Set(TOOLS.map((t) => t.name));
  for (const name of names) {
    assert.ok(TOOL_HELP[name] && TOOL_HELP[name].details.length > 60, `${name} has no long text in lib/tool-help.mjs`);
  }
  for (const [name, entry] of Object.entries(TOOL_HELP)) {
    assert.ok(names.has(name), `lib/tool-help.mjs has an entry for ${name}, which is no tool`);
    const t = TOOLS.find((x) => x.name === name);
    for (const arg of Object.keys(entry.arguments || {})) {
      const [top, field] = arg.split('[].');
      const prop = (t.inputSchema.properties || {})[top];
      assert.ok(prop, `lib/tool-help.mjs: ${name} has no argument ${top}`);
      if (field) assert.ok(prop.items && prop.items.properties && prop.items.properties[field], `lib/tool-help.mjs: ${name}.${top} has no field ${field}`);
    }
  }
});

test('tool_help answers the long text, refuses an unknown name, and errors point at it', () => {
  assert.equal(toolHelp('interact_app').tool, 'interact_app');
  assert.match(toolHelp('interact_app').details, /keep_open/);
  assert.equal(toolHelp('no_such_tool'), null);
  assert.equal(toolHelp('constructor'), null, 'an inherited property is no tool');
  assert.match(helpPointer('build_backend'), /tool_help \{ "tool": "build_backend" \}/);
  assert.equal(helpPointer('tool_help'), null);
  assert.equal(helpPointer('system_status'), null);
});
