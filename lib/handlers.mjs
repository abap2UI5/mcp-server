/*
 * handlers - the door to the tool handlers: every group registered, and the
 * dispatch (handle) over the one map.
 *
 * server.mjs and the tests import this file and nothing else of the
 * handlers, the way lib/runtime.mjs is the door to the expensive half. The
 * handlers used to be one switch of 1,800 lines inside server.mjs, a file
 * that connects the stdio transport when it is imported - so a handler could
 * only be reached by booting the server. Now each is a function of
 * (args, ctx) in the module of its group, and a test calls it in-process.
 *
 * | Module | Tools |
 * | --- | --- |
 * | handlers-knowledge.mjs | capabilities, examples, read_example, app_guide, api_reference, generation_rules, docs_search, addons, pitfalls, scope_of, tool_help |
 * | handlers-project.mjs | scaffold_app, add_agent_setup, playground_link, report_issue, migrate_report |
 * | handlers-deploy.mjs | deploy_app, lint_abap, deploy_folder, read_app, remove_app, test_data |
 * | handlers-view.mjs | validate_view, fix_view, screenshot_view |
 * | handlers-backend.mjs | setup_status, build_backend, build_log, backend, run_unit_tests, build_static |
 * | handlers-run.mjs | run_app, interact_app, call_handler |
 * | handlers-app.mjs | app_list, app_start, app_describe, app_act, flow_record, flow_run |
 * | handlers-verify.mjs | verify_app, verify_project |
 *
 * The system mode's handlers are lib/handlers-system.mjs - another surface
 * with tool names of its own, made per configuration, not registered here.
 *
 * A new tool: its entry in TOOLS (lib/tools.mjs), its method in the group it
 * belongs to. test/handlers.test.mjs fails when a tool has no handler or a
 * handler no tool.
 */
import { HANDLERS, registerHandlers, handle } from './handler-registry.mjs';
import { handlers as knowledge } from './handlers-knowledge.mjs';
import { handlers as project } from './handlers-project.mjs';
import { handlers as deploy } from './handlers-deploy.mjs';
import { handlers as view } from './handlers-view.mjs';
import { handlers as backend } from './handlers-backend.mjs';
import { handlers as run } from './handlers-run.mjs';
import { handlers as app } from './handlers-app.mjs';
import { handlers as verify } from './handlers-verify.mjs';

/** The groups by name - what each module holds, for the tests and the docs. */
export const HANDLER_GROUPS = { knowledge, project, deploy, view, backend, run, app, verify };

for (const group of Object.values(HANDLER_GROUPS)) registerHandlers(group);

export { HANDLERS, handle };
