# Build, verify and timing

> Part of the agent documentation of mcp-server. [AGENTS.md](../../AGENTS.md) is the
> entry and holds the rules that always apply; this page is read when the work
> touches its subject.

The test files and what each covers, how to drive the server by hand, and how long the expensive half takes.

## Build & verify

```bash
npm install          # @modelcontextprotocol/sdk + playwright + the @abap2ui5/linter peer (npm 7+ installs a root peer too)
npm start            # run the server on stdio (for an MCP client)
```

```bash
npm test             # node --test: sibling-free units + the stdio smoke
```

`test/unit.test.mjs` covers the units that need no sibling checkout
(stripJsonc, the CAPABILITIES.md parser via its rawText parameter, the
SAMPLES.md row parser, the deployApp/removeApp name gate — including that a
wider namespace is still no way out of `src/zz_dev` — the guide slicer, the
viewport parser, the BENIGN console filter). **Import from `lib/`, never from
`server.mjs`**: that file connects the stdio transport at module scope, so
importing it in a test hangs the run rather than failing it — which is why
`parseSizes` lives in `lib/screenshot.mjs` and not next to the tool that uses
it. `test/missing-siblings.test.mjs` boots the real server with the sibling env
vars pointed at nonexistent directories and asserts every sibling-dependent
tool degrades with its actionable error (this one runs everywhere);
`test/wrong-arguments.test.mjs` calls every listed tool with each argument
swapped to a wrong type, all null, all nested lists and hostile values, and
fails on an answer that carries an escaped exception (`Cannot read properties
of null`, `x.trim is not a function`, a stack frame) - the arguments come from
`tools/list`, so a new tool is swept the day it is listed;
`test/view-check-install.test.mjs` copies `lib/` into the layouts npm leaves
behind (the npx hoist, a nested install, a deeper hoist, a project's own
devDependency) and asserts `resolveViewCheck` finds the installed linter in
each, from a child process with the env var unset;
`test/smoke.test.mjs` boots the real server over stdio (initialize, the full
tool surface,
a capabilities query, the resource list and a resource read, the prompt list
and a rendered prompt) and **skips itself when the samples-controls sibling is
absent**, so `npm test` is green in a bare checkout and exercises the full
path in a sibling workspace. The npm backend has four files:
`test/npm-backend.test.mjs` (the release choice, the pin and the offline
fallback, the install's flags and specs, open-abap-core by sha, the import
rewrite, the build keeping only the dev apps and pruning - against an
injected registry and npm/git/transpiler stand-ins), `test/npm-runtime.test.mjs`
(the wiring - backend choice, the sandbox, the lint's retargeted config,
build/unit/status - against the fake workspace of `test/helpers/npm-fixture.mjs`),
`test/npm-host.test.mjs` (the host through `startBackend`, accelerate and
compress detected, and the server's gates over stdio; ports 4431-4432) and
`test/npm-integration.test.mjs` - the test that reaches the network: the
whole loop against the published package (install, open-abap-core, lint,
build, unit tests, boot, GET and a POST roundtrip), about 30 s cold, OPT-IN
under `A2UI5_MCP_NETWORK_TESTS=1` (`ci.yml` sets it for both jobs, so the
coverage stays; a local `npm test` is the sibling-free suite in well under
a minute) and skipped by itself even then when the registry or GitHub
cannot be reached and with `A2UI5_MCP_SKIP_NETWORK_TESTS=1`.
`test/agent-integration.test.mjs` sits behind the same gate: it builds `test/fixtures/agent-app/zcl_agent_mcp`
(a form, a table with a row action and selection, a popup) and
`zcl_agent_mcp_pick` (a SelectDialog value help, a MessagePopover) on the
published package and operates it through `lib/appclient.mjs` and through the server's
app tools over stdio (about 25 s). The agent snapshot's pure halves are
`test/snapshot.test.mjs` (the parsers, the slot bookkeeping, the snapshot on
the recorded sample sessions of `test/fixtures/agent/`, the contract shape)
and `test/appclient.test.mjs` (the replay of those sessions, every
validation path). CI (`.github/workflows/ci.yml`) runs `npm test`
on every push/PR, and its `browser` job runs the three files the other jobs
skip - `test/interact-browser.test.mjs` and `test/mcp-app.test.mjs` with
Playwright's Chromium installed, `test/vendor.test.mjs` with the protocol
commit `lib/vendor/adaptive-cards/source.json` records fetched by sha
(`PROTOCOL_HOME`) - and fails when any of them still skips a test. A test
that cannot run says so with `t.skip(reason)`, never with a bare `return`
that counts as a pass. **A test runs on Windows too, or says why not**: the
`windows` job runs the suite there. What failed it the first time was never
the server: a path built from `new URL(import.meta.url).pathname` (`/D:/...` -
use `fileURLToPath`), an expected `/abs/path` where the code resolves (it
gains the drive - use `path.resolve` on both sides), an absolute path handed
to `node --import` (a specifier, so `pathToFileURL`), `env.PATH` read from a
child's JSON (it is `Path` there), a signal a Windows process cannot handle,
and CRLF checkouts (`.gitattributes` now pins LF). **No wall-clock windows in a test**: `node --test`
runs the files in parallel, and "took < 1000 ms" fails on a loaded runner
without a bug. A speed test asks whether the work scales linearly
(`scalesLinearly` / `scalesLinearlyAsync` in `test/helpers/timing.mjs`, n
against 4n, from abap2UI5/linter's `test/timing.mjs`); a test of a cancel,
a stop or a race asserts the order of events (a gate file the fake waits
for, a marker the fake writes), with at most a lower bound, which load
can only lengthen. **`bench/`** is abap2UI5-bench, a separate package (own
`package.json`, not shipped, not in `npm test`) that measures agents with and
without this server; [bench/README.md](../../bench/README.md) is its contract, and
`bench-verify.yml` gates changes to it. Manual stdio driving, when a test is not enough:

```bash
node -e '
const { spawn } = require("child_process");
const p = spawn("node", ["server.mjs"], { stdio: ["pipe","pipe","inherit"] });
p.stdout.on("data", (d) => process.stdout.write(d));
const send = (o) => p.stdin.write(JSON.stringify(o) + "\n");
send({jsonrpc:"2.0",id:1,method:"initialize",params:{protocolVersion:"2024-11-05",capabilities:{},clientInfo:{name:"smoke",version:"0"}}});
send({jsonrpc:"2.0",id:2,method:"tools/list"});
setTimeout(() => { send({jsonrpc:"2.0",id:3,method:"tools/call",params:{name:"capabilities",arguments:{query:"popup"}}}); setTimeout(()=>p.kill(),2000); }, 500);
'
```

Expect: an `initialize` result, every tool the TOOLS array defines in
`tools/list`, and capability rows
for "popup". Pure units that are testable without any sibling checkout (add
tests here first): `stripJsonc` (`lib/lint.mjs`), the CAPABILITIES.md
table parser (`lib/capabilities.mjs`), the class-name/`z2ui5_if_app`
validation in `deployApp`, the `BENIGN` console-noise filter.

## Timing expectations

`build_backend` full build is **tens of minutes** (transpiles the whole
framework); the incremental path is ~1–2 minutes. On the npm backend the
first build installs the release (about 10 s here with a cold npm cache) and
fetches open-abap-core (about 1 s), and every build is 7-8 s - the transpile
of the dependency graph the transpiler cannot be told to skip; its output is
thrown away, but the parse and the type check of the dev apps need it. A
build nothing changed for (the fingerprint above) costs a read of the
sandbox and answers `unchanged: true` at once, on either backend. Set tool/agent timeouts
accordingly — a "hung" build is usually just a slow transpile. Every spawned
child carries its own hard timeout (`spawnWithTimeout` in `lib/spawn.mjs`
kills the whole process tree on expiry): lint and scope default to 5 minutes
(`A2UI5_MCP_LINT_TIMEOUT_MS`, `A2UI5_MCP_SCOPE_TIMEOUT_MS`), the build to 30
minutes (`A2UI5_MCP_BUILD_TIMEOUT_MS`) — raise the env var when a machine is
legitimately slower.
