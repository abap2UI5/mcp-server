# AGENTS.md — mcp-server

The entry for agents working on the **abap2UI5 MCP server** — the
`app_guide → validate_view/screenshot_view → deploy_app → build_backend →
run_app` loop exposed to MCP clients, no SAP system required.

**This file is the core and is meant to be read whole.** It holds what
applies to every change: the idea, the layout, the rules and their gates, the
commands. Everything about one subsystem is a page under
[`docs/agents/`](docs/agents/), read when the work touches it — the table
below says when. A rule that applies everywhere belongs here; a fact about
one module belongs on its page. Keep this file short.

## The one thing to understand first

**The loop has a cheap half and an expensive half, and keeping them apart is
the point.** `validate_view` and `screenshot_view` both work from SOURCE
through the linter's render harness: seconds, no backend, no transpile, and
blind to everything that only exists at runtime. `build_backend`/`run_app`
boot the real transpiled app: seconds per build on the npm backend after a
first install (tens of minutes for a full corpus build), and the only place
the ABAP actually runs. A tool that moves work from the second half
to the first is worth more here than almost anything else — the expensive half
is what an agent's feedback loop is made of.

**The server bundles no content.** Every tool reads live from a sibling
checkout (the framework, the sample catalogues, the linter, the docs), found
by `lib/repos.mjs`; where none resolves, the knowledge tools read a read-only
mirror of the repository on GitHub and the backend comes from npm. A missing
checkout degrades per tool with an actionable message — which repository, how
to clone it, which variable — and the server always starts.

## Where the rest is written

| Page | Read it when the work touches |
| --- | --- |
| [siblings.md](docs/agents/siblings.md) | which checkout a tool reads, how it is found, what a missing one answers, what the tools write into a sibling |
| [mirror.md](docs/agents/mirror.md) | `lib/remote.mjs`: the GitHub mirror, its file lists, freshness, the pin (`A2UI5_MCP_REMOTE_REF`) |
| [backends.md](docs/agents/backends.md) | `build_backend`, `backend`, `deploy_app`, `lint_abap`, `run_unit_tests`: the npm backend, a framework checkout, the sandbox, the warm lint worker |
| [tools.md](docs/agents/tools.md) | `verify_app`/`verify_project`, `build_static`, `interact_app`/`run_app` and the browser, the addon BSPs, recorded flows, the UI5 release, `a11y`, `test_data`, `addons` |
| [app-tools.md](docs/agents/app-tools.md) | `app_start`/`app_act`/`app_describe`/`app_list`, the snapshot, the screen in the chat (MCP Apps, Adaptive Cards), `lib/vendor/` |
| [system-mode.md](docs/agents/system-mode.md) | `A2UI5_MCP_SYSTEM_URL`: the app tools against a real SAP system, the logon, the certificate pin, the experimental write half |
| [ci-runner.md](docs/agents/ci-runner.md) | `scripts/ci-unit.mjs`, `action.yml`, the `abap2ui5-unit` bin, the pull-request preview workflows |
| [compatibility.md](docs/agents/compatibility.md) | anything read from another repository: the upstream file names and shapes a rename breaks silently |
| [environment.md](docs/agents/environment.md) | an environment variable: the table of all of them, and what each one's description leaves out |
| [testing.md](docs/agents/testing.md) | which test file covers what, driving the server by hand over stdio, how long the expensive half takes |
| [maintenance-traps.md](docs/agents/maintenance-traps.md) | a change to the tool, resource or prompt surface, an answer's size, a registry manifest — read before the first change to any of them |

`README.md` is for the people who use the server, `CONTRIBUTING.md` and
`RELEASING.md` for the workflow, `SECURITY.md` for what the server may reach,
`CHANGELOG.md` for what changed.

## The layout

| Where | What |
| --- | --- |
| `server.mjs` | The wiring and nothing else: the MCP `Server`, the request handlers, the ONE guarded `tools/call` registration, shutdown. It connects the stdio transport at module scope — **never import it**, a test that does hangs instead of failing. |
| `lib/tools.mjs` | `TOOLS`: the tool surface, the one source of names, descriptions and schemas. |
| `lib/tool-help.mjs` | The long text per tool and argument, answered by `tool_help`. |
| `lib/annotations.mjs` | What a client may run unasked, per tool. |
| `lib/handlers-<group>.mjs` | The handlers, one module per group: `knowledge`, `project`, `deploy`, `view`, `backend`, `run`, `app`, `verify`. Each exports `handlers`, an object of `async <tool>(args, ctx)`. |
| `lib/handlers.mjs` | The door to the handlers: registers every group, exports `handle(name, args, ctx)` and `HANDLER_GROUPS`. `server.mjs` and the tests import it. |
| `lib/handler-registry.mjs` | The registry behind that door. A handler that calls another tool (`verify_app`) imports `handle` from here, never from the door. |
| `lib/handler-helpers.mjs` | What the handlers share: the answer shapes (`text`, `toolError`), the missing-checkout messages, paging, the flow stage. |
| `lib/handlers-system.mjs` | The system mode's handlers (`createSystemHandler`). |
| `lib/toolsets.mjs` | `A2UI5_MCP_TOOLS`: the groups a setup can narrow the tool list to. |
| `lib/runtime.mjs` | The door to the runtime modules: it re-exports them, and `server.mjs`, the handlers, `scripts/ci-unit.mjs` and the tests import it. The modules import each other directly, never the door. |
| `lib/repos.mjs`, `lib/repo-dirs.json` | Where each sibling checkout is found, and the ecosystem's rename history. |
| `lib/*.mjs` (the rest) | One module per concern; its header comment says what it is for and why. |
| `scripts/` | `check-server-json.mjs` (the manifests gate), `check-skips.mjs` (the CI skip gate), `ci-unit.mjs` / `ci-flow.mjs` / `pr-preview.mjs` (shipped bins), `pack-smoke.mjs`, `vendor-adaptive-cards.mjs`. |
| `test/` | `node --test` files, one per concern; `test/helpers/` the fakes (a fake SAP system, a fake registry). |

The handler modules are FLAT in `lib/` on purpose: several gates read
`server.mjs` and `lib/*.mjs` without descending (`test/ascii.test.mjs`,
`test/answer-guard.test.mjs`, the environment scan of
`scripts/check-server-json.mjs`), and a module in a subdirectory would be
outside all of them.

## The rules, and the gate behind each

1. **English only, and no non-ASCII literal in a source file.** Everything
   above U+007F in `server.mjs` and `lib/*.mjs` fails `test/ascii.test.mjs`,
   except the prose punctuation listed there by code point (em dash, en dash,
   section sign). A glyph a parser depends on is built with
   `String.fromCodePoint`, the way `lib/capabilities.mjs` builds the status
   marks.
2. **The tool surface has one source: `TOOLS` in `lib/tools.mjs`.** The README
   table and every written-out count of the tools are checked against it
   (`test/tool-surface.test.mjs`); each tool has exactly one handler and one
   group (`test/handlers.test.mjs`, `test/toolsets.test.mjs`). See "Adding a
   tool" below.
3. **A tool description is the only documentation the calling agent reads.**
   Two tools that answer neighbouring questions say which is which in their
   descriptions. Short in `tools/list`, whole in `tool_help`: a new detail
   goes into `lib/tool-help.mjs`, and `test/tool-budget.test.mjs` pins the
   budgets.
4. **Every answer leaves through one guarded place.** `server.mjs` registers a
   single `tools/call` handler, `answerToolCall` = `guardAnswer(await
   dispatchToolCall(...))`. Do not register a second one, return around it, or
   use the SDK's `registerTool`; no `lib/` module may name
   `CallToolRequestSchema` (`test/answer-guard.test.mjs`). An answer that can
   grow pages against `lib/budget.mjs`. An argument of the wrong type is
   answered in words, never with an escaped exception
   (`test/wrong-arguments.test.mjs` sweeps every tool).
5. **A set environment variable is authoritative.** A value that cannot be
   used is reported, never papered over with a guess or a fallback. Every
   variable the code reads is in `server.json`, and the other way round
   (`npm run check:server-json`); `smithery.yaml` and the table in
   [environment.md](docs/agents/environment.md) are rendered from it.
6. **The server always starts.** A misconfiguration, a missing checkout or a
   missing browser is what a tool answers, in words the agent can act on —
   never a crash at startup (`test/missing-siblings.test.mjs`).
7. **A checkout is untrusted content.** Its files are read and written through
   `lib/contain.mjs`, which refuses a path or a link that leaves the checkout
   (`test/security.test.mjs`). Never run `npx <tool>` inside a checkout.
8. **What another repository names is the compatibility surface.** A file
   name, a heading or a JSON shape read from a sibling is listed in
   [compatibility.md](docs/agents/compatibility.md) when it is first read, and
   a directory or variable rename goes into `lib/repo-dirs.json`.
9. **`abap2ui5-unit` stays dependency-free.** `scripts/ci-unit.mjs` imports
   neither playwright nor the MCP SDK on its path; the action runs it without
   `npm ci`.
10. **A test says why it skips, and never waits on the clock.** `t.skip(reason)`
    names what is missing; a wait is on a condition, not a wall-clock window.
    In CI a skip is an error unless the job allows it by name
    (`scripts/check-skips.mjs`, below).
11. **Every change has a line under `## Unreleased` in `CHANGELOG.md`.**

## The tool surface

**Adding a tool**: the entry in `TOOLS` (`lib/tools.mjs`), its long text in
`lib/tool-help.mjs`, its annotations in `lib/annotations.mjs`, its handler in
the module of its group (`lib/handlers-<group>.mjs`), its name in that group
in `lib/toolsets.mjs`, and a row in the README table. Where it can answer from
the GitHub mirror, `REMOTE_TOOLS` in `lib/remote.mjs` says which repository it
reads. The gates name whatever was left out.

**A handler** takes `(args, ctx)` and returns an MCP result (`text(...)` of
`lib/handler-helpers.mjs`), or throws — `toolError(message)` for an error the
agent caused and can fix. It is called in-process by the tests:
`handle('tool_help', { tool: 'run_app' })` from `lib/handlers.mjs`, no server
and no stdio. Argument types are checked before the handler runs
(`checkStringArgs` in `lib/args.mjs`, from the schema).

**`A2UI5_MCP_TOOLS`** narrows the list a client is sent: group names and tool
names, comma-separated (`knowledge,view,deploy_app`). Unset is every tool;
`setup_status` and `tool_help` are always on; a name that is neither a group
nor a tool is reported by `setup_status` and the rest still decides. A
switched-off tool is refused with a sentence that names the variable. Only the
LIST is narrowed: a composed tool still runs its stages. The groups are the
handler groups, and `test/toolsets.test.mjs` fails when the two differ. The
system mode has its own short list and does not read the variable.

## Commands

```bash
npm ci                       # dependencies, the linter peer and the dev tools
npm test                     # node --test over test/*.test.mjs
npm run lint                 # ESLint (eslint.config.mjs)
npm run check:server-json    # package.json, server.json, smithery.yaml, glama.json, the environment table
npm run check                # all three
node scripts/check-server-json.mjs --sync   # re-render smithery.yaml and the environment table
node --test test/remote.test.mjs            # one file
```

`npm test` is green in a bare checkout: the tests that need a sibling, a
Chromium or the network skip themselves and say why. With `abap2UI5`,
`samples-controls`, `linter`, `docs` and `app-template` cloned beside this
repository they run; `A2UI5_MCP_NETWORK_TESTS=1` adds the three files that
reach the npm registry. The `migrate_report` tests need
`abap2UI5-addons/abap-cloud-gui` beside it too, with `npm ci` done there. [testing.md](docs/agents/testing.md) has the map of the test files.

## CI

`.github/workflows/ci.yml` runs on every push to `main`, on every pull
request, every night and on demand:

| Job | What it proves |
| --- | --- |
| `unit` | `npm test` and the manifests gate on Node 22 and 24, no sibling checkout |
| `test` | that `unit` and `windows` passed — the name the branch protection of `main` requires (with `smoke`); do not rename it |
| `windows` | `npm test` on Windows, without the registry tests |
| `lint` | `npm run lint` |
| `audit` | `npm audit` over the runtime dependencies |
| `smoke` | the suite with the siblings cloned and the network tests on |
| `browser` | the tests that need Chromium |

**The nightly run is for the siblings.** The `smoke` job reads them at the tip
of their `main`, so a rename there breaks a tool here without a commit here;
the schedule finds it within a day instead of at the next push.

**A skip is checked.** `smoke` and `browser` write a TAP report and
`scripts/check-skips.mjs` fails the job on a test that skipped itself for a
reason the job does not allow. The allowed reasons are `KNOWN` in that script,
each with what it means and why the job cannot provide it; `browser` allows
none. A new kind of skip is either fixed in the workflow or added there with
its reason — never left to pass unread.

## Related repositories

| Repository | Relation |
| --- | --- |
| [samples-controls](https://github.com/abap2UI5/samples-controls) | Content substrate: capabilities, rules, scope, deploy target, UI5 runtime — and one of the three `examples` catalogues |
| [samples](https://github.com/abap2UI5/samples) | The pattern catalogue `examples` searches |
| [samples-stack](https://github.com/abap2UI5/samples-stack) | The stack-dependent catalogue `examples` searches |
| [abap2UI5](https://github.com/abap2UI5/abap2UI5) | Runtime substrate: transpiled backend + express server — and the client API `api_reference` parses |
| [app-template](https://github.com/abap2UI5/app-template) | The starter project `scaffold_app` serves and renames, and the agent setup `add_agent_setup` adds to an existing project, both executing the template's own `template.json` (`APP_TEMPLATE_HOME`) |
| [docs](https://github.com/abap2UI5/docs) | The documentation site `docs_search` reads, in source form |
| [abap2ui5-addons.github.io](https://github.com/abap2UI5-addons/abap2ui5-addons.github.io) | The addons site, whose committed `src/data` is the catalogue `addons` reads (`ADDONS_HOME`) |
| [abap2UI5-linter](https://github.com/abap2UI5/linter) | `validate_view` implementation (imported via its package `exports` map) |
| [vscode-extension](https://github.com/abap2UI5/vscode-extension) | Registers this server for MCP clients in the editor (`src/mcp.ts`), and vendors `lib/appclient.mjs` for its own system server - the editor-side counterpart of the system mode |
