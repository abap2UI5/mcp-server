/*
 * toolsets - A2UI5_MCP_TOOLS: the sandbox surface narrowed to the tool
 * groups a setup uses.
 *
 * WHY: every client that does not load tools on demand sends the whole
 * tools/list with every turn - some 8,000 tokens for the 42 tools, in every
 * request of every session. A setup that only asks the knowledge tools and
 * validates views pays for the build, run and migration tools it never
 * calls. The descriptions were cut once already (lib/tool-help.mjs); this is
 * the other half: fewer tools for who wants fewer.
 *
 * The groups are the handler modules' (lib/handlers.mjs) - one grouping, and
 * test/toolsets.test.mjs holds the two to each other. A module of its own,
 * without an import of the handlers: server.mjs decides the surface before a
 * handler is needed, and a test reads the groups without loading Playwright's
 * callers.
 *
 * Rules:
 * - Unset (or empty) is every tool - nothing changes for a setup that does
 *   not set it.
 * - A comma-separated list of GROUP names and TOOL names; blanks around a
 *   name are ignored, case is not (as every enumerated value here).
 * - setup_status and tool_help are always on: the first says what is
 *   switched off and why, the second is where every error points.
 * - A set variable is authoritative: a name that is neither a group nor a
 *   tool is reported (setup_status, the startup diagnostic) and the rest of
 *   the list still decides - never "every tool after all".
 * - Only the LIST is narrowed. verify_app still runs its deploy, build and
 *   boot stages with the `deploy` group off: a stage is a handler call, not
 *   a tool the agent chose.
 */

export const TOOLSET_ENV = 'A2UI5_MCP_TOOLS';

/** The groups, by the handler module that holds their tools. */
export const TOOLSETS = {
  knowledge: ['capabilities', 'examples', 'read_example', 'app_guide', 'api_reference', 'generation_rules', 'docs_search', 'addons', 'pitfalls', 'scope_of', 'tool_help'],
  project: ['scaffold_app', 'add_agent_setup', 'playground_link', 'report_issue', 'migrate_report'],
  deploy: ['deploy_app', 'lint_abap', 'deploy_folder', 'read_app', 'remove_app', 'test_data'],
  view: ['validate_view', 'fix_view', 'screenshot_view'],
  backend: ['setup_status', 'build_backend', 'build_log', 'backend', 'run_unit_tests', 'build_static'],
  run: ['run_app', 'interact_app', 'call_handler'],
  app: ['app_list', 'app_start', 'app_describe', 'app_act', 'flow_record', 'flow_run'],
  verify: ['verify_app', 'verify_project'],
};

/** On whatever the variable says. */
export const ALWAYS_ON = ['setup_status', 'tool_help'];

/** The group a tool belongs to, or null. */
export function toolsetOf(name) {
  for (const [group, tools] of Object.entries(TOOLSETS)) if (tools.includes(name)) return group;
  return null;
}

/**
 * What a value of the variable selects. Pure.
 * `{ set: false }` for an unset or blank value; otherwise `{ set: true,
 * value, groups, tools, names, problems }` - `names` the Set of tool names
 * that stay listed, `problems` one sentence per entry that named nothing.
 */
export function parseToolsets(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return { set: false };
  const groups = [];
  const tools = [];
  const problems = [];
  const names = new Set(ALWAYS_ON);
  const known = new Set(Object.values(TOOLSETS).flat());
  for (const entry of raw.split(',').map((s) => s.trim()).filter(Boolean)) {
    if (Object.prototype.hasOwnProperty.call(TOOLSETS, entry)) {
      if (!groups.includes(entry)) groups.push(entry);
      for (const t of TOOLSETS[entry]) names.add(t);
    } else if (known.has(entry)) {
      if (!tools.includes(entry)) tools.push(entry);
      names.add(entry);
    } else {
      problems.push(`'${entry.slice(0, 40)}' is neither a tool group (${Object.keys(TOOLSETS).join(', ')}) nor a tool`);
    }
  }
  return { set: true, value: raw, groups, tools, names, problems };
}

/** The tools of `all` the selection keeps, in their order. */
export function selectTools(all, selection) {
  if (!selection || !selection.set) return all;
  return all.filter((t) => selection.names.has(t.name));
}

/** The refusal of a call to a tool the variable switched off. */
export function switchedOffMessage(name, selection) {
  const group = toolsetOf(name);
  return `${name} is switched off: ${TOOLSET_ENV}=${selection.value} lists only `
    + `${[...selection.groups, ...selection.tools].join(', ') || 'nothing'} (setup_status and tool_help are always on). `
    + `Add ${group ? `its group \`${group}\` or ` : ''}the tool's name to the variable and restart the server, or unset it for every tool.`;
}

/**
 * setup_status' `tools` entry and the startup diagnostic: what the variable
 * selected, what it switched off and what it could not read. Null when the
 * variable is not set.
 */
export function toolsetNote(env = process.env) {
  const selection = parseToolsets(env[TOOLSET_ENV]);
  if (!selection.set) return null;
  const off = Object.entries(TOOLSETS)
    .map(([group, tools]) => [group, tools.filter((t) => !selection.names.has(t))])
    .filter(([, tools]) => tools.length);
  return {
    from: `${TOOLSET_ENV}=${selection.value}`,
    groups: selection.groups,
    ...(selection.tools.length ? { tools: selection.tools } : {}),
    listed: selection.names.size,
    ...(off.length ? { switchedOff: Object.fromEntries(off) } : {}),
    ...(selection.problems.length ? { problems: selection.problems } : {}),
    note: 'only the tool list is narrowed - verify_app and verify_project still run every stage; unset the variable for every tool',
  };
}
