# The environment variables

> Part of the agent documentation of mcp-server. [AGENTS.md](../../AGENTS.md) is the
> entry and holds the rules that always apply; this page is read when the work
> touches its subject.

Every variable the server reads, and what the one-line description in the
table leaves out.

**`server.json` is the one source.** It lists every variable the code reads,
with the description the registry page shows; `scripts/check-server-json.mjs`
(`npm run check:server-json`, and `test/server-json.test.mjs`) fails in both
directions - a variable the code reads that the listing leaves out, and a
listed one nothing reads. `smithery.yaml` and the table below are RENDERED
from it. A new variable therefore means: the entry in `server.json`, then
`node scripts/check-server-json.mjs --sync`, then - when there is more to say
than its description - a line under "What the table does not say".

<!-- env-table:start - rendered from server.json by scripts/check-server-json.mjs --sync; do not edit by hand -->

46 variables, none required. A set variable is authoritative: a value that cannot be used is reported, never replaced by a guess.

| Variable | What it does |
| --- | --- |
| `AI_VIEW_CHECK_HOME` | Checkout or install of @abap2ui5/linter (validate_view, fix_view, screenshot_view). Default: the peer npm installs beside the server. A set value is authoritative. |
| `A2UI5_HOME` | abap2UI5 framework checkout (app_guide, api_reference, pitfalls; backend when present). Default: ../abap2UI5, else the GitHub mirror and the npm runtime. |
| `SAMPLES_CONTROLS_HOME` | samples-controls checkout (capabilities, examples, generation_rules, scope_of, UI5 for screenshots). Default: ../samples-controls, else the GitHub mirror. |
| `SAMPLES_HOME` | abap2UI5/samples checkout, one of the catalogues examples searches. Default: ../samples, else the GitHub mirror. |
| `SAMPLES_STACK_HOME` | abap2UI5/samples-stack checkout (OData, RAP, APC, launchpad samples). Default: ../samples-stack, else the GitHub mirror. |
| `APP_TEMPLATE_HOME` | abap2UI5/app-template checkout that scaffold_app serves and add_agent_setup executes. Default: ../app-template, else the GitHub mirror. |
| `DOCS_HOME` | abap2UI5/docs checkout that docs_search reads. Default: ../docs, else the GitHub mirror. |
| `ADDONS_HOME` | abap2UI5-addons/abap2ui5-addons.github.io checkout whose catalogue the addons tool reads. Default: ../abap2ui5-addons.github.io, else the GitHub mirror. |
| `ABAP_CLOUD_GUI_HOME` | abap2UI5-addons/abap-cloud-gui checkout (with npm ci done) whose report2UI5 converter migrate_report runs. Default: ../abap-cloud-gui; no mirror. |
| `UI_KIT_HOME` | abap2UI5-addons/ui-toolkit checkout whose utilities, popups and stores migrate_report with deploy: true writes into the dev sandbox beside the converted class. Default: .deps/ui-kit of the abap-cloud-gui checkout, then ../ui-toolkit beside it, else fetched at the commit the addon pins. |
| `OPENUI5_SRC` | OpenUI5 source checkout scope_of reads the JSDoc from (via samples-controls). Default: ../fork-openui5 next to samples-controls. |
| `A2UI5_MCP_WORKSPACE` | Where the npm backend installs, the dev sandbox lives and a framework clone lands. Default: ~/.abap2ui5-mcp. |
| `A2UI5_MCP_BACKEND` | Which backend runs the apps: npm (the @abap2ui5/node-runtime package, even beside a checkout) or clone (clone the framework). Default: decided per call. Values: `npm`, `clone`. |
| `A2UI5_MCP_RUNTIME_VERSION` | Pin the @abap2ui5/node-runtime release (X.Y.Z) the npm backend installs. Default: the release the project's abaplint.jsonc pins, else the registry's latest. |
| `A2UI5_MCP_PROJECT_DIR` | The abap2UI5 project whose pins the backend follows (the framework release in abaplint.jsonc, @abaplint/cli in package-lock.json). Default: the directory the server was started in. |
| `A2UI5_MCP_PORT` | Port of the local backend run_app boots against. Default: 3000. |
| `A2UI5_MCP_UI` | Whether app_start/app_describe/app_act declare their MCP Apps screen (ui://abap2ui5/app-screen): auto (default - when the client advertises the io.modelcontextprotocol/ui extension), on, off. |
| `A2UI5_MCP_REMOTE_REF` | Pins the read-only GitHub mirror per repository instead of reading the tip of main: <repository>=<ref>, comma-separated (abap2UI5=1.152.0,docs=4f2a9c1) - a tag, branch or commit. For a setup that needs the same answers next month. Unset (default): main. setup_status shows the pins and what in the variable named nothing. |
| `A2UI5_MCP_TOOLS` | Narrows the tool list to the groups a setup uses, to save the tokens every turn pays for it: a comma-separated list of groups (knowledge, project, deploy, view, backend, run, app, verify) and/or tool names. Unset (default): every tool. setup_status and tool_help are always listed; setup_status says what is switched off. |
| `A2UI5_MCP_APP_FORMAT` | The default answer format of the app tools: snapshot (default) or adaptive-card (the snapshot plus an Adaptive Card 1.5 as an embedded resource, for card-rendering hosts). |
| `A2UI5_MCP_OFFLINE` | Set to 1 for no network: no UI5 CDN fallback, no GitHub mirror, no registry lookup, no fetch of ui-toolkit. |
| `A2UI5_MCP_REMOTE` | Set to 0 to switch off the read-only GitHub mirror used when no checkout is found. |
| `A2UI5_MCP_REMOTE_DIR` | Cache directory of the GitHub mirror. Default: <tmp>/abap2ui5-mcp-remote. |
| `A2UI5_MCP_REMOTE_TTL_MS` | How long a mirrored copy is used before it is refreshed, in milliseconds. Default: one day. |
| `A2UI5_MCP_UI5_CACHE_MB` | How many MB of UI5 answers from the CDN (sdk.openui5.org) run_app and interact_app keep in memory across calls, so a second boot does not download them again. 0 switches the cache off. Default: 64. |
| `A2UI5_MCP_BSP_DIRS` | Directories (separated like PATH) whose abapGit BSP files run_app and interact_app serve for /sap/bc/ui5_ui5/sap/<bsp>/ - the controls of an addon such as custom-controls, which the Node backend does not serve. Default: the working directory and a custom-controls or customer-frontend-extension checkout beside the server. |
| `A2UI5_MCP_RENDER_PAGES` | Pages (Chromium tabs) of validate_view's warm render gate, which concurrent calls queue on. Default: 2 (1 to 8). |
| `A2UI5_MCP_CHROMIUM` | Chromium binary for run_app and interact_app. Default: CHROMIUM_BIN, Playwright's managed browser, then a system chromium. |
| `A2UI5_MCP_SCREENSHOT_DIR` | Where run_app and interact_app write their PNGs (the newest 50 are kept) and build_backend its log. Default: <tmp>/abap2ui5-mcp-screenshots. |
| `A2UI5_MCP_PREBUILT_URL` | Where build_backend mode prebuilt downloads the backend from (https:; the archive is verified against the .sha256 sidecar beside it when there is one). Default: the framework's release asset. |
| `A2UI5_MCP_PREBUILT_INSECURE` | Set to 1 to let A2UI5_MCP_PREBUILT_URL be a plain http: mirror off the loopback. The archive is code the backend runs; https: is the default requirement. |
| `A2UI5_MCP_LINT_WORKER` | Set to 0 to run every lint as a fresh abaplint process. Default: a long-lived worker keeps @abaplint/core with the framework parsed and lints a deploy in milliseconds (the CLI runs whenever the worker cannot stand in for it). |
| `A2UI5_MCP_LINT_IDLE_MS` | How long the warm lint worker (about 300 MB with the framework parsed) is kept without a request before it exits, in milliseconds; the next lint starts a fresh one. 0 keeps it for the server's life. Default: 10 minutes. |
| `A2UI5_MCP_LINT_TIMEOUT_MS` | Hard timeout of the abaplint run, in milliseconds. Default: 5 minutes. |
| `A2UI5_MCP_SCOPE_TIMEOUT_MS` | Hard timeout of scope_of, in milliseconds. Default: 5 minutes. |
| `A2UI5_MCP_BUILD_TIMEOUT_MS` | Hard timeout of a build, the prebuilt download and the npm install, in milliseconds. Default: 30 minutes. |
| `A2UI5_MCP_UNIT_TIMEOUT_MS` | Hard timeout of the ABAP Unit runner, in milliseconds. Default: 10 minutes. |
| `A2UI5_MCP_SYSTEM_URL` | Switches on the SYSTEM MODE: the app tools against this real SAP system instead of the sandbox loop. The launch URL, e.g. https://host:44300/sap/bc/z2ui5?app_start={class}&sap-client=100. |
| `A2UI5_MCP_SYSTEM_USER` | System mode: the SAP user the app tools log on with (Basic authentication). |
| `A2UI5_MCP_SYSTEM_PASSWORD` | System mode: the password of A2UI5_MCP_SYSTEM_USER. Or A2UI5_MCP_SYSTEM_PASSWORD_CMD, to keep it out of the configuration. Secret. |
| `A2UI5_MCP_SYSTEM_PASSWORD_CMD` | System mode: a shell command that prints the password (a keychain lookup) - instead of A2UI5_MCP_SYSTEM_PASSWORD. |
| `A2UI5_MCP_SYSTEM_INSECURE_TLS` | System mode: set to 1 to accept ANY certificate, unverified - read-only, the write tools refuse it. A2UI5_MCP_SYSTEM_CERT_SHA256 or NODE_EXTRA_CA_CERTS with the CA is the better fix. |
| `A2UI5_MCP_SYSTEM_CERT_SHA256` | System mode: the SHA-256 fingerprint of the system's certificate. Exactly that certificate is accepted without a CA, any other is refused before the logon is sent. |
| `A2UI5_MCP_SYSTEM_WRITE` | System mode, experimental: set to 1 to list the tools that write a class to the system over ADT, activate it and run its unit tests. Off by default; tested against a fake system only. |
| `A2UI5_MCP_SYSTEM_WRITE_ALLOW` | System mode write tools: a regular expression a class name must match (default ^Z\|^Y\|^/\w+/). Z2UI5_* and SAP-owned names are refused regardless. |
| `GITHUB_TOKEN` | Optional token sent to api.github.com only, to raise the rate limit of the docs tree listing (GH_TOKEN is read too). Secret. |

Read by the code and deliberately not in server.json:

| Variable | Why it is not listed |
| --- | --- |
| `PORT` | set by the server for the backend child it spawns (A2UI5_MCP_PORT is the knob) |
| `A2UI5_HOST_BSP_DIRS` | set by the server for the npm host it spawns: the addon BSP roots (A2UI5_MCP_BSP_DIRS is the knob) |
| `CHROMIUM_BIN` | the linter's variable, read after A2UI5_MCP_CHROMIUM; listed under that one |
| `GH_TOKEN` | alias of GITHUB_TOKEN, named in its description |
| `AI_DEMOKIT_HOME` | pre-rename alias of SAMPLES_CONTROLS_HOME, still read for old setups |
| `ABAP2UI5_MCP_HOME` | the VS Code extension's variable for a checkout of this repository; the server resolves nothing with it |
| `NODE_USE_ENV_PROXY` | node's own switch for its HTTPS_PROXY support; the server only keeps it working for a pinned system |

<!-- env-table:end -->

## What the table does not say

Where a variable is read, and what is refused. The subsystem pages carry the
rest; this is the index into them.

**The checkouts.**

- The `*_HOME` variables and their directory names live in
  `lib/repo-dirs.json` (the rename history of the ecosystem) and are resolved
  by `lib/repos.mjs`; see [siblings.md](siblings.md). A set variable that does
  not name a checkout is reported, and neither the sibling directories nor the
  mirror are consulted behind it.
- `OPENUI5_SRC` (default `../fork-openui5`, relative to the SAMPLES-CONTROLS
  checkout, not to this one) is where samples-controls' `scripts/scope-of.mjs`
  reads the OpenUI5 JSDoc from, so `scope_of` needs it as much as it needs the
  corpus.
- `ABAP_CLOUD_GUI_HOME` and `UI_KIT_HOME` are `migrate_report`'s alone
  (`lib/migrate.mjs`): the converter, and the ui-toolkit checkout its
  `deploy: true` brings into the build. `UI_KIT_HOME` is abap-cloud-gui's own
  variable for the same checkout, hence the name without a prefix.

**The backend.**

- `A2UI5_MCP_WORKSPACE`: a relative path is taken from the directory the
  server runs in, once - `workspaceRoot` resolves it, because the backend
  hands its paths to children running elsewhere. See [backends.md](backends.md).
- `A2UI5_MCP_BACKEND`: `npm` is the npm backend even beside a framework
  checkout; `clone` is the framework clone as the answer to "no checkout".
- `A2UI5_MCP_RUNTIME_VERSION`: the `@abap2ui5/node-runtime` release, X.Y.Z;
  default the project's pin, else the registry's latest - `A2UI5_MCP_OFFLINE`
  also stops that question.
- `A2UI5_MCP_PROJECT_DIR`: the project whose pins are read (`lib/project.mjs`).
- `A2UI5_MCP_PREBUILT_URL`: `https:` only - a plain `http:` URL off the
  loopback is refused unless `A2UI5_MCP_PREBUILT_INSECURE=1`. `downloadPrebuilt`
  verifies the archive against the `.sha256` sidecar the framework attaches
  beside it from the release after 1.148.0 on, and refuses to unpack such a
  release when the sidecar is missing, unreadable or malformed
  (`sidecarRequired`; a mirror must serve it too) - only a release up to
  1.148.0 unpacks unverified, and says so.
- The child-process timeouts: `A2UI5_MCP_LINT_TIMEOUT_MS` and
  `A2UI5_MCP_SCOPE_TIMEOUT_MS` (default 5 min), `A2UI5_MCP_BUILD_TIMEOUT_MS`
  (default 30 min; also the prebuilt download and the npm install) and
  `A2UI5_MCP_UNIT_TIMEOUT_MS` (default 10 min, the test runner). They are read
  through `timeoutOf` by name.
- `A2UI5_MCP_LINT_WORKER=0`: every lint a fresh abaplint process instead of
  the warm worker; `A2UI5_MCP_LINT_IDLE_MS`: how long that worker is kept
  without a request before it exits (0 = never).

**The browser.**

- `A2UI5_MCP_CHROMIUM`: the browser path; `CHROMIUM_BIN`, the linter's
  variable, is read after it - then Playwright's managed browser, then a
  system binary (`resolveChromium`).
- `A2UI5_MCP_UI5_CACHE_MB`: how many MB of the CDN's UI5 answers
  `run_app`/`interact_app` keep in memory across calls (default 64, 0 = off;
  `ui5RouteHandler`).
- `A2UI5_MCP_BSP_DIRS`: the directories, separated like `PATH`, whose abapGit
  WAPA files `run_app` and `interact_app` serve for
  `/sap/bc/ui5_ui5/sap/<bsp>/` - the controls of an addon such as
  custom-controls, which the backend does not serve. Authoritative when set,
  else the working directory and a `custom-controls` /
  `customer-frontend-extension` sibling (`lib/bsp.mjs`).
- `A2UI5_MCP_RENDER_PAGES`: the pages of `validate_view`'s warm render gate -
  concurrent calls queue on the pool (`renderPages` in `lib/renderer.mjs`).
- `A2UI5_MCP_SCREENSHOT_DIR`: the newest `SHOTS_KEPT` (50) PNGs are kept;
  older ones of that name pattern are removed after each picture, no other
  file ever is. The default is deliberately not the install directory (that
  is inside `node_modules` for an npx/npm install), and it is used only while
  it is a real directory of the user's own, created 0700 - otherwise the PNG
  is returned but not saved, under `screenshotNotSaved`, and no build log is
  kept there (`lib/private-dir.mjs`).

**The network.**

- `A2UI5_MCP_OFFLINE=1`: no CDN fallback for UI5, and no GitHub mirror either.
- `A2UI5_MCP_REMOTE=0`, `A2UI5_MCP_REMOTE_DIR`, `A2UI5_MCP_REMOTE_TTL_MS` and
  `A2UI5_MCP_REMOTE_REF` are the mirror's; see [mirror.md](mirror.md).
- `GITHUB_TOKEN` / `GH_TOKEN`: sent to `api.github.com` only - it raises the
  docs tree listing's rate limit; never to `raw.githubusercontent.com`, which
  answers a token it rejects with 404, and a token the API refuses is dropped
  with a warning.

**The surface.**

- `A2UI5_MCP_TOOLS` narrows the tool list to groups and single tools
  (`lib/toolsets.mjs`); see "The tool surface" in [AGENTS.md](../../AGENTS.md).
- `A2UI5_MCP_UI` (`auto`/`on`/`off`: whether the app tools declare their MCP
  Apps screen) and `A2UI5_MCP_APP_FORMAT` (`snapshot`/`adaptive-card`: their
  default answer format); see [app-tools.md](app-tools.md).
- The system mode's `A2UI5_MCP_SYSTEM_URL` / `_USER` / `_PASSWORD` /
  `_PASSWORD_CMD` / `_CERT_SHA256` / `_INSECURE_TLS` and its write half's
  `A2UI5_MCP_SYSTEM_WRITE` / `A2UI5_MCP_SYSTEM_WRITE_ALLOW`; see
  [system-mode.md](system-mode.md).

**The tests only** (not read by the server, so not in `server.json`).

- `A2UI5_MCP_NETWORK_TESTS=1`: the three `npm test` files that reach the
  registry - npm-integration, agent-integration and migrate's deploy test -
  run. They are opt-in, half a minute and more each; `ci.yml` sets it in the
  `smoke` job. `A2UI5_MCP_SKIP_NETWORK_TESTS`: they skip even then.
