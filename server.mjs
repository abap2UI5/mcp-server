#!/usr/bin/env node
/*
 * abap2UI5 MCP server — the generate -> deploy -> run -> LOOK loop for AI
 * coding agents, without an SAP system.
 *
 * Speaks MCP over stdio. Register it in any MCP client, e.g. Claude Code:
 *
 *   claude mcp add abap2ui5 -- node mcp-server/server.mjs
 *
 * The tool surface lives in lib/tools.mjs — the TOOLS array is the one list
 * of what this server offers, and each entry's description is its whole
 * documentation. This header used to carry a hand-written copy of that list;
 * it drifted (a missing remove_app row), so now it points instead of copying.
 *
 * The intended agent loop: examples/app_guide -> write the class (scaffold_app
 * first, when the user wants a project of their own rather than a class;
 * add_agent_setup, when the project exists but has no agent setup yet) ->
 * validate_view + screenshot_view (seconds, no system) -> deploy_app ->
 * build_backend -> run_app -> read the errors, LOOK at the running app ->
 * edit -> repeat.
 *
 * There are two ways to SEE a view here and they cost three orders of magnitude
 * apart. screenshot_view photographs the RECONSTRUCTED view in the linter's
 * render harness: seconds, no backend, no transpile, and it is blind to
 * everything that only exists at runtime (data from a SELECT, what an event
 * does). run_app boots the REAL app against the transpiled backend, which
 * costs a build first. Reach for the cheap one while writing the view and the
 * expensive one to prove the app.
 *
 * With A2UI5_MCP_SYSTEM_URL set the server is the other half instead: the
 * app tools against a REAL SAP system (lib/system.mjs, SYSTEM_TOOLS in
 * lib/system-tools.mjs) - lib/handlers-system.mjs.
 */
import path from 'path';
import fs from 'fs';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ListResourcesRequestSchema,
  ListResourceTemplatesRequestSchema,
  ReadResourceRequestSchema,
  ListPromptsRequestSchema,
  GetPromptRequestSchema,
  CompleteRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { readGuide, guideChapters } from './lib/guide.mjs';
import { resolveSamplesControls, SERVER_ROOT, resolveKey, RESOLVERS } from './lib/repos.mjs';
import { createRootsTracker } from './lib/roots.mjs';
import { FILE_TOOLS, sourceFromFile, resolveSourceFile } from './lib/source-file.mjs';
import { guardAnswer } from './lib/budget.mjs';
import { closeRenderers } from './lib/renderer.mjs';
import { closeLintWorker } from './lib/lint-host.mjs';
import { TOOLS } from './lib/tools.mjs';
import { helpPointer } from './lib/tool-help.mjs';
import { annotate, TOOL_ANNOTATIONS, SYSTEM_TOOL_ANNOTATIONS } from './lib/annotations.mjs';
import { serverInstructions } from './lib/instructions.mjs';
import { RESOURCES, RESOURCE_TEMPLATES, GUIDE_CHAPTER_TEMPLATE, readResource } from './lib/resources.mjs';
import { PROMPTS, getPrompt } from './lib/prompts.mjs';
import { REMOTE_TOOLS, resourceRepos } from './lib/remote.mjs';
import { checkStringArgs, renamedArgs } from './lib/args.mjs';
import { backendBuilt, stopBackend, closeBrowser, killChildren } from './lib/runtime.mjs';
import { toolsWithUi, uiEnabled } from './lib/mcp-app.mjs';
import { systemConfig, maskedUrl } from './lib/system.mjs';
import { SYSTEM_TOOLS, SYSTEM_WRITE_TOOLS } from './lib/system-tools.mjs';
import { writeConfig } from './lib/system-write.mjs';
import { toolError, hydrateRepos } from './lib/handler-helpers.mjs';
import { handle } from './lib/handlers.mjs';
import { TOOLSET_ENV, parseToolsets, selectTools, switchedOffMessage } from './lib/toolsets.mjs';
import { createSystemHandler } from './lib/handlers-system.mjs';

/* The SYSTEM MODE (lib/system.mjs): with A2UI5_MCP_SYSTEM_URL set, this
 * server is the app tools against a real SAP system and nothing else -
 * SYSTEM_TOOLS instead of TOOLS, no prompts (both orchestrate the sandbox
 * loop). The sandbox tools stay with a second registration of the server
 * without the variable; the two never share a tool name inside one server.
 * Read once: a desktop client restarts the server to change it. */
const SYSTEM = systemConfig(process.env);
/* The write half (lib/system-write.mjs) is a second opt-in on top of the
 * mode: without A2UI5_MCP_SYSTEM_WRITE=1 its tools are not listed, and a
 * call by name is refused before anything is sent. */
const SYSTEM_WRITE = writeConfig(process.env);
/* A2UI5_MCP_TOOLS (lib/toolsets.mjs): the sandbox surface narrowed to the
 * tool groups a setup uses - every client that loads no tool on demand pays
 * for the whole list in every turn. Unset is every tool. Not read in the
 * system mode, whose surface is a handful of tools already. */
const TOOLSET = SYSTEM ? { set: false } : parseToolsets(process.env[TOOLSET_ENV]);
/* Each surface with its annotations (lib/annotations.mjs): what a client reads
 * to decide whether a call needs the user's approval. */
const ACTIVE_TOOLS = SYSTEM
  ? annotate(SYSTEM_WRITE.enabled ? [...SYSTEM_TOOLS, ...SYSTEM_WRITE_TOOLS] : SYSTEM_TOOLS, SYSTEM_TOOL_ANNOTATIONS)
  : annotate(selectTools(TOOLS, TOOLSET), TOOL_ANNOTATIONS);

/* The system mode's handler (lib/handlers-system.mjs), made once for the
 * configuration read above; the sandbox's is handle (lib/handlers.mjs). */
const handleSystem = SYSTEM ? createSystemHandler(SYSTEM, SYSTEM_WRITE) : null;

// the served version IS the package version — no hand-maintained copy to drift
const PKG = JSON.parse(fs.readFileSync(path.join(SERVER_ROOT, 'package.json'), 'utf8'));

const server = new Server(
  { name: 'abap2ui5', version: PKG.version },
  /* logging: diagnostics travel as notifications/message once the transport
   * is up (declaring the capability also gives the SDK's logging/setLevel
   * handler something to filter by); completions: the guide-chapter resource
   * template completes its {chapter} argument. */
  /* instructions: read before any tool is chosen - clients put them into the
   * agent's system prompt (lib/instructions.mjs says why and what). */
  {
    capabilities: { tools: {}, resources: {}, prompts: {}, logging: {}, completions: {} },
    instructions: serverInstructions({ system: Boolean(SYSTEM), narrowed: TOOLSET.set }),
  },
);

/* The client's workspace roots (lib/roots.mjs): which project's
 * abap2ui5lint.jsonc validate_view and fix_view judge by when no project_dir
 * is given. Asked only of a client that declares the capability, refreshed
 * on notifications/roots/list_changed, and never the reason a call fails. */
const roots = createRootsTracker(server);

/* One diagnostic channel. Through the MCP logging notification when the
 * transport is connected — that is where a client actually shows it — and to
 * stderr before the connect and whenever sending fails (stdout is the
 * JSON-RPC channel; a stack trace in it is a protocol error on top of the
 * original one). */
function diagnostic(level, message) {
  if (server.transport) {
    server.sendLoggingMessage({ level, logger: 'abap2ui5', data: message }).catch(() => console.error(message));
  } else {
    console.error(message);
  }
}

/* The app tools name the MCP Apps screen (ui://abap2ui5/app-screen,
 * lib/mcp-app.mjs) when the client advertised the extension in its
 * initialize - or always/never, by A2UI5_MCP_UI. The TOOLS array stays the
 * one source; only the metadata is added here. */
server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: toolsWithUi(ACTIVE_TOOLS, uiEnabled(server.getClientCapabilities())),
}));

/* The knowledge documents, as resources (lib/resources.mjs): listing is free
 * (names and URIs, no file touched), reading resolves the sibling live and
 * throws the same missing-checkout message the tools return — the client sees
 * it as the read request's JSON-RPC error. A read is fitted to the answer
 * budget inside readResource (fitResourceText), the resources' counterpart
 * of guardAnswer. */
server.setRequestHandler(ListResourcesRequestSchema, async () => ({ resources: RESOURCES }));
server.setRequestHandler(ListResourceTemplatesRequestSchema, async () => ({ resourceTemplates: RESOURCE_TEMPLATES }));
server.setRequestHandler(ReadResourceRequestSchema, async (req) => {
  await hydrateRepos(resourceRepos(req.params.uri));
  return readResource(req.params.uri);
});

/* The two workflow prompts (lib/prompts.mjs): orchestration scripts over the
 * existing tools — build-an-abap2ui5-app and port-a-ui5-sample. They read no
 * sibling checkout; the tools they send the agent to do. */
server.setRequestHandler(ListPromptsRequestSchema, async () => ({ prompts: SYSTEM ? [] : PROMPTS }));
server.setRequestHandler(GetPromptRequestSchema, async (req) => {
  if (SYSTEM) throw new Error('no prompts in system mode - both orchestrate the sandbox loop, which a registration without A2UI5_MCP_SYSTEM_URL serves');
  return getPrompt(req.params.name, req.params.arguments || {});
});

/* Completion for the one resource template: abap2ui5://guide/{chapter}. The
 * chapters are the guide's own `## ` headings (guideChapters), read live like
 * every other document. Advisory by contract, so it never errors the way a
 * read does: no checkout, no guide, an unknown ref or argument all answer an
 * EMPTY list — the client is typing ahead, not reading. */
server.setRequestHandler(CompleteRequestSchema, async (req) => {
  const empty = { completion: { values: [], total: 0, hasMore: false } };
  const { ref, argument } = req.params;
  if (!ref || ref.type !== 'ref/resource' || ref.uri !== GUIDE_CHAPTER_TEMPLATE) return empty;
  if (!argument || argument.name !== 'chapter') return empty;
  await hydrateRepos(['a2ui5']);
  const md = readGuide();
  if (md === null) return empty;
  const want = String(argument.value || '').toLowerCase();
  const values = guideChapters(md)
    .filter((c) => c.toLowerCase().includes(want))
    .slice(0, 100); // the protocol's ceiling per answer
  return { completion: { values, total: values.length, hasMore: false } };
});
/* A failed call ends with where the tool's long text is (tool_help): the
 * descriptions in tools/list are short, and an error is the moment the rest
 * of it is worth reading. A content item of its own, so the error text stays
 * what it was. Not in the system mode, whose tools have no entry. */
function withHelpPointer(name, result) {
  if (SYSTEM || !result || !result.isError || !Array.isArray(result.content)) return result;
  const pointer = helpPointer(name);
  return pointer ? { ...result, content: [...result.content, { type: 'text', text: pointer }] } : result;
}

/* Every tool call, answered: the arguments checked, the call dispatched to
 * the system mode's handlers or the sandbox's, and a throw turned into the
 * tool error it is. Never registered on its own - answerToolCall below is. */
async function dispatchToolCall(req, extra) {
  return withHelpPointer(req.params.name, await callTool(req, extra));
}
async function callTool(req, extra) {
  try {
    const tool = ACTIVE_TOOLS.find((t) => t.name === req.params.name);
    /* a tool A2UI5_MCP_TOOLS took off the list: refused by name with the way
     * back, never run - the list a client shows the user is what it can call */
    if (!tool && TOOLSET.set && TOOLS.some((t) => t.name === req.params.name)) return toolError(switchedOffMessage(req.params.name, TOOLSET));
    /* class for class_name, source for abap_source: taken as meant, before the check (lib/args.mjs) */
    const given = renamedArgs(tool, req.params.arguments || {});
    checkStringArgs(tool, given);
    if (SYSTEM) return await handleSystem(req.params.name, given, { signal: extra && extra.signal });
    await hydrateRepos(REMOTE_TOOLS[req.params.name]);
    /* `file` instead of the source (lib/source-file.mjs): read here, once, so
     * a handler - and the stages verify_app hands its arguments to - sees the
     * source it always saw. The workspace root is asked only for a relative
     * path the working directory does not hold. */
    const sourceFile = {};
    let toolArgs = given;
    if (FILE_TOOLS[req.params.name] && typeof toolArgs.file === 'string') {
      const bases = [process.cwd()];
      if (!path.isAbsolute(toolArgs.file) && !resolveSourceFile(toolArgs.file, bases)) {
        const dir = await roots.projectDir().catch(() => null);
        if (dir) bases.push(dir);
      }
      toolArgs = sourceFromFile(req.params.name, toolArgs, { bases, info: sourceFile });
    } else if (FILE_TOOLS[req.params.name]) {
      toolArgs = sourceFromFile(req.params.name, toolArgs);
    }
    return await handle(req.params.name, toolArgs, {
      sourceFile,
      progressToken: req.params._meta && req.params._meta.progressToken,
      sendNotification: extra && extra.sendNotification,
      /* The SDK aborts this when the client sends notifications/cancelled for
       * the request. The long-running tools hand it to spawnWithTimeout,
       * which kills the child's whole process tree - a cancelled build must
       * not keep transpiling under a request nobody is waiting for. */
      signal: extra && extra.signal,
      roots,
    });
  } catch (e) {
    return toolError(String((e && e.message) || e));
  }
}

/* THE one place a tool result leaves this server - and so the one place
 * guardAnswer (lib/budget.mjs), the last-line backstop, is applied: every
 * tool fits its own answer, but a composed or unbounded one can still add up
 * past the client's cap, and an over-cap answer shows the agent nothing. It
 * wraps the dispatch whole, the error path of a throw included (an Error
 * whose message carries a build's output is as long as that output).
 * test/answer-guard.test.mjs fails when a second handler for tools/call
 * appears or a result reaches the client without passing it. */
const answerToolCall = async (req, extra) => guardAnswer(await dispatchToolCall(req, extra));
server.setRequestHandler(CallToolRequestSchema, answerToolCall);

/* A throw nobody caught costs ONE call, not the session.
 *
 * Every tool call is already wrapped (CallToolRequestSchema above), but not
 * every throw happens inside one: a Playwright page listener, a stream 'error'
 * after the call that started it has resolved, a rejected promise nothing
 * awaited. Without these handlers Node's default is to print the stack and
 * exit, which takes down the stdio server - and with it the agent's whole
 * session, its built backend and its browser - over a failure in one app's
 * page. Logged and survived instead.
 *
 * stderr, never stdout: stdout IS the JSON-RPC channel here, and a stack trace
 * written into it is a protocol error on top of the original one. */
function logCrash(kind, err) {
  const detail = (err && err.stack) || String(err);
  diagnostic('error', `abap2ui5 MCP server: ${kind} (the server stays up)\n${detail}`);
}
process.on('unhandledRejection', (reason) => logCrash('unhandled rejection', reason));
process.on('uncaughtException', (err) => logCrash('uncaught exception', err));

/* The server lives exactly as long as its client.
 *
 * It used to stop only on SIGINT/SIGTERM, and a client that goes away does
 * not necessarily send either: an MCP client ends a stdio session by closing
 * the pipe, and under `npx` a SIGTERM reaches npm (or the sh wrapper), not
 * this process. So the server kept running with nobody on the other end -
 * node, the warm Chromium, run_app's browser and the express backend - and
 * the next session's `backend start` found the old backend still holding the
 * port. An ended or closed stdin now shuts down the same way the signals do
 * (SIGHUP too, a closed terminal): warm renderers and browsers closed, the
 * backend stopped, every build/lint child's process tree killed. Single-shot,
 * and bounded - a close that hangs must not keep an orphan alive either. */
let shuttingDown = null;
function shutdown(reason) {
  if (shuttingDown) return shuttingDown;
  const hardStop = setTimeout(() => process.exit(0), 5000);
  shuttingDown = (async () => {
    try {
      await closeLintWorker().catch(() => {});
      killChildren();
      // the browser is the shutdown's to close - a stop keeps it for the next run_app
      await Promise.all([stopBackend().catch(() => {}), closeBrowser().catch(() => {}), closeRenderers().catch(() => {})]);
    } catch (e) {
      console.error(`abap2ui5 MCP server: shutdown (${reason}) - ${(e && e.message) || e}`);
    }
    clearTimeout(hardStop);
    process.exit(0);
  })();
  return shuttingDown;
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => shutdown(sig));
process.stdin.on('end', () => shutdown('stdin ended'));
process.stdin.on('close', () => shutdown('stdin closed'));
/* The other half of the pipe: a client whose reading end is gone (EPIPE) can
 * never receive an answer again. Without a listener the write error was an
 * uncaught exception, logCrash wrote its report as a logging notification
 * into the same broken stdout, and that write failed again - a loop that
 * held a core at 90% and piled up 'drain' listeners for as long as stdin
 * stayed open. */
process.stdout.on('error', () => shutdown('stdout closed'));

const transport = new StdioServerTransport();
await server.connect(transport);
if (SYSTEM) {
  diagnostic(SYSTEM.problems.length ? 'warning' : 'info', `abap2ui5 MCP server ready in SYSTEM MODE (${SYSTEM.endpoint || maskedUrl(SYSTEM.url)}, user ${SYSTEM.user || '-'})`
    + (SYSTEM.problems.length ? ` - misconfigured: ${SYSTEM.problems.join('; ')}` : ''));
} else diagnostic('info', `abap2ui5 MCP server ready (samples-controls: ${resolveSamplesControls({ local: true })}, backend built: ${backendBuilt()}, `
  + `GitHub mirror for missing checkouts: ${Object.keys(RESOLVERS).some((k) => !resolveKey(k, { local: true })) ? 'on demand' : 'not needed'})`);
if (TOOLSET.set) {
  diagnostic(TOOLSET.problems.length ? 'warning' : 'info', `abap2ui5 MCP server: ${TOOLSET_ENV}=${TOOLSET.value} lists ${ACTIVE_TOOLS.length} of ${TOOLS.length} tools`
    + (TOOLSET.problems.length ? ` - ${TOOLSET.problems.join('; ')}` : ''));
}
