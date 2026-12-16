# AGENTS.md — mcp-server

Single source of truth for agents working on the **abap2UI5 MCP server** —
the `app_guide → validate_view/screenshot_view → deploy_app → build_backend →
run_app` loop exposed to MCP clients, no SAP system required.

**The loop has a cheap half and an expensive half, and keeping them apart is
the point.** `validate_view` and `screenshot_view` both work from SOURCE
through the linter's render harness: seconds, no backend, no transpile, and
blind to everything that only exists at runtime. `build_backend`/`run_app`
boot the real transpiled app: seconds per build on the npm backend after a
first install (tens of minutes for a full corpus build), and the only place
the ABAP actually runs. A tool that moves work from the second half
to the first is worth more here than almost anything else — the expensive half
is what an agent's feedback loop is made of.

> This entire project is in **English**. No non-ASCII **literal** goes in a
> source file — the CAPABILITIES.md status marks are built with
> `String.fromCodePoint` for exactly this reason (`lib/capabilities.mjs`), so
> a parser's data can never depend on how an editor saved a glyph. Prose is a
> different matter: comments and the tool descriptions have always used em
> dashes and stay as they are. (This paragraph said "source files are 7-bit
> ASCII", which no file in the repo has ever been, `lib/capabilities.mjs`
> included.) **`test/ascii.test.mjs` is the gate**, over `server.mjs` and every
> `lib/*.mjs`: everything above U+007F fails except the prose punctuation
> listed there by code point (em dash, en dash, section sign), each with the
> reason it is allowed. An emoji, an invisible character or a homoglyph letter
> is refused by file and line — build it from its code point instead, the way
> `lib/capabilities.mjs` builds the status marks.

## The one thing to understand first: this repo cannot work alone

mcp-server **bundles no content**. Every tool reads live from sibling checkouts,
resolved per call in `lib/repos.mjs` (explicit env var, then the `../<name>`
sibling of this repo — plus, for abap2UI5, the in-repo `.abap2UI5` clone that
samples-controls' `npm run node:setup` creates). A **set env var is
authoritative**: when it points at a directory without the expected checkout,
the repo resolves to null and the tool reports the misconfiguration — there
is no silent fallback to the sibling guess.

The one thing that is not read from a checkout is the BACKEND when there is
no framework checkout: the npm package `@abap2ui5/node-runtime`, installed
per release into the workspace (see "The expensive half with one checkout —
or none"). It is still not bundled - the server installs the release the
project pins (or `A2UI5_MCP_RUNTIME_VERSION`, or the registry) names, at exact versions, and
reads it live like a checkout.

| Env var | Default sibling | Used for |
| --- | --- | --- |
| `SAMPLES_CONTROLS_HOME` (was `AI_DEMOKIT_HOME`, still read) | `../samples-controls`, `../abap2UI5-api`, `../ai-demokit` | CAPABILITIES.md (re-parsed on every query), `catalogue.json` + `SAMPLES.md` (the control catalogue `examples` searches), `scripts/generation-prompt.txt`, `scripts/scope-of.mjs`, `scripts/e2e-build.mjs`, `abaplint.jsonc`, `src/zz_dev/` (deploy target), `node_modules/@openui5/*` (UI5 runtime for screenshots) |
| `A2UI5_HOME` | `../abap2UI5` | `.claude/skills/{abap-check,ui5-check}/SKILL.md` (`pitfalls`), `docs/agents/building-apps.md` (`app_guide`), `src/02/z2ui5_if_client.intf.abap` (`api_reference`) - and, WHEN a checkout is there, the backend: `node/srv/express.mjs` (backend server), `node/downport/` + `node/setup/abap_transpile.json` (incremental build), `node/output/`. Without one the backend is the npm package `@abap2ui5/node-runtime` (below), and nothing needs this checkout |
| `SAMPLES_HOME` | `../samples`, `../abap2UI5-samples` | `catalogue.json` (preferred) + `SAMPLES.md` (fallback, and the src/00 area) — one of the three catalogues `examples` searches |
| `SAMPLES_STACK_HOME` | `../samples-stack`, `../abap2UI5-samples-stack` | `catalogue.json` (preferred) + `SAMPLES.md` (fallback) — the stack-dependent catalogue (OData, RAP, APC, launchpad) |
| `APP_TEMPLATE_HOME` | `../app-template`, `../abap2UI5-app-template` | `template.json` and the files it lists — what `scaffold_app` serves and renames, and what `add_agent_setup` writes into an existing project by the `agentSetup` key (both are dead without this checkout or its mirror) |
| `DOCS_HOME` | `../docs` | `docs/**/*.md` — the documentation site's sources, searched live by `docs_search` |
| `ADDONS_HOME` | `../abap2ui5-addons.github.io` (also spelled `abap2UI5-addons.github.io`) | `src/data/catalog.ts` (the groups and which repository sits in which) and `src/data/addons/<repo>.json` (the facts of each) — the catalogue of abap2UI5-addons the `addons` tool reads; mirrored when absent |
| `ABAP_CLOUD_GUI_HOME` | `../abap-cloud-gui` | `tools/report2ui5/lib/{convert,textpool,report}.mjs` (`tools/report2cloud/lib` in the addon's 1.0.0) — the report converter `migrate_report` imports in-process, with the checkout's own `node_modules` (`npm ci` there; LOCAL only, no mirror - `resolveCloudGui`, not in `RESOLVERS`); with `deploy: true` also its `src/01`, and the popups beside it (`POPUPS_HOME`, else `.deps/popups` of the checkout, `../popups` beside it, its `build/popups` - in that order, `resolvePopups`) |
| `AI_VIEW_CHECK_HOME` | `../linter` (legacy aliases: `../abap2UI5-linter`, `../ai-view-check`) — which for an npm/npx install is ALSO where npm hoists the declared peer `@abap2ui5/linter` (`node_modules/@abap2ui5/{mcp-server,linter}`), then an INSTALLED one elsewhere: `<cwd>/node_modules/…` (app-template's devDependency), the server's own `node_modules/…`, then wherever Node's resolver finds the package from `lib/repos.mjs` (`viewCheckCandidates`, `nodeResolvedViewCheck`) | `validate_view` + `fix_view` + `screenshot_view`: dynamic import of the linter's package `exports` entries `.`, `./findings`, `./config`, `./rule-docs` (via `importViewCheck`) |

One more checkout is read but not by this server: **`OPENUI5_SRC`** (default
`../fork-openui5`, relative to the SAMPLES-CONTROLS checkout, not to this one)
is where samples-controls' `scripts/scope-of.mjs` reads the OpenUI5 JSDoc from,
so `scope_of` needs it as much as it needs the corpus. It used to be named
only inside that tool's description in `lib/tools.mjs`, which is the one place
a maintainer setting a machine up does not look.

Also: `A2UI5_MCP_PORT`, `A2UI5_MCP_OFFLINE=1` (no CDN fallback for UI5, and
no GitHub mirror either), `A2UI5_MCP_CHROMIUM` (browser path; `CHROMIUM_BIN`,
the linter's variable, is read after it — then Playwright's managed browser,
then a system binary, `resolveChromium`), `A2UI5_MCP_UI5_CACHE_MB` (how many MB of the
CDN's UI5 answers `run_app`/`interact_app` keep in memory across calls;
default 64, 0 = off, `ui5RouteHandler` below), `A2UI5_MCP_BSP_DIRS` (the directories, separated like `PATH`, whose abapGit
WAPA files `run_app` and `interact_app` serve for `/sap/bc/ui5_ui5/sap/<bsp>/`
- the controls of an addon such as custom-controls, which the backend does not
serve; authoritative when set, else the working directory and a
`custom-controls`/`customer-frontend-extension` sibling, `lib/bsp.mjs`),
`A2UI5_MCP_RENDER_PAGES` (the
pages of `validate_view`'s warm render gate - concurrent calls queue on the
pool; default 2, 1 to 8, `renderPages` in `lib/renderer.mjs`),
`A2UI5_MCP_SCREENSHOT_DIR` (where `run_app` and `interact_app` write their
PNGs - the newest `SHOTS_KEPT` (50) of them, older ones of that name
pattern are removed after each picture, no other file ever is; default
`<tmp>/abap2ui5-mcp-screenshots`, and deliberately not the
install directory — that is inside `node_modules` for an npx/npm install;
the default is used only while it is a real directory of the user's own,
created 0700 - otherwise the PNG is returned but not saved, under
`screenshotNotSaved`, and no build log is kept there - `lib/private-dir.mjs`),
`A2UI5_MCP_PREBUILT_URL` (where `build_backend` mode `prebuilt` downloads
from; default the framework release asset, see below - `https:` only, a
plain `http:` URL off the loopback is refused unless
`A2UI5_MCP_PREBUILT_INSECURE=1`; `downloadPrebuilt` verifies the archive
against the `.sha256` sidecar the framework attaches beside it from the
release after 1.148.0 on, and refuses to unpack such a release when the
sidecar is missing, unreadable or malformed (`sidecarRequired`; a mirror
must serve it too) - only a release up to 1.148.0 unpacks unverified, and
says so), the mirror knobs
`A2UI5_MCP_REMOTE=0` / `A2UI5_MCP_REMOTE_DIR` / `A2UI5_MCP_REMOTE_TTL_MS`
(below), `GITHUB_TOKEN`/`GH_TOKEN` (sent to `api.github.com` only — it raises
the docs tree listing's rate limit; never to `raw.githubusercontent.com`, which
answers a token it rejects with 404, and a token the API refuses is dropped
with a warning), `A2UI5_MCP_WORKSPACE` (where the npm backend installs, its
sandbox lives and a framework clone lands, below; a relative path is taken
from the directory the server runs in, once - `workspaceRoot` resolves it,
because the backend hands its paths to children running elsewhere), `A2UI5_MCP_BACKEND`
(`npm`: the npm backend even beside a framework checkout; `clone`: the
framework clone as the answer to "no checkout", the default before the npm
backend), `A2UI5_MCP_RUNTIME_VERSION` (the `@abap2ui5/node-runtime` release,
X.Y.Z; default the project's pin, else the registry's latest -
`A2UI5_MCP_OFFLINE` also stops that question), `A2UI5_MCP_PROJECT_DIR` (the
project whose pins are read, `lib/project.mjs`; default the cwd), `A2UI5_MCP_NETWORK_TESTS=1` (the three `npm test` files that
reach the registry - npm-integration, agent-integration and migrate's
deploy test - run; they are opt-in, half a minute and more each, and
`ci.yml` sets it) and `A2UI5_MCP_SKIP_NETWORK_TESTS` (they skip even then),
and the child-process timeouts `A2UI5_MCP_LINT_TIMEOUT_MS` /
`A2UI5_MCP_SCOPE_TIMEOUT_MS` (default 5 min), `A2UI5_MCP_LINT_WORKER=0`
(every lint a fresh abaplint process instead of the warm worker, below),
`A2UI5_MCP_LINT_IDLE_MS` (how long that worker is kept without a request
before it exits; default 10 min, 0 = never), `A2UI5_MCP_UI` (`auto`/`on`/`off`:
whether the app tools declare their MCP Apps screen, below),
`A2UI5_MCP_APP_FORMAT` (`snapshot`/`adaptive-card`: the app tools' default
answer format, below), the system mode's `A2UI5_MCP_SYSTEM_URL` / `_USER` /
`_PASSWORD` / `_PASSWORD_CMD` / `_CERT_SHA256` / `_INSECURE_TLS` (below) and its write half's
`A2UI5_MCP_SYSTEM_WRITE` / `A2UI5_MCP_SYSTEM_WRITE_ALLOW` (below), `A2UI5_MCP_BUILD_TIMEOUT_MS`
(default 30 min, also the prebuilt download and the npm install) and
`A2UI5_MCP_UNIT_TIMEOUT_MS` (default 10 min, the test runner).

### The read-only GitHub mirror — the cheap half without any checkout

The knowledge tools read committed FILES and nothing else: the guide, the
interface, the two catalogues of pitfalls, the capability map, the porting
brief, three sample catalogues, the docs tree, the template, the addons
catalogue. None of that
needs an npm install or a build, and yet every one of those tools was dead
until three to six repositories had been cloned next to this one — in a fresh
project that is the whole first hour. So `lib/remote.mjs` gives the cheap half
a fallback: when NO local checkout resolves and NOTHING is configured, the
files a tool reads are fetched from `raw.githubusercontent.com` (the docs tree
listed through the repository tree API) into a per-user cache directory that
looks like a checkout — same relative paths, plus a marker file
`.abap2ui5-mirror.json` — and the resolvers hand that directory out as the
repo. Every reader keeps reading files from a root; nothing is bundled or
paraphrased; the copy is at most a day old (`A2UI5_MCP_REMOTE_TTL_MS`).
`lib/repo-dirs.json` names the GitHub repository per key (the `a2ui5` entry
exists for this — the framework's resolver used to carry its names as
literals), `REMOTE_FILES` in `lib/remote.mjs` says which files each mirror
carries, and `REMOTE_TOOLS` which tools trigger which mirror; `server.mjs`
hydrates before the tool runs and before a resource read.

Four rules, each pinned by `test/remote.test.mjs` and
`test/missing-siblings.test.mjs`:

- **A set env var stays authoritative.** `A2UI5_HOME=/nowhere` is a
  misconfiguration to report, never to download around — the mirror is only
  the answer to "nothing configured, nothing next to me", and the
  missing-checkout message says so when an env var is the reason.
- **The mirror is read-only, and the tools that write or build refuse it.**
  `deploy_app`, `deploy_folder`, `read_app`, `remove_app`, `scope_of`, `build_backend`,
  `run_app`, `interact_app`, `run_unit_tests` and `backend start` resolve
  with `{ local: true }` (`missingLocalSiblingMessage` in `lib/siblings.mjs`)
  and never write into or build out of a mirror. `corpus()` and `a2Local()`
  in `lib/sandbox.mjs` are the two doors to the sandbox and the backend, and
  both are local-only - a mirror of the framework is simply no checkout, so
  with nothing else there the npm backend runs the apps and the mirror goes
  on serving the guide. `add_agent_setup` is a writer that READS a mirror:
  the template it executes is only read (like `scaffold_app`'s), what it
  writes is the project the agent named - and the one piece of the template
  it would run as code, `scripts/check-pin.mjs` for the pin warning, it
  imports from a local checkout only and skips over a mirror.
- **A download is capped in size, not only in time.** `readCappedText`
  reads a mirror file, the docs tree listing and the release list up to
  `TEXT_MAX_BYTES` (8 MB; the largest, samples-controls' `catalogue.json`,
  is 0.34 MB), `downloadPrebuilt` the backend archive up to
  `PREBUILT_MAX_BYTES` (200 MB; 2.7 MB for 1.146.0) - refused unread when
  the answer declares more, cut at the cap when it streams more, said by
  URL (the archive's cap is pinned in `test/interact.test.mjs`). Raise a
  cap only with a measured size behind it.
- **A failed download degrades to what was there before.** With a cached
  mirror the stale copy stands in (`stale: true`); without one the tool
  degrades with its usual message plus the reason (`remoteStatus`). A
  half-fetched mirror is never written: every file arrives first, then all of
  them are written, then the marker. A failure is the answer for
  `FAILURE_BACKOFF_MS` (3 min) before the download is tried again - every
  tool call hydrates, and a network that swallows requests cost each call
  the 20 s fetch timeout once more - and the wait doubles with each
  failure in a row, per key (`failureBackoffMs`: 3, 6, 12 min ... capped
  at the mirror TTL, never under the first step), a success starting it
  over. The backoff used to be a fixed 3 min, deliberately: a user who
  fixes the network should see the mirror within minutes. That still holds
  for the first hour (3 + 6 + 12 + 24 min), but a machine that is simply
  offline without `A2UI5_MCP_OFFLINE` stalled the 20 s timeout every
  three minutes per mirror for a whole day of calls; now it stalls a
  handful of times and then once per TTL. `hydrate`'s answer carries
  `failures` and `backoffMs`, `remoteStatus` says when the next try is,
  and `test/remote.test.mjs` walks the doubling on a fake clock.

`read_example` is the tool that made the mirror worth having: an `examples`
hit is a class name and a path, and an agent without the checkout could not
read it. It fetches single files on demand (`fetchRemoteFile`, under the same
path whitelist `safeRelPath`), from the checkout when there is one.

### The expensive half with one checkout — or none

The corpus used to be a precondition of every tool past `validate_view`, and
then the framework checkout was; neither is any more. **Which backend runs
the apps is decided per call** (`backendKind` in `lib/sandbox.mjs`, the pure
half `decideBackend`), from what is there - nothing is remembered but the
checkouts themselves:

- **checkout** - a framework checkout resolves (`A2UI5_HOME`, a sibling, the
  corpus' `.abap2UI5`, or a clone `build_backend` made in the workspace).
  Everything under "With a framework checkout" below applies, unchanged.
- **npm** - no checkout, nothing configured: `@abap2ui5/node-runtime`
  (`lib/npm-backend.mjs`, the next section). The default on a bare machine;
  `A2UI5_MCP_BACKEND=npm` chooses it beside a checkout (which keeps serving
  the guide, the interface and the pitfalls).
- **missing** - `A2UI5_HOME` is set and is not a checkout: reported, never
  built around (the rule every repository follows here; the missing-siblings
  suite pins it).
- **clone** - `A2UI5_MCP_BACKEND=clone` and no checkout yet: the old
  default, `build_backend` clones the release first.

Once a clone exists it IS a checkout: the choice persists as the directory,
and deleting `~/.abap2ui5-mcp/abap2UI5` goes back to the npm default
(`setup_status` says so beside it). `build_backend` mode `prebuilt` and
`transpile` clone when there is no checkout - they genuinely need one - and
are therefore the explicit way to the clone; mode `npm` is refused while a
checkout is the backend in use (it would build a backend nothing serves),
before the running backend is stopped - and the mirror case the same way:
under `A2UI5_MCP_BACKEND=npm` the package stays the backend in use whatever
a build makes, so modes `prebuilt`, `transpile` and `full` are refused
(`npmPreferenceProblem`) instead of building a checkout (or cloning one)
that run_app then ignores while build_backend reports it built.

**Where the expensive half lives.** `lib/runtime.mjs` is the door: it
re-exports everything the modules below export, and `server.mjs`,
`scripts/ci-unit.mjs` and the tests import it and nothing else. It was one
file of 3,600 lines and is split along its seams; the modules import each
other directly, never the door (an import of `lib/runtime.mjs` from inside
would be a cycle through every one of them). A new export lands in the
module it belongs to and reaches the door by its `export *`.

| Module | What it holds |
| --- | --- |
| `lib/sandbox.mjs` | `corpus()`, `a2Local()`, the backend choice (`backendKind`, `decideBackend`), `sandbox()`, the screenshot dir, `PORT` / `BACKEND_HOST` |
| `lib/deploy.mjs` | the class-name gate, `deployApp` / `removeApp`, `deployFolder` / `folderObjects` (deploy_folder), the dev copies (`syncDevCopies`), the checkout build fingerprint, `readAppSource`, `listDevApps` |
| `lib/lint.mjs` | the lint configs per backend, `lintApp` (warm worker or a fresh process; `objectsMatcher` filters it to deploy_folder's objects), `runScopeOf` |
| `lib/build.mjs` | `planBuild`, `buildBackend` (single flight), and the build log `build_log` reads - the log is written by the build, so it stays beside it |
| `lib/prebuilt.mjs` | the release asset (`downloadPrebuilt`, the size cap, the `.sha256` sidecar, the layout check), the framework clone, `transpileFramework` |
| `lib/backend-process.mjs` | the backend child: `startBackend` / `stopBackend`, liveness, `appChildEnv`, `builtAppClasses` |
| `lib/ui5-routing.mjs` | the benign console rules, UI5 from the local `@openui5` packages, the CDN cache (`ui5RouteHandler`) |
| `lib/bsp.mjs` | the frontend files of addons with controls, served from their abapGit BSP files (`bspRoots`, `bspIndex`, `bspRouteHandler`) |
| `lib/browser.mjs` | Chromium (`resolveChromium`, `getBrowser`), `runApp`, `interactApp`, the screenshots |
| `lib/unit.mjs` | `runUnitTests`: the runner filtered to the classes (and the one `method`) asked for and made to go on after a failure (`keepGoingRunner`), `parseUnitOutput`, the ABAP line of a failure (`abapPosition`) |
| `lib/setup-status.mjs` | `setupStatus`, `scopeOfNote` |
| `lib/spawn.mjs` | the child processes of all of them: timeouts, tree kills, `localBin` (it was the first module out) |

#### The npm backend - `lib/npm-backend.mjs`, `lib/npm-host.mjs`

WHY: without a checkout, `build_backend` used to shallow-clone the framework
and run `npm ci` there - its whole development toolchain (186 MB of
node_modules for 1.145.0: Playwright, @ui5/cli, eslint, c8, terser) only to
get a transpiler and abaplint - then download the release's backend asset.
Every CI run of every app repository paid that through `abap2ui5-unit`. The
package carries what the loop needs from ONE release commit: `output/` (the
framework transpiled; `init.mjs` boots it), `downport/` (the same commit's
ABAP, what apps are transpiled against), `srv/host.mjs` (`initialize`,
`createHandler`, `createApp`, `serve`) and in its package.json
`abap2ui5.transpiler` (from the release after 1.145.0 also
`abap2ui5.openAbapCore`). The host also serves the deployed HTTP handlers -
any class implementing `if_http_extension` - at `/__a2ui5/icf/<CLASS>`,
through the release's `createHandler({ handlerClass })` on an express app of
its own, in front of the framework's (`lib/icf.mjs`; `call_handler` is the
tool, the banner says `handlers: ...`). A release without `createHandler`
serves as before. The workspace (`A2UI5_MCP_WORKSPACE`, default
`~/.abap2ui5-mcp`):

    runtime/<version>/   package.json + package-lock.json (exact versions),
                         node_modules (--ignore-scripts), apps/, and the
                         install marker .abap2ui5-mcp-runtime.json
    runtime/current.json the release the last build used
    runtime/registry.json the registry's latest, as last asked
    open-abap-core/<sha>/ the standard library, by commit
    express-icf-shim/<sha>/ the ICF layer, by commit - a full-transpile
                         release only (below)
    sandbox/             the dev apps' sources - outside runtime/, so a new
                         release keeps every deployed app

- **The release**: `A2UI5_MCP_RUNTIME_VERSION`, else the PROJECT's pin
  (`lib/project.mjs`: the `branch` of the abap2UI5 dependency in the
  abaplint.jsonc of `A2UI5_MCP_PROJECT_DIR`, default the cwd the client
  started the server in - the release the project's lint resolves against,
  the one `abap2ui5-unit` always ran; a pin before 1.145.0, which the package
  does not exist for, is skipped and `setup_status` says so under
  `projectPinNote`), else the registry's latest -
  asked through `npm view`, so the registry, proxy and CA npm is configured
  with are the ones asked, the same the install then uses: both run in the
  workspace (`npm view` in `runtime/`, the install in `runtime/<version>`),
  so both read the user's npm config and `npm_config_*` - and neither a
  project `.npmrc` of the directory the server was started in (the lookup
  used to, the install never did); cached for the
  mirror's TTL (a cached release the install then cannot find - unpublished,
  or npm pointed at another registry since - is asked again once instead of
  failing every build until the cache expires) - else (offline, or the
  registry unreachable) the newest
  installed release. `currentRuntimeVersion` is the synchronous answer the
  boot, test and status paths use: the pin, the last build's, the newest
  installed. Versions and shas from the registry are validated before they
  become a path or an argument.
- **The install**: the package, express within its peer range (recorded
  exact by `--save-exact`), `@abaplint/transpiler-cli` at
  `abap2ui5.transpiler` (else the package's `@abaplint/runtime` pin - the two
  are released in lockstep) and, for the lint, `@abaplint/cli` at
  the project's own pin (its lockfile, its package.json - `lintCliVersion`),
  else app-template's (the same two files), then `ABAPLINT_CLI_FALLBACK`,
  said in `setup_status`) with `@abaplint/core` at
  the SAME version beside it - what the warm lint worker parses with (the
  CLI bundles its own core, and only the matching version may stand in for
  it; an install from before the pair gets the core added by the next lint
  or build). Queued per directory, so
  a lint and a build never run two npm processes over one node_modules; a
  complete directory costs two file reads. `abap2ui5-unit`, which does not
  lint, leaves both out.
- **open-abap-core** at the release's commit: `abap2ui5.openAbapCore`, else
  `KNOWN_OPEN_ABAP_CORE` (1.145.0: b2d219df, abap2UI5's `fetch-deps.mjs` at
  tag 1.145.0 = the package's `abap2ui5.commit`), else HEAD resolved to a sha
  and said so. `git init` / `fetch --depth 1 <sha>` / `checkout` into a
  temp dir, `rev-parse` verified, renamed into place: shared by sha, never
  half there.
- **The build** (`buildApps`): the transpiler has no option to leave its
  libraries out of the output - it transpiles and writes every dependency
  object too (737 objects, 1148 files for one app class) - so it writes into
  a staging directory, and `apps/` receives only the files of the sandbox's
  own objects. Their imports of anything else are pointed at the package's
  `./output/*` export: **a second copy of a framework module is the bug to
  avoid** - cx_root's copy would register itself over the package's in
  `abap.Classes`, and every `e instanceof abap.Classes['CX_ROOT']` the
  framework's CATCH compiles to would then miss the exceptions of the first.
  Two output layouts, by the transpiler the release records
  (`outputLayout`; the staging's layout must be the package's `output/`
  one, else the build fails - another transpiler was installed):
  **flat** (transpiler before 2.14, releases up to 1.146.0) - one folder,
  `await import("./cx_root.clas.mjs")`, rewritten here (`rewriteImports`)
  to `<pkg>/output/cx_root.clas.mjs`; **folders** (2.14 on) - the sandbox
  in `project/`, each library in a folder of its own
  (`await import("../open-abap-core/cx_root.clas.mjs")`), `init.mjs` and the
  runner `index.mjs` at the top, and the package's `output/` alike. There
  the package's own `setup/own-apps.mjs` (the bin `abap2ui5-own-apps`), run
  as a child like the transpiler, copies `project/` into `apps/` and points
  every other import at `<pkg>/output/<folder>/<file>` - the package indexes
  its own folders, so no copy of that logic lives here; a release of that
  layout without the file fails the build. `apps/` is flat either way: the
  runner's `"./project/<file>"` test modules become `"./<file>"`
  (`flatRunner`), and the boot order is read off `init.mjs`'s
  `./project/` imports. Whichever wrote `apps/`, an import there of
  anything but a dev module beside it or the package - an unknown shape, a
  `../<folder>/` one - fails the build (`strayImports`) instead of the
  boot. `apps/index.mjs` is the transpiler's runner, which lists no
  dependency's tests - the dev apps' alone; `apps/init.mjs` is the ONE boot
  (`initialize()`, `accelerate()` when the release exports it, the dev
  modules in the transpiler's own order) that the runner and the host both
  import. apps/ is swapped in whole, which is what prunes a removed app, and
  a failed build leaves the last good one served. **A build nothing changed
  for is not made**: the record `apps/.abap2ui5-mcp-build.json` carries a
  `fingerprint` (`buildFingerprint`: the sandbox's file names and bytes,
  the release, the transpiler version, the open-abap-core commit), and a
  `buildApps` whose fingerprint is the record's answers `unchanged: true`
  without transpiling - and without the stop: `beforeBuild` (the server's
  `stopBackend`) is called by the build only when one really starts, so the
  backend and the app tools' sessions on it (their generation is its pid)
  stay. `build_backend`, and `verify_app`'s and `migrate_report`'s build
  stages through it, say `unchanged: true` then; a changed byte, a new
  release or another transpiler builds as before.
- **The full transpile** (`buildFull`, a release after 1.147.0 -
  `fullTranspileOf`: it records `abap2ui5.expressIcfShim` and carries
  `setup/transpile.mjs` and `srv/framework.mjs`): the build above is turned
  round, the way the transpiler's maintainer asked for on
  abaplint/transpiler#1999 - one transpile of everything, one transpiler
  version, nothing rewritten. `fullTranspileConfig` puts the sandbox and the
  package's `downport/` in as the two inputs (they land in `project/`
  together), open-abap-core and express-icf-shim (`ensureGitLibrary`, at
  `<workspace>/express-icf-shim/<sha>`) in as libraries BY URL - the url
  names a library's folder in the output, and the package's host imports
  `express-icf-shim/` by that name - with the package's own build options
  and the database hook at its path from the output folder. The staging is
  the new `apps/` itself: a complete runtime in the folder layout, the
  transpiler's `init.mjs` (every class and every table - `tableSchema` only
  checks the sandbox's are there) and its runner `index.mjs` as written
  (downport/ carries no test classes, the libraries' tests are never
  listed). The package's own `writeEntry( )` (setup/transpile.mjs, run as a
  child: `node -e` with the output as `argv[1]`, because the module runs as
  its bin when `argv[1]` is the file itself) writes `host.mjs` - the
  package's exports bound to this output - and its `claim.mjs`; the build
  adds `boot.mjs` (`appsBootSource`: `initialize()` and `accelerate()` from
  `./host.mjs`, the dev modules for the banner). The host imports
  `apps/boot.mjs` and takes the exports from `apps/host.mjs` and NEVER the
  package's entry point, which would boot the package's `output/` as a
  second runtime (the package refuses that before it happens). The record
  says `layout: "full"`, and `app_list` then names dev and framework apps
  by the sandbox's names (`builtAppClasses`), as on a checkout - `apps/`
  holds the framework too. The fingerprint carries the shim's commit.
  Measured against the packed release (`npm-package` of abap2UI5#2916): a
  changed build 16 s with both fetches (the transpile of the framework's
  thousand objects is most of it, against 8 s for the old one), an
  unchanged one 0 s, the unit run, the app start and the framework's CATCH
  of the app's own exception as before. `test/npm-runtime.test.mjs` and
  `test/npm-host.test.mjs` run it on the fixture's `layout: 'full'`
  release, whose entry point throws when imported.
- **Database tables** (TABL, with their DTELs): a sandbox may hold them -
  `migrate_report { deploy: true }` brings abap-cloud-gui's variant and
  layout stores (`z2ui5_cgui_var`, `z2ui5_cgui_lay`, the default stores
  since its PR #8), and `abap2ui5-unit` brings a project's tables
  (`<name>.tabl.xml` / `<name>.dtel.xml`, their XML alone). They are
  transpiler input (`transpileConfig` input_filter `clas|intf|tabl|dtel`),
  their `*.tabl.mjs` / `*.dtel.mjs` (the `abap.DDIC` registrations) are dev
  modules, and the transpiler's init.mjs - thrown away with the staging -
  holds their `sqlite.push(\`CREATE TABLE ...\`)`: `tableSchema` takes the
  statements of the sandbox's own transparent tables out of it
  (`transparentTables`: `<TABCLASS>TRANSP</TABCLASS>` - a structure is a
  TABL too and has none), and `apps/init.mjs` runs them on the runtime's
  `DEFAULT` connection after `initialize()`, before the dev modules (`IF
  NOT EXISTS`: a table the package already has is left alone). A
  transparent table without a statement fails the build - the transpiler's
  output shape changed. The tables are empty at every boot, like the
  package's own. A sandbox without tables builds and boots byte for byte as
  before. The recipe is abap-cloud-gui's runtime test
  (`tools/report2ui5/test/runtime/backend.mjs`). On a checkout (and the
  clone `build_backend` mode prebuilt makes, which is one) nothing is
  needed: the incremental build copies every file of the sandbox into
  `node/downport`, and the framework's `node/setup/setup.mjs` creates every
  table the transpile found. With `A2UI5_MCP_BACKEND=clone` and no clone yet
  there is no sandbox at all, and the deploy says so (run `build_backend`
  first).
- **The host** (`lib/npm-host.mjs`, spawned by `startBackend` in place of
  `node/srv/express.mjs`): resolves the package from the runtime directory,
  imports `apps/init.mjs`, puts a `compress` export in front of the handler
  when the release has one (an express middleware, or a factory returning
  one), serves on 127.0.0.1 - and only requests addressed to a loopback
  name (Host `127.0.0.1`, `localhost`, `[::1]`) from no page or a loopback
  one (Origin), a 403 otherwise, so a browser page cannot reach it through
  DNS rebinding (`loopbackRequest`). Every client of the backend here -
  the start's port wait, run_app's and interact_app's Chromium, the app
  tools - connects to that bound address, `BACKEND_HOST` in
  `lib/sandbox.mjs`, and never to the name `localhost`, which can resolve
  to `::1` first (another local user's port, or none);
  `test/runtime.test.mjs` fails on a `localhost` in the code of
  `server.mjs`, `lib/` or `scripts/`. It prints a banner (release, dev modules,
  accelerate, compression - `backend status` shows it) and the "Listening
  on" the start waits for - and over a port another process holds, an
  error and exit 1 instead: it listens on a plain `http.Server`, never
  through express' `app.listen()`, whose callback express 5 also calls with
  the bind error (the host said "Listening on", exited, and the port wait
  was answered by the other process). `startBackend` fails a child that
  exits within `LIVENESS_MS` (0.5 s) of its "Listening on", on both
  backends - the port's owner answers the port wait at once, before the
  exit is seen, so the wait alone lost that race; a backend that dies
  later is caught by the next call (its sessions' generation). Start, stop,
  port and orphan handling are the checkout's, unchanged. The child's
  environment is an ALLOWLIST (`appChildEnv` - PATH, home, temp, TZ and
  locale, the Node/TLS/proxy variables, the Windows system ones; the list
  and why each is there sit beside `CHILD_ENV_ALLOW` in `lib/backend-process.mjs`),
  the same for the unit-test runner: both run the app, and `@KERNEL` reaches
  `process.env`. Plus `PORT` and `HOST`, and never `ALLOWED_HOSTS`
  (`backendEnv`): the framework's `express.mjs` reads `*` there as "no
  DNS-rebinding guard". A variable an app needs is the app's to carry, not
  a reason to widen the list - widen it only with the reader named. The build,
  lint, git and npm children keep the full environment: they run no app
  code, and git and npm need their own configuration (`GIT_*`,
  `npm_config_*`, credential helpers, the proxy).
- **Unit tests**: `apps/index.mjs`, filtered like the checkout's runner.
  NEVER the package's `output/index.mjs` - that is the framework's own suite.
  A full build's runner imports the output's own `init.mjs`, not
  `apps/boot.mjs`: the tests run on the transpiled runtime without the
  host's seams, as the framework's own suite does on a checkout.
- **Lint**: app-template's `abaplint.jsonc` retargeted
  (`frameworkLintConfig(text, npmLintTarget(...))`): the sandbox as the
  files, the release's `downport/` as the framework dependency; the config
  at the workspace root, abaplint from the runtime directory. The first lint
  on a bare machine installs the runtime. **The lint runs warm**
  (`lib/lint-host.mjs`, the child `lib/lint-worker.mjs`): one long-lived
  worker keeps an `@abaplint/core` Registry with the dependency folder
  parsed - the 2.6 s a fresh `abaplint --format json` spent mostly on the
  framework's parse, once - and a lint since then replaces the sandbox's
  changed files in it and runs `findIssues()` (milliseconds; the smoke
  against the real core: 900 ms cold, 9 ms warm). The worker answers the
  CLI's `--format json` shape exactly (lint-host serializes the issues the
  way the CLI's Json formatter does), and `lintOnce` consumes either the
  same way. The CLI stays the fallback, and `lintWarm` says why it ran:
  no `@abaplint/core` of the CLI's version beside it (a framework checkout
  usually has the CLI alone), a config the worker does not mirror (the
  corpus' own - its `global.files` is the whole corpus; the worker mirrors
  one `<sandbox>/**/*.*` glob of the sandbox, no exclude list, dependency
  folders only), a worker that died, `A2UI5_MCP_LINT_WORKER=0`. The
  dependency parse is keyed on the config, the folders' files by name,
  size and mtime, and the core version, so a new release, a pulled checkout
  or a changed config parse again by themselves. The timeout
  (`A2UI5_MCP_LINT_TIMEOUT_MS`) and the client's cancel kill the worker's
  tree and answer `timedOut` / `aborted` exactly as the CLI path does; the
  next lint starts a fresh worker. The worker is unreferenced while idle
  (it must not keep the server, or a test file, alive), ends with the
  parent's IPC channel, and is closed by the shutdown. **It is retired
  when idle**: a parsed framework is about 300 MB of RSS, and the worker
  held it for the server's life - after `A2UI5_MCP_LINT_IDLE_MS` (default
  10 min; 0 keeps it) without a request it is asked to exit (killed a
  second later if it does not), the slot cleared first so a lint that
  arrives while it exits starts a fresh worker at once and pays the cold
  parse once more (`retireWorker`). `test/lint-worker.test.mjs`
  runs it against a fake core that counts the dependency parses, the
  retirement on a fake clock.
- **Measured** (this container, cold npm cache): install 10 s, open-abap-core
  1 s, a build 7-8 s (the transpile of the dependency graph - see above - is
  all of it), unit tests 1 s, backend start 1 s.
  `test/npm-integration.test.mjs` runs that whole loop against the registry.

#### With a framework checkout - and what both backends share

- **The dev sandbox has three homes** (`sandbox()` in `lib/sandbox.mjs`): the
  corpus' `src/zz_dev` when a corpus checkout is there, the framework
  checkout's `node/zz_dev` otherwise (the framework gitignores it), the npm
  workspace's `sandbox/` when the npm backend is in use. All answer
  `{ kind, root, dir }`, and `deployApp`, `readAppSource`, `removeApp`,
  `listDevApps`, the lint and the builds ask `sandbox()` and nothing else.
  The lint differs per home on purpose: the corpus' relaxed config for the
  corpus (`corpusLintConfig`), and for the framework and npm sandboxes
  **app-template's `abaplint.jsonc`** retargeted at them
  (`frameworkLintConfig`: `global.files` on the sandbox, the framework's
  sources as the local `dependencies[].folder` instead of the clone the
  template asks abaplint for, the customer namespace as the naming rule) -
  the lint a real project runs, read from the template checkout or its
  mirror (`REMOTE_TOOLS.deploy_app` hydrates the template for that one
  read). Measured with a checkout: 2.6 s for a lint through the CLI (the
  warm worker above needs `@abaplint/core` at the CLI's version in the
  checkout's node_modules, which the framework does not install - the CLI
  is the lint there unless somebody adds it), 9 s for the
  incremental transpile, 1.4 s for the class's unit tests. The incremental
  build has the same "nothing changed" answer as the npm one:
  `checkoutFingerprint` hashes the sandbox by content, the transpiler
  version, the transpile config and `node/downport` by every file's name,
  size and mtime (the dev copies among them - `syncDevCopies` leaves a copy
  that already holds the sandbox's bytes untouched for exactly this reason,
  and reports what it wrote under `changed`), and a successful transpile
  records it in `node/output/.abap2ui5-mcp-build.json` with the `init.mjs`
  it wrote (mtime and size: a prebuilt download or a full build replaces
  that file, and the record is stale however the fingerprint reads). A
  build whose fingerprint and init.mjs are the record's answers
  `unchanged: true`, transpiles nothing and leaves the backend running. Deploying into
  the framework sandbox is also what found that `deploy_app`'s sidecar had
  no BOM: the template config enables `xml_bom`, the corpus config never
  asked.
- **`build_backend` mode `prebuilt` (and `transpile`) clone the framework
  when nothing is there** (`cloneFramework`): a shallow clone of the latest
  release (the highest plain `X.Y.Z` in the GitHub release list -
  `latestPlainRelease`; not `releases/latest`, which names the `X.Y.Z-702`
  downport the framework publishes seconds after each release; the default
  branch when the list cannot be read) into `A2UI5_MCP_WORKSPACE`, default
  `~/.abap2ui5-mcp/abap2UI5`, which `resolveA2UI5` lists as its last LOCAL
  candidate - a real checkout, not a mirror. Only when no `A2UI5_HOME` is
  set: a set env var that points nowhere is reported, never cloned around.
  `auto` clones only under `A2UI5_MCP_BACKEND=clone`; otherwise no checkout
  means the npm backend.
- **`run_app` serves UI5 from the CDN** when no corpus is there to serve the
  local `@openui5` packages (`libRoots` answers an empty list; `A2UI5_MCP_OFFLINE`
  keeps the hermetic 404) - on either backend. `libRoots` is memoised on
  the `@openui5` directory (`fileKeyed`: an install moves its mtime), and
  `resolveLocal` costs one non-throwing stat per root - a boot asks for
  hundreds of modules, and each used to read the directory, stat every
  package and then exists+stat the file (`test/runtime.test.mjs` counts).
  **What the CDN answered is kept across calls** (`ui5RouteHandler`): each
  call opens a browser context of its own - nothing of one page may reach
  the next - and a fresh context has an empty HTTP cache, so every
  run_app downloaded the bootstrap and a few hundred modules (several MB)
  again. The route for `sdk.openui5.org` serves the local packages first,
  then the hermetic 404 of `A2UI5_MCP_OFFLINE`, then a GET it has seen
  from a module-level map keyed by URL, else fetches the miss itself
  (`route.fetch`), keeps a 200 and answers from that response; a fetch
  that fails is handed back to the browser (`route.continue`) so the
  report carries its `net::ERR_...`. Bounded by `A2UI5_MCP_UI5_CACHE_MB`
  (default 64; 0 = off), the oldest entries evicted first; a cached
  answer carries the content type and the `access-control-*` headers only
  (the body kept is the decoded one). `test/runtime.test.mjs` drives the
  handler on a fake route and counts the upstream fetches: the second call
  makes none.
  **A boot that cannot start is not waited for**: `watchUi5` records every
  failed `/resources/` request of the page for `ui5LoadReport` (the
  sentence the report carries), and the moment the one for the BOOTSTRAP
  (`sap-ui-core.js`) fails it rejects `fatal`, which `bootOrUi5Failure`
  races against `waitForBoot` - the page used to sit out the whole 60 s
  timeout for a 404 or a refused tunnel answered within milliseconds
  (measured here with the CDN unreachable: 64 s to 2.8 s). A failed
  library or theme after the bootstrap is a note, never the end of the
  wait. And with `A2UI5_MCP_OFFLINE` set and no local packages the
  answer is known before anything runs: `openApp` returns the report
  without starting the backend or a browser (`early`, 2 ms;
  `test/backend.test.mjs` pins it, `test/interact-browser.test.mjs` the
  race on a fake page).
- **`setup_status`** is the read that says which of the above applies right
  now: per repository local / mirror / missing (with the env var or clone
  that fixes it), the sandbox and what is deployed there, the backend kind
  and why (for npm: the release and where the choice came from, the
  workspace, the transpiler, express and abaplint versions, the
  open-abap-core commit, what apps/ holds and `nextBuild` - what the next
  build_backend would do), built, running, the unit-test runner, the clone
  target, and whether git, tar, npm, npx and a Chromium are on the machine.
  Reads only - no registry, no npm, no git. `test/sandbox.test.mjs` pins the
  sandbox rules against a fake framework checkout under `A2UI5_HOME`,
  `test/npm-runtime.test.mjs` the npm backend's wiring against a fake
  workspace; `test/missing-siblings.test.mjs` pins that the sandbox message
  names both env vars and that `setup_status` answers with every checkout
  absent.

What still needs the corpus: `scope_of` (its script and the OpenUI5 checkout),
`generation_rules` and `capabilities` (mirrored when absent), and
`build_backend` mode `full`.

**`build_backend` mode `transpile`** is the framework's own build
(`transpileFramework`: `npm ci` when the checkout has no node_modules, then
`npm run downport` and `npm run auto_transpile` in it) - what the release
workflow runs to make the asset, run here for a checkout no asset exists for.
Measured: 2 min 16 s on this machine. `auto` takes it when the prebuilt
download answers 404, announced in the log; an explicit `prebuilt` does not.

**`verify_app`** is the loop as ONE call, composed in `server.mjs` out of the
single tools' handlers (`handle('validate_view', …)` and so on — one
implementation per stage, never a second): validate, deploy, build, unit (when
test classes were given), boot; the first failing stage stops it, everything
before it stays in `stages`, `stoppedAt` names it, and a missing linter skips
the validate stage rather than failing it.

**`verify_project`** is `verify_app` for a FOLDER, composed the same way:
`deploy_folder` (lint off), then the lint with the PROJECT's own
`abaplint.jsonc` (`projectLintConfig` in `lib/lint.mjs`: the folder and its
parents up to the repository root; retargeted by `frameworkLintConfig` with
`keepNaming` - the sandbox as the files, the framework as the one dependency,
the project's naming kept; other dependencies are named under `notResolved`,
never fetched), build, `run_unit_tests` for every class of the folder with a
`.clas.testclasses.abap`, and the boot of `class_name` or of the folder's one
app. Which app to boot is decided BEFORE the deploy: a folder of several apps
without `class_name` is refused with nothing written.

**`build_static`** (`lib/static-build.mjs`, browser side in
`lib/static-site/`) is abap2UI5/browser-demo's recipe for any project: the
folder's objects are copied into `<workspace>/static-input`, `buildNpm`
transpiles them WITH the framework into the runtime directory's `static/`
(a release with the full transpile - `boot.mjs` there is the proof), esbuild
bundles `static-site/entry.mjs` against its `init.mjs` (`bundleOptions`:
`keepNames` because RTTI reads the generated names, Node's `zlib`/`crypto`
as pako/@noble shims, the rest of Node as `empty.mjs`, `ENCODED_PATHS` for
the transpiler's `%23` imports), and the page, sql.js' wasm, `css/style.css`,
`.nojekyll` and the folder's BSP files (unpadded, `bspBody`) go beside it.
The entry adds three things browser-demo did not need: the endpoint is
compared without a trailing slash and `index.html`; a `<script>` whose src
is the endpoint (`?z2ui5-bundle=...`) is answered by the backend in the tab
through a blob URL, while reading `src` back gives the endpoint URL (the cc
bundle's URL is derived from it); and `/sap/bc/ui5_ui5/sap/...` is pointed at
the site's own files for script elements, fetch and XMLHttpRequest. The
tools are installed once into `<workspace>/static-tools` (`STATIC_TOOLS`).
`outProblem` keeps a build out of anything but a new, empty or earlier site
folder. Measured: a one-class project is 5.1 MB of bundle, served under
`/repo/` it boots, roundtrips, gzips and loads the cc bundle.

**`build_static` with `self_contained`** (`lib/static-ui5.mjs`) puts UI5
under the site's `resources/`, for a host that lets a page load from nowhere
but itself. WHICH files is what only UI5 knows, so the site is run once:
`serveSite` serves it on 127.0.0.1 and answers a file under `resources/` it
does not have with a redirect to the CDN (`redirectTarget`), the page boots
in the browser `run_app` uses, and every answer that came from the CDN is
written under `resources/` (`resourcePathOf` decides where and refuses what
is not UI5's). Then UI5 itself loads what the boot did not need - the
libraries the project's view namespaces name (`librariesOf`, plus `libs`) -
and the page fetches each loaded library's texts and the locale data per
language (`textPaths`: UI5 loads a bundle only when a control first asks for
a text, so a popup's texts are not in the boot). A second boot with every
other host aborted and no redirect is the proof; what it still asked for is
`missing`. Three things the page (`static-site/entry.mjs`,
`CONFIG.selfContained`) does differently, each found by running a build in
an artifact viewer: the bootstrap's `src` is `resources/sap-ui-core.js`
beside the page and the `<link rel="preconnect">` to the CDN is dropped;
`.properties` files are stored and asked for as `.properties.txt`
(`storedName`, `textUrl` - a host of known file types answers 415 to the
real name); and `data-sap-ui-frameOptions` becomes `allow`, because
`trusted` locks the page (clicks land on a block layer, nothing is logged
for ten seconds) when another origin frames it. A language the site was not
built with falls back to the first one it has. Measured: the flight demo
(sap.m, sap.ui.core, sap.ui.layout, en + de) is 27 UI5 files, 9.4 MB, next
to the 5 MB bundle. Do not publish the two dot files to an artifact host -
it refuses them. It also refuses a file with a literal U+FFFD, which
sap-ui-core.js carries in a string (its CSS.escape stand-in): `storedBody`
writes a `.js` / `.json` file with the escape `\uFFFD` instead - the same
value - and the proof boot runs on those bytes.

**The second build on** (`lib/static-cache.mjs`). The crawl boots the site
twice against the CDN - tens of seconds - and its result depends on WHICH
UI5, never on the app's logic: so the collected `resources/` go into
`<workspace>/static-ui5/<key>`, `ui5CacheKey` being the release (or, with
none named, the runtime version, whose default is the CDN's newest - such a
set is renewed after `LATEST_TTL_MS`), `libs`, `languages` and the `sap.*`
literals of the sources (`namedNamespaces`, what `librariesOf` loads on top).
A build with that key copies the set; a rebuild into an `out` whose marker
records the same `ui5Key` keeps `resources/` in place (`ui5.cached`: `kept`,
`true`, `false`). `CACHE_KEEP` sets stay, the least recently used go first.
The marker also records a sha1 per file (`siteHashes`, dot files left out),
and the answer's `changes` (`siteChanges` against the marker before) is the
set a published copy needs again - the plugin's preview loop republishes
exactly that. Measured on the flight demo: 28 s for the first
self-contained build, 4 s for a rebuild after an edit, `changes.changed:
["app.js"]`.

**`interact_app`'s steps beyond click/fill/press/wait** (`lib/interact.mjs`
parses, `performAction` in `lib/browser.mjs` performs): `drag` is the mouse
(down, move in `steps`, up) from a point of an element to another element or
by dx/dy - a canvas or a splitter listens to exactly that; `screenshot` adds a
picture after its step (at most `MAX_STEP_SHOTS`); `read` answers an attribute
or a property, a long value cut at `READ_MAX`; `save` fetches the src/href of
an element INSIDE the page (data:, blob: and backend URLs alike) and writes it
to `<screenshot dir>/files`. Every download the page offers is written there
too and listed under `files` (`saveDownload`); names are made safe by
`safeFileName`, the newest `FILES_KEPT` are kept. `keep_open` keeps the
context in `sessions` (at most `MAX_SESSIONS`, closed after
`SESSION_IDLE_MS` idle and by `closeAppContexts`, i.e. every backend stop):
the next call passes `browser_session` instead of `class_name`, and its error
log starts empty while the listeners wired at the boot follow it
(`state.errors`).

**The addon BSPs** (`lib/bsp.mjs`) are served at
`/sap/bc/ui5_ui5/sap/<bsp>/` twice: by the Playwright route of run_app and
interact_app, and by the npm host itself (`hostBspServer` in
`lib/npm-host.mjs`, roots handed over as `A2UI5_HOST_BSP_DIRS` by
`backendEnv`) - an agent's own browser against `backend start` used to get
the framework's start page. The roots are `A2UI5_MCP_BSP_DIRS` or the cwd and
the addon siblings, then every folder `deploy_folder` deployed WAPA files
from (`registerBspRoot`). A page is served the way a system serves it
(`bspBody`): no blank at the end of any line - the 255-character padding goes,
and with it a blank the source had before a line break.

**`app_start` / `app_act` / `app_describe` / `app_list`** operate a running
app without a browser: `lib/appclient.mjs` speaks the abap2UI5 JSON protocol
to the backend `startBackend` serves (the app start, then `S_FRONT.ID` /
`EVENT` / `T_EVENT_ARG` plus the model delta, exactly as the UI5 frontend
sends them), keeps per session what the frontend keeps per component (the
views in their five slots, the models and who owns them, the draft id, the
unsent edits - `applyResponse` in `lib/snapshot.mjs`), and answers with the
**agent snapshot v1** `analyzeScreen` derives from the view XML and the
model. The normative snapshot v1 is the semantic profile of
abap2UI5/protocol (`profiles/semantic.md`, moved there from
`docs/agent-snapshot.md`, which points to it and stays the reference for
this implementation) - the VS Code extension and the ABAP agent addon
implement the same shape, so a change to the snapshot is a change to that
page in the same commit (and to the profile), and the shape test in
`test/snapshot.test.mjs` is where it shows. **It reads protocol 3 and
protocol 2, by the number the response declares** (`PROTOCOLS`,
`protocolOf` in `lib/snapshot.mjs`): abap2UI5 1.151.0 answers 3 (`VIEWS`,
`NAV`, `ACTIONS`; the backend states every popup teardown; the timer tick
marked `TIMER`), and a real system on an older
release - the system mode, the VS Code extension's - keeps answering 2
(`S_ACTION.T_SYSTEM`/`T_CUSTOM`; the client takes popup and popover down on
an app change) long after a release moves on, so dropping 2 would cut off
every system that has not upgraded. The fold is one (`viewChanges`,
`followUpActions`), the request differs only in `TIMER`, and a third
number is refused. The client follows the
protocol's frontend rules - the `PROTOCOL` check, `sap-contextid` per
session, the CSRF token handshake, one roundtrip at a time per session
(a second `act` with an event queues), the error body verbatim, the
popup/popover teardown on an `APP` change; the protocol's frontend suite
checks them (`abap2ui5-conformance frontend --adapter agent` in an
abap2UI5/protocol checkout, with `MCP_SERVER_HOME` pointing here), and
`test/appclient.test.mjs` has a unit test for each. Three rules:
**validate before sending** (an event that is not an action of the current
snapshot, a field that is not on it or not editable, a choice outside its
values is an error result naming what IS allowed, and a refused act changes
nothing - no blind wiring); **values without an event stay pending**, as
typing does in the browser (the frontend never sends a roundtrip without an
event, and apps branch on `check_on_event`); **a session is bound to the
backend process** that wrote its drafts (`backendGeneration`) - after a
restart it is refused with the reason, never answered with a backend error.
Every local-backend assumption of the client is an option of
`createAppClient` (`transport`, `location`, `generation`, `backendHint` -
docs/agent-snapshot.md "Embedding the client") because the VS Code extension
vendors the three modules unchanged and runs them against a real system: a
new assumption about the local backend goes behind an option with today's
behaviour as the default, never into a code path the extension has to wrap.
The snapshot module is pure and takes the linter's UI5 metadata
(`./properties` `loadSnapshot`) only as an optional refinement for controls
its own table lacks: the tools need a backend, never the linter.
`test/fixtures/agent/*.json` are real request/response pairs of
abap2UI5/samples and samples-controls apps and of abap-cloud-gui's
report2cloud runtime harness (recorded by driving the client against
`@abap2ui5/node-runtime`; all on protocol 2 but `agent-p3`,
recorded on 1.151.0 from `test/fixtures/agent-app`; the `cgui-*` ones through that harness -
`cgui-popover-07` with the popups addon, `cgui-f4-06` re-recorded against
1.149.0 through today's report2ui5 harness and its own value help);
`test/appclient.test.mjs` replays them and fails
on any request that differs from the recorded one. Re-record them when the
protocol moves (the fixture's `note` says against which release). Values the
browser computes are filled only where the browser's own rule is known and
ported - a selection dialog's pick, the row-valued event parameters, read
with UI5's JSONModel path semantics (`selectedContexts[0]/sPath` is `null`
there, so it is `null` here) - and refused naming `args[i]` everywhere else;
docs/agent-snapshot.md "Row event parameters" is the list.

**Windowed tables are gone - do not bring them back.** abap2UI5 removed
`z2ui5_if_client~window_bind_tab( )` after 1.152.0 (abap2UI5 #3160) and the
protocol dropped the chapter (revision 0.11), so the client lost what it
had for them from 1.149.0 on: `app_act { window }`, the reserved event
`___ZZZ_WIN`, the snapshot's `total` and `window` on a table, the
`@BINDING_CALL` action and the per-table order it kept. What stays is one
rule: a backend of 1.149.0 to 1.152.0 still sends `MODEL.__WINDOW.<path>`,
and that is a model key no control binds - kept as model data, described
nowhere, never sent back, and such a table is the rows the response
carried. `test/fixtures/agent/cgui-f4-06.json` is the recorded proof (its
value help was bound with `window_bind_tab( )` on 1.149.0; the fixture is
as recorded, and `test/snapshot.test.mjs` / `test/appclient.test.mjs`
assert the key is ignored). A `BINDING_CALL` sort or filter is a note in
`unsupported` again, like every frontend-only wire. A table behind a data
reference is still the model node `/<attr>/*`, and its delta goes on that
node (`{ ATTR: { "*": { __delta } } }`, `buildDelta` as `core/Lib.js`
`buildDeltaFromPaths` since abap2UI5 #3026).

### The screen in the chat — `lib/mcp-app.mjs`, `lib/adaptive-card.mjs`

The snapshot is the agent's view; two optional surfaces show the same screen
to the USER, and both send what the user does back as `app_act` calls - never
as protocol requests of their own. That is the rule to keep: **a chat surface
is not a second protocol client.** It builds an `app_act` from the snapshot
on screen and lets the client's validation decide, so nothing the snapshot
does not allow can be fired and the agent's session sees every act (an agent
act with the session it last saw is refused naming the current one).

- **MCP Apps** (SEP-1865, `io.modelcontextprotocol/ui`, stable spec
  2026-01-26 in modelcontextprotocol/ext-apps - the source of every key used
  here, not a blog): the three app tools carry `_meta.ui.resourceUri =
  ui://abap2ui5/app-screen` (and the deprecated flat `ui/resourceUri` the
  spec's SDK still writes) when the client's `initialize` advertised the
  extension with `text/html;profile=mcp-app` - the spec's "servers SHOULD
  check client capabilities" - or under `A2UI5_MCP_UI=on`; added in the
  `tools/list` handler (`toolsWithUi`), the TOOLS array stays the one source.
  The resource is in `RESOURCES` (a `ui://` URI, the one entry that is not a
  document and reads no checkout) and carries `_meta.ui` on the listing and
  the read. The page is `lib/mcp-app-view.mjs` inlined verbatim into one HTML
  document (`appScreenHtml`): **no external URL, no network API, no eval, no
  import** - the spec's default CSP when a resource declares no `csp`
  (`connect-src 'none'`, scripts and styles inline only) runs it, and
  `test/mcp-app.test.mjs` fails on anything that would need more (and on
  `</script` or `<!--` in the module, which would break the inline script).
  Why not the UI5 Web Components frontend (abap2UI5-addons/embed-webcomponent):
  it is a protocol client with its own draft (it would bypass app_act), and
  its build is 106 files / 14.7 MB loaded through dynamic chunk imports,
  which an inline document under that CSP cannot load. The pure half of the
  page (`buildActCall`, `editsFromForm`, `renderScreen`, `createBridge`) is
  tested in Node - every recorded fixture act is rebuilt by `buildActCall`
  and must send the recorded request - and the real page runs once in
  headless Chromium under the default CSP with a host page speaking the
  bridge (skipped without a Chromium).
- **Adaptive Cards**: `format: "adaptive-card"` (or `A2UI5_MCP_APP_FORMAT`)
  appends the card as an embedded resource
  (`application/vnd.microsoft.card.adaptive`) after the unchanged snapshot;
  off by default. Rendered by abap2UI5/protocol's renderer from
  `client.screen(session)` (an additive, read-only method of the client);
  `appCard` adds `session` and a row action's `row` to each Action.Submit,
  `cardSubmitToAct` maps a submitted payload to ONE `app_act`
  (docs/agent-snapshot.md has the table). `test/adaptive-card.test.mjs`
  validates every fixture screen's card against the 1.5 subset and replays
  the fixtures with their acts submitted through the card. A card that
  cannot be rendered costs the card, never the act.

### The system mode — `lib/system.mjs`, `lib/system-tools.mjs`, `lib/system-write.mjs`

**`A2UI5_MCP_SYSTEM_URL` turns the server into something else**: the app
tools against a REAL SAP system, for the MCP clients that are not the VS Code
extension (Claude Desktop above all - the extension's system server is
offered to the clients of its own window only, by design: its URL carries a
token that acts with the stored credentials). With the variable set,
`tools/list` answers `SYSTEM_TOOLS` instead of `TOOLS`, `prompts/list` is
empty (both prompts orchestrate the sandbox loop), a sandbox tool name is
refused naming the mode, and every call goes to `handleSystem` in
`server.mjs` - no hydrate, no checkout, no backend. The resources stay (the
MCP Apps screen among them, which works unchanged: it only builds `app_act`
calls). A user who wants both registers the server twice; the two never
share a tool name inside one server.

- **The same client, a different transport.** `createSystemClient` is
  `createAppClient` with the options docs/agent-snapshot.md "Embedding the
  client" names - `transport` (one request to the endpoint, through
  `createSystemHttp`), `location` (the system's launch URL plus
  `app_start`), `backendHint` (`system_status`) - exactly how the extension
  embeds its vendored copy. The CSRF handshake and the `sap-contextid` stay
  the client's; the transport must not do them again. The endpoint is the
  launch URL without the class (`systemEndpoint`, the extension's
  `agentEndpoint`: `{class}` in the path, or credentials in the URL, are
  refused).
- **The logon** is Basic authentication on every request plus a cookie jar
  (`cookieJar`: a CSRF token layer binds its token to the session cookie).
  `A2UI5_MCP_SYSTEM_PASSWORD_CMD` keeps the password out of the client's
  config file: a shell command, run once and kept in memory, never shown -
  neither its output nor the command itself is in any answer or error
  (`describeConfig`).
- **The breaker - do not weaken it.** SAP locks a user after a few failed
  logons and an agent retries, so a `401` trips `createSystemHttp`: every
  later request with the same password is refused by `ready()` without
  being sent, until the server restarts or the password command answers a
  different one. The handlers call `sys.ready()` before the client, so the
  refusal reads as itself rather than as "the backend did not answer". The
  `401`'s body is replaced by a sentence (the system's logon page is HTML
  noise) - the client shows it as `HTTP 401: ...`.
- **`system_status` wants the start page, not any 200.** An ICF node
  with a form logon answers Basic credentials it does not take with its
  HTML logon page - a 200 - and that read as "accepted the logon".
  `checkSystem` now requires the component the framework's shell declares
  (`data-name="z2ui5"`, or the bootstrap's `"z2ui5": "./"` resource root -
  `z2ui5_cl_ui5_http_handler=>_http_get`, `isStartPage`); the endpoint's
  path alone is no marker, a logon page's form action carries it.
- **A misconfiguration starts the server.** `systemConfig` collects
  `problems` instead of throwing, and every tool answers with them: in a
  desktop client the tool answer is the only place a user sees anything.
- **node http(s), not fetch**: one system's self-signed certificate is
  accepted per request, never by a global switch; `NODE_EXTRA_CA_CERTS` is
  the better answer and needs no code. Network failures become sentences
  (`networkProblem`). No HTTP proxy.
- **The certificate pin - do not weaken it.** `A2UI5_MCP_SYSTEM_CERT_SHA256`
  connects without CA verification and compares the peer's
  `fingerprint256` with the pin on `secureConnect` BEFORE the request is
  ended (`whenPinned` in `nodeRequest`, the VS Code extension's
  `whenTrusted`): a `ClientRequest` writes nothing - the Basic header
  included - until `end( )`, so a mismatch destroys the request with
  nothing sent (`CERT_PIN_MISMATCH`). Per request, so a kept-alive socket is
  checked again. Strict: with a pin, a CA-verified certificate that is not
  the pinned one is refused too. The blanket `A2UI5_MCP_SYSTEM_INSECURE_TLS`
  stays for the read-only mode: `writeConfig` makes it a problem of every
  write tool, together with plain `http:` off the loopback (`plainHttp`,
  also a `warnings` entry of `describeConfig`, i.e. of `system_status`).
  `describeTls` is the one sentence for what is active. A pin beside the
  blanket flag, a pin that is no fingerprint, or a pin on an `http:` URL is
  a `problems` entry, never ignored.
- **The password command** runs as a process-group leader on POSIX
  (`detached`), is tracked for the shutdown (`adoptChild`) and its whole
  tree is killed on the timeout (`killChildTree`, `lib/spawn.mjs`) - the
  shell alone left the lookup it started running.
- `test/system.test.mjs` covers the pure halves against injected requests
  and runs the real server over stdio against `test/helpers/fake-system.mjs`
  - Basic logon, a session cookie, a CSRF token layer, the ADT search, and a
  recorded sample session replayed (the start request's location checked
  against the fake system's own URL): one sandbox registration's worth of
  confidence without a system. The breaker test asserts that exactly ONE
  request reached the system.

#### The write half — `lib/system-write.mjs` (experimental, opt-in)

**This half has only been tested against the fake system, not a real one.**
`test/helpers/fake-system.mjs` answers the ADT endpoints from the same
request shapes the client was written from, so the tests prove the sequence,
the refusals and the unlock - and nothing about what a real ADT answers. Keep
that sentence in the tool descriptions, the README, SECURITY.md and here
until somebody has run it on a system; `test/tool-surface.test.mjs` fails
when the README or this file loses it.

With `A2UI5_MCP_SYSTEM_WRITE=1` beside the system URL, `tools/list` answers
`SYSTEM_WRITE_TOOLS` after `SYSTEM_TOOLS` (`lib/system-tools.mjs`):
`system_write_class` (create-or-update a global class from `.clas.abap`,
optional `.clas.testclasses.abap`, the description from `.clas.xml`: lock,
write what differs, unlock - the class stays inactive), `system_activate`
(the activation messages with abapGit file, line and column) and
`system_unit_tests` (ABAP Unit through ADT). Without the variable they are
not listed, and `handleSystem` refuses a call by name before anything runs.

- **The same logon, a conversation of its own.** Every request goes through
  `sys.send` (`createSystemHttp`): Basic authentication, the per-request TLS
  rule, the breaker, `networkProblem`. What an ADT conversation adds
  (`adtSession`) is a cookie jar of its OWN, passed as `send`'s `jar` option
  - a stateful ADT session's cookies must not ride on the app tools'
  roundtrips - the CSRF token (fetched by the first GET, `x-csrf-token:
  fetch`), and `X-sap-adt-sessiontype`: stateless for the reads, the create
  and the activation, stateful from the lock to the unlock.
- **Where the request shapes come from.** Metadata, source read, LOCK,
  test-include create, source PUT, UNLOCK, session drop and activation are
  the VS Code extension's Push and Activate (`src/adtwrite.ts`,
  `src/adtmessages.ts`), which checked each against the open-source client
  abap-adt-api - read, never run against a system there either. Class
  CREATION (`POST /sap/bc/adt/oo/classes`) and the ABAP Unit run
  (`POST /sap/bc/adt/abapunit/testruns`) are not in the extension; they are
  written from memory of the same library and are the first two things to
  verify on a system. The module header lists every endpoint.
- **The safety rules - do not weaken one.** (1) The opt-in. (2) The name
  gate `writableClassName`: a customer name only, `Z2UI5_*` and SAP names
  refused BEFORE the allow pattern is looked at, so
  `A2UI5_MCP_SYSTEM_WRITE_ALLOW` narrows and never widens; a pattern that
  is no regular expression is a problem every write tool answers with, never
  a fall back to the default. Every write tool passes the gate. (3) `package`
  is required, `transport` is required off `$TMP`, and neither is ever
  chosen: a class the lock reports in another request is refused naming it.
  (4) An existing class whose `adtcore:changedBy` is not the logged-on user
  - or is absent - is refused without `overwrite: true`; one in another
  package is refused always. (5) The unlock is in a `finally` and sent with
  a signal of its own (`cancellable: false`), so a client's cancel, a
  refused write or a thrown request still releases the lock; an unconfirmed
  unlock is said (`lockNotReleased`). (6) The answer states what was
  created, written and left unchanged, also on a refusal or a failure after
  a part was written. A refusal or a failed step is an `isError` result
  that still carries that JSON.
- **Not built, on purpose:** the local includes (`locals_def`,
  `locals_imp`), objects other than classes, changing an existing class's
  description or package, deleting, and anything that picks or creates a
  transport request. abapGit stays the way to bring a repository onto a
  system.
- `test/system-write.test.mjs` runs the pure halves on literals, the
  sequence against injected requests (a write that throws, a cancel
  mid-write, an unconfirmed unlock) and the real server over stdio against
  the fake's ADT endpoints: the happy path, a syntax error on activation, a
  refused name, the missing opt-in, a lock held by someone else, the unlock
  after a failed write, the overwrite and transport rules, and the breaker.

### Vendored code — `lib/vendor/`, `scripts/vendor-adaptive-cards.mjs`

`lib/vendor/adaptive-cards/{render,mapping,submit}.mjs`, `common/{view,request}.mjs`
and `profiles/portable-v1.json` are COPIES of abap2UI5/protocol
`renderers/adaptive-cards/`, `renderers/common/` (the halves the protocol's
renderers share) and the portable profile the view half reads, at the commit
`lib/vendor/adaptive-cards/source.json` records, with the sha256 of each.
Rules: never edit a copy - change it upstream and re-vendor (`node
scripts/vendor-adaptive-cards.mjs /path/to/protocol --ref <commit>`); the only
transformation is that relative paths point at the vendored folder and the
renderer's imports of the protocol repository's copies of OUR agent modules
point back at `lib/` (a copy of a copy would be a second version of
`viewxml`/`snapshot` in one process); a path to anything else upstream fails
the vendoring (extend `MODULES` / `DATA`). `test/vendor.test.mjs`
fails offline on a hash mismatch, a missing header, an unrecorded file or an
import into the protocol tree, and - with a protocol checkout that has the
commit (`PROTOCOL_HOME` or `../protocol`) - when the copies differ from what
the script makes of it (`--check` is the same from the command line). This is
the mirror image of how the VS Code extension and the protocol repository
vendor `lib/{viewxml,snapshot,appclient}.mjs` from here: a change to those
three modules is re-vendored there, and a bump of the renderer here goes
through this repository's tests. The vendored files are under the ASCII gate
too, and they ship (`lib/` is in the package).

### Recorded flows — `lib/flow.mjs`, `flow_record`, `flow_run`, the `abap2ui5-flow` bin

A flow is a walk through an app kept as a file (`*.flow.json`,
`flowVersion` 1): the start (`app`, `params`, `values`) and steps as
`app_act` takes them, each with the `expect`ed ESSENCE of the screen after it
(`essence`: title, layer, field values by model path, the enabled events,
per table `rowCount` and `rows` - left out when the snapshot truncated
them - messages as type and text, texts). Chosen over a generated ABAP test
class because the snapshot is what the agent verified, and a screen test in
ABAP needs a client double (`z2ui5_cl_ui5_test` is deprecated, its successor
is an addon). The comparison (`compareEssence`) asserts only what the file
holds: a recorded fact gone or different fails, something new does not -
except messages and table rows, compared whole (an extra error or row is a
behaviour). Noise, in three layers: ids, the session and the order of
actions are no part of the essence and rows are a canonically sorted
multiset; a step's `row` is recorded as `rowIs` (the row's content) and
found again by content; `recordFlow` runs the steps three times
(`gapMs` apart) and `stableEssence` drops what any run did not repeat -
answered as `notAsserted`; the rest goes into `ignore` (essence paths, a
prefix covers its children). `runFlow` stops a flow at a step whose act
fails and goes on past a step whose screen differs. Where flows are found:
`flowsDirOf` - the first `flows` folder at or above the class file or the
folder, not past a `.git`. `verify_app` (only with `file`: it has no path
otherwise) and `verify_project` replay the flows of their apps as the stage
`flows` between unit and boot (`flowStage` in `server.mjs`). The bin
(`scripts/ci-flow.mjs`) is deploy_folder + build_backend + startBackend +
the same `runFlow`; unlike `abap2ui5-unit` it deploys into the shared sandbox
- a backend serving a build of its own is plumbing the unit runner did not
need, and on a CI runner the sandbox is fresh anyway.

### The UI5 release, accessibility and test data — `lib/ui5-release.mjs`, `lib/a11y.mjs`, `lib/test-data.mjs`

Three checks of the running app that the linter cannot make.

**`run_app { ui5 }`** (lib/ui5-release.mjs). The backend's page loads UI5
unversioned from the CDN (the framework's default bootstrap,
`sdk.openui5.org/resources/sap-ui-cachebuster/sap-ui-core.js`), so a run is
always on the newest release while the linter judges names against 1.71.
`ui5RouteHandler({ release })` points every such request at
`sdk.openui5.org/<release>/resources/...` (the cachebuster prefix dropped)
and skips the local @openui5 packages, which are another release. The CDN
serves only the newest patches of a minor - 1.71.0 answers 404, 1.71.82 is
there - so `"oldest"` is read from its `versionoverview.json` (`patches`)
once per process. `"both"` is two runs and two pictures. What it cannot
show: SAPUI5 (sap.ushell, sap.suite are not on that CDN), a system's patch
level and theme. Say so in any report built on it.

**The fatal overlay.** The frontend catches what breaks an app - a view UI5
cannot parse, a module it does not have, a failed first roundtrip - and
shows its own dialog (core/ErrorView.js, class `z2ui5ErrorDialog`), with UI5
up and controls rendered: the boot check alone (`waitForBoot`, more than
three controls) counted that as booted, and run_app answered `ok: true` on
a picture of the error. `openApp` looks for the overlay after the boot
settled (`FATAL_PROBE`) and reports its text as an error; `ui5LoadReport`
also makes a UI5 module answered 404 an error that names it. Both kept
apart from `booted`, which still says whether UI5 came up.

**`a11y`** (lib/a11y.mjs). On the control tree (Element registry), not the
DOM: an abap2UI5 developer writes controls and properties, and a DOM rule
engine on UI5 reports UI5's internals. Measured on one page before choosing:
axe-core 4.10 reported the app-styled contrast and four `region` findings
(UI5's page structure), and missed the unlabelled Input (UI5 wires the
placeholder as its accessible name) and the icon-only Button (the icon's
name). The probe reports: no referencing Label (`LabelEnablement`) and no
ariaLabelledBy on an input-like control outside a table row; an icon-only
Button without tooltip; contrast below WCAG AA only where the app set a
custom style class (the theme's count is reported as a number); Tab reach of
the operated controls outside list rows. It runs after the screenshot (the
Tab walk moves the focus) and is skipped when the fatal overlay is open.

**`test_data`** (lib/test-data.mjs). The browser playground reads a table's
rows from `<table>.tabu.json` beside its `.tabl.xml`, or from `../data/<table>.tabu.json` (a JSON array of rows
keyed by field name, MANDT filled by the runtime); this server uses the same
file everywhere. `test_data` writes it from the TABL and DTEL XML, into the
`data` folder beside the project folder (a file in the package folder would go
to a system with the next abapGit pull - an agent asked before writing one there);
`folderObjects` takes it as a file of the TABL object and deploy_folder
writes it into the sandbox as `<table>.tabl.rows.json`, which the
transpiler's `input_filter` does not match and the sandbox digest does; the
build turns it into INSERTs against the columns of the CREATE TABLE
(`seedStatements`) and runs them after the tables are created - in
apps/init.mjs, in boot.mjs of a full build, and in `seed.mjs`, which
build_static's bundle calls after the output's own initializeABAP. The
client comes from `sy-mandt` at boot. The fingerprint went to `v2` with
this: an older build of the same sandbox has no rows.

### The pull-request preview — `lib/pr-preview.mjs`, `scripts/pr-preview.mjs`, `.github/workflows/pr-preview-*.yml`

Two reusable workflows an app repository calls (README, "A preview in
every pull request"). The SPLIT is the security design and the reason for
every other choice: `pr-preview-build.yml` runs the pull request's code (its
classes deployed, transpiled and booted) and therefore runs on
`pull_request` - read-only token, no secrets, a fork's pull request too -
with `persist-credentials: false`; it uploads `manifest.json` and the PNGs.
`pr-preview-comment.yml` runs on `workflow_run`, holds `contents: write` and
`pull-requests: write`, and never checks out or runs the pull request: the
artifact is data, `checkManifest` takes it field by field (class names,
40-hex commits, `file` without `..`, the playground link by pattern, each
picture a PNG of at most `MAX_PNG_BYTES` read without following a symbolic
link) and `comment` passes on only what it checked. The pull request number
of the manifest is believed only when the API's head of that pull request
is the `workflow_run.head_sha`. Pictures are pushed under the run id to a
branch (`abap2ui5-previews`) and shown by `github.com/<repo>/raw/...` URLs;
one comment per pull request, found by `MARKER` and the bot's login,
updated. Playground links carry source: `linkPolicy` leaves them out on a
private repository unless `links: always`, and a comment over
`COMMENT_MAX` drops them. `shoot` empties the dev sandbox before each side
(base, then head) so an object only the base has is not built into the
head - hence `--wipe-sandbox` or `CI=true`. Not yet run on GitHub: the
whole of it ran locally (two sides of the flight demo, the comment); the
image URLs on a private repository and `workflow_run` wiring are the
untested parts.

### The CI runner — `scripts/ci-unit.mjs`, `action.yml`, the `abap2ui5-unit` bin

The same code as the tools, for a repository's CI and for a terminal: the
framework at the release the PROJECT pins (the `branch` of the abap2UI5
dependency in its `abaplint.jsonc` — the framework its lint already assumes;
`--framework` or, on the npm backend, `A2UI5_MCP_RUNTIME_VERSION` override
it), **on the npm backend by default**: `@abap2ui5/node-runtime` at that
release, installed once into the workspace without `@abaplint/cli` (the
runner does not lint); every class AND interface under the paths
(`collectObjects`) deployed with all of its files as the repository carries
them - source, XML, test include, local-class includes (`writeObjects`,
under the sandbox's name gate). NOT through `deploy_app`'s gate: that one
asks for `z2ui5_if_app`, which refused every helper class - its tests never
ran and the run still exited 0 - and it never deployed an interface or a
locals include. The tool for that is `deploy_folder` (`folderObjects` and
`deployFolder` in `lib/deploy.mjs`): the same file names, collected without
following symbolic links and at most `FOLDER_MAX_OBJECTS`, every name through
`classNameOf` and the own-object gate BEFORE the first write (all or nothing),
each target inside the sandbox and written with O_NOFOLLOW; a redeployed
object loses the files the folder no longer has; the lint is deploy_app's,
its findings filtered to the deployed objects (`objectsMatcher`). On the npm backend into a sandbox and a build of the run's
OWN (`<workspace>/unit-*`, `runtime/<v>/apps-unit-*`: `buildNpm` with an
`appsName`, which records no `current.json`; `runUnitTests({ appsDir })`),
removed afterwards - an MCP session's sandbox on the same machine used to
be built with the project (its unfinished app failed `npm run test:unit`)
and lost every class the run had tested. ONE build after the deploy
(open-abap-core at the release's commit, the classes transpiled against the
package - the framework never); `runUnitTests({ classNames })` over the
classes that carry tests (all, or the `--class` ones; the generated runner
is filtered to the SET — `filteredRunner`); a markdown summary, also into
`GITHUB_STEP_SUMMARY`. Exit 1 on a failing test, 2 on a build or transpile
failure or an object that could not be deployed (a namespaced name) - never
0 with a class left untested. Which backend is `chooseBackend` (pure, pinned in
`test/sandbox.test.mjs`): a checkout somebody NAMED (`--home`, `A2UI5_HOME`,
a sibling) is used as before, with the incremental build; the clone this
script makes in the workspace only with `--backend clone`
(`A2UI5_MCP_BACKEND=clone`) - a CI cache or a developer's machine that still
carries one from 0.2.0 must not fall back to the slow path by accident. The
clone path is also what a pin gets by itself when the registry has no
package for it (anything before 1.145.0) and what a `--framework` that is a
branch gets, both said in the log.

It imports NONE of this package's dependencies (no playwright, no MCP SDK on
this path), which is what lets `action.yml` - a composite GitHub Action at
the repository root (`abap2UI5/mcp-server@v1`, a floating tag the release
workflow's `move-major-tag` job moves to each release of its major; `@v0`
stays at 0.3.0, the last 0.x) - run it without an
`npm ci`. The action caches `~/.abap2ui5-mcp` per backend and pin (weekly
for an unpinned project, so a new release is picked up) and deliberately
without restore-keys: a restored cache of another pin carries that
release's install into the new key and grows with every bump, while
everything in the workspace heals itself (an install checks its versions,
open-abap-core is stored by commit, the run's own sandbox and build are
removed after it).
Measured against app-template's starter app (three tests), one machine:

|  | clone path (0.2.0) | npm package |
| --- | --- | --- |
| cold (empty workspace, empty npm cache) | 26.9 s + 3.2 s `npm ci` of this package | 16.3 s, no `npm ci` |
| warm (cached workspace) | 23.2 s - the whole framework transpiled twice | 8.2 s |
| workspace | 231 MB | 67 MB |

`package.json` ships the script as a bin of its own, so `npx -p
@abap2ui5/mcp-server abap2ui5-unit src` is the local form. **The bins are a
contract too**: `mcp-server` (the package's unscoped name — what `npx --yes
@abap2ui5/mcp-server` runs; without it npx cannot pick between the others
and refuses), `abap2ui5-mcp` (the explicit form, `npx -p
@abap2ui5/mcp-server abap2ui5-mcp`, which every version answers),
`abap2ui5-unit`, `abap2ui5-flow` (the recorded flows, below) and
`abap2ui5-preview` (the pull-request preview, below). `test/unit.test.mjs` pins the first, and
`scripts/pack-smoke.mjs` — a release workflow step — runs all three through
npx against the packed tarball. app-template's `check.yml` runs the action and its
`npm run test:unit` the bin — that job and that script are consumers of this
contract: the action's inputs (`paths`, `framework`, `backend`,
`node-version`), the bin's name, its options and its exit codes.
`test/sandbox.test.mjs` pins the pure half (the pin reader, the class
collector, the argument parser, the backend choice, the summary,
`filteredRunner`).

The browser tools wait on the backend, not on the clock: `trackRequests`
counts the backend requests of the page in flight, `quietAfter` (the one
wait helper, with an injectable clock for its test in
`test/interact.test.mjs`) ends a wait once they are all answered and none
went out for 250 ms - the tail after the boot and after an action script
takes at least 250 ms (late render errors surface then) and at most the
600 ms it used to be fixed at; an action's `settle` is the same helper
behind a 100 ms grace for the roundtrip the event starts. A busy backend is
given the ceiling and reported as still busy, never waited on longer.
Nothing waits on the NETWORK: `interact_app` used to ask Playwright for
`networkidle` (no request of any kind for 500 ms, up to 10 s) before that
tail, and a page with a long poll or a slow CDN download spent the whole
10 s there on every call, after its actions had long settled -
`test/interact.test.mjs` fails on a `networkidle` / `waitForLoadState` in
`lib/browser.mjs` (and the runtime modules beside it).

The Chromium `run_app` and `interact_app` boot in (`getBrowser`, one for the
server's life) does not depend on the backend: `stopBackend` - every
`backend stop`, and the `beforeBuild` of a build that really starts - closes
the CONTEXTS open on it (`closeAppContexts`: a page on a backend that is
going away shows a dead app) and keeps the browser, so the next call does
not pay the launch again; `closeBrowser` is the shutdown's alone
(`test/runtime.test.mjs` pins the split on a fake browser).

`interact_app`'s hands are proven without UI5: `test/interact-browser.test.mjs`
serves a static page with a wrapper-plus-inner input, two buttons and a
delayed answer, and drives `performAction` through the four actions in the
headless Chromium `run_app` would use (skipped where there is none) — the
view-prefixed id, the inner input, the Tab commit, the click by text, the
wait for text. What it cannot prove is the UI5 page itself, which needs the
CDN or the corpus' packages; that half is the manual one.
`setup.sh --no-corpus` is the setup for the corpus-free loop.

A missing checkout degrades **per tool** (the server still starts;
`resolve*` returns null and the affected tool returns a uniform, actionable
error — which repo, how to clone it, which env var; the repo-and-hint table is
`lib/siblings.mjs`, wrapped by `missingSibling` in `server.mjs` and thrown
as the read error by `lib/resources.mjs`, so tools and resources degrade
with the same words) — `validate_view`/`screenshot_view` need the linter,
`run_app`/`backend`/`run_unit_tests` need a build - on the npm backend no
checkout at all, and the core repo only when `A2UI5_HOME` names one
(`missingBackend` in `server.mjs`) - `pitfalls`, `app_guide` and
`api_reference` need the core repo (their documents and interface are
maintained beside the framework sources; mirrored when absent), almost
everything else needs samples-controls. The README used to call the linter
"optional" — true for every tool but the two that ARE the fast loop, and
therefore the wrong word; its tool table now carries a **Needs** column naming
the sibling each tool is dead without, and that column must keep saying what
this section says. `test/missing-siblings.test.mjs` pins this contract per
tool by pointing every env var at a nonexistent directory.

**`addons`** (`lib/addons.mjs`, the leaf `lib/addons-catalog.mjs`) answers
"is there an addon for this?" from the catalogue of abap2UI5-addons - the one
question none of the other knowledge tools could answer, so an agent hand-built
the confirm dialog `z2ui5_cl_popup_to_confirm` already is. Three shapes, like
its neighbours: no argument - the catalogue grouped, one line per addon
(`useWhen`, else the tagline; `entryPoints`); `query` - ranked, a match on ANY
term (a question is a sentence, and an AND over its words finds nothing),
weighted by the field it hits and matched by stem; `repo` - one addon in full,
with `install.order` (the framework, then every `dependsOn` after its own,
resolved transitively, a dependency outside the catalogue kept and marked) and
the `npm run add-addon -- <repo>` hint for a project made from app-template.
The three fields written for agents (`useWhen`, `entryPoints`, `dependsOn`) are
OPTIONAL upstream and the tool answers without them; a missing `dependsOn` is
read out of the requirements text and says `dependsOnInferred`. It reads the
RAW files, not the site's published `addons.json` projection: the mirror
fetches committed files of a repository, and a built page is not one. What it
cannot do is make an addon available in the local sandbox - the description
says so, and `migrate_report { deploy: true }` stays the one place that
brings addon classes (the popups) into a build.

`examples` is the ONE exception and deliberately so: it reads three
catalogues, and one of them missing is not a reason to refuse the other two.
It answers from what it can read, names what it could not under
`notSearched`, and only fails when all three are absent — a thinner answer to
"has somebody built this" is worth more than a refusal.

### The compatibility surface — renames upstream break tools here silently

These upstream file names/shapes are load-bearing for mcp-server. When one
changes upstream, this repo must change in the same breath:

- samples, samples-controls, samples-stack: **`catalogue.json`**, the
  machine-readable catalogue all three commit at repo root — the file
  `examples` PREFERS when a checkout has it. The three shapes differ per
  repository and each is load-bearing: samples' `samples[]` (class, file,
  category, learning-path `stage`, keywords as an array, docs as bare URLs),
  samples-controls' `ports[]` (entity, library, upstream sample id,
  verification `status` checked/reviewed/generated/collection, `deviations`,
  keywords as one string), samples-stack's `samples[]` (package, `technology`,
  `needs`, keywords as an array). One adapter per repository
  (`lib/examples.mjs` `catalogueEntries`) folds them into the single entry
  shape the row parser produces; a shape change upstream is a change here. A
  JSON that does not parse falls back to the page below, never to an error.
- samples and samples-controls: **`catalogue-derived.json`** beside it - what
  the linter knows about each class, keyed by `class`; `examples` reads its
  `controls` dictionary and each entry's `controls` indices (the list is
  `ports[]` in samples-controls, `samples[]` in samples - `derivedControls`
  in `lib/examples.mjs`), so a query matches the control types a view
  BUILDS, ranked below every match in the catalogue's own words (which
  keep the order they have without the file), named under `builds` only on
  a hit that needed them and counted under `foundByBuilds`. Optional on both sides: a checkout or mirror without it searches
  as before (`REMOTE_OPTIONAL` in `lib/remote.mjs` - a mirror carries it when
  the repository has it and is never refused for its absence), and a shape
  change is the search without it, not an error.
- the same three repos: the `SAMPLES.md` **row shape** —
  `| **title** — sub<br>summary<br><sub>keywords</sub> | [`CLASS`](path) |`.
  All three generate it identically and one parser reads all three
  (`lib/examples.mjs`), so a change to it in any of them is a change here. The
  parser matches the `<br>` blocks as a GROUP and classifies them afterwards
  rather than expecting a fixed sequence — twice now a new block would
  otherwise have made every row unmatchable, and that failure reads as "there
  are no samples for that" rather than as an error. This parser is NOT
  superseded by catalogue.json: it is the whole answer on a checkout from
  before that file existed (which must keep working untouched — that IS the
  compatibility surface), and on a current `samples` checkout it still
  carries the src/00 experimental/test area, which samples' catalogue.json
  deliberately leaves to the page — `examples` merges those rows in so the
  `area: experimental-or-test` filter keeps answering.
- samples-controls: `CAPABILITIES.md` **table format** (4 columns, status emoji —
  parser + legend in `lib/capabilities.mjs`), `scripts/generation-prompt.txt`,
  `scripts/scope-of.mjs` CLI output, `scripts/e2e-build.mjs`, `abaplint.jsonc`,
  the `src/zz_dev/` package convention.
- samples-controls' SAMPLES.md carries its row header entirely in bold with no
  dash after it (`| **sap.m.Bar**<br>…`), which is the shape the row pattern
  had to learn. 241 of its 430 rows used to carry only the LIBRARY there
  (`| **sap.m**<br>…`) rather than the control — an upstream generator gap,
  fixed in samples-controls' `generate-samples-md` (rows now lead with the
  control entity, `| **sap.ui.table.Table** — Basic<br>…`); the row pattern
  reads both the old and the fixed shape, so pre-fix checkouts keep working.
- abap2UI5 core: `node/srv/express.mjs`, `node/setup/abap_transpile.json`
  (its `libs[].folder` entries are what the incremental transpile checks for
  under the checkout before it clones open-abap-core itself), `node/downport/`,
  `node/output/` (from transpiler 2.14 on a folder per origin - `project/`
  for the framework, `open-abap-core/`, `express-icf-shim/`; `app_list`
  reads the class modules one folder down too, and `downloadPrebuilt`
  refuses an archive whose layout is not the one the checkout's locked
  transpiler writes, which auto answers with the framework's own build),
  `node/output/init.mjs`, **`node/output/index.mjs`** (the transpiler's
  generated unit-test runner — `run_unit_tests` filters it on the one loop
  line `for (const st of getData()) {`, `RUNNER_LOOP` in `lib/unit.mjs`;
  a template change in `@abaplint/transpiler` costs the filter, reported, not
  the run. The runner prints a test's `running` line AFTER the test class's
  class_setup, constructor and setup ran, so a failure there is read off the
  stack - a frame in `<object>.clas.testclasses.mjs` naming the fixture,
  `parseUnitOutput`, with the runner started under `--stack-trace-limit=100`
  so a deep failure keeps that frame - and never pinned on the test printed
  last). The generated runner has no `try`: its first throw ended the run,
  and every test after it went unreported. `keepGoingRunner` wraps its
  method loop, its class loop (both brace-matched from their template
  lines, `METHOD_LOOP` / `RUNNER_LOOP`) and the method call (so teardown
  still runs) in catches that print the failure between `FAILED_MARK` and
  `FAILED_END` and go on; a template it does not recognise runs as
  generated (`keepGoing: false` in the answer), and `test/unit-runner.test.mjs`
  quotes the template so a change upstream fails there. **`tests` keeps the
  old reading for its consumers** (the VS Code extension reads it through
  `abap2ui5-unit --json` from the registry, unpinned): every failing method
  but the first is in `failures` only, so "an entry that is not `failed` and
  not skipped passed" stays true. The ABAP line of a failure is the
  topmost frame of the failing object's test include that the build's
  source map (`write_source_map`, `<module>.map` beside it) places on a
  statement - the transpiler maps a multi-line statement to its LAST line,
  so `statementStart` walks back to the first through `sourcesContent`;
  the runtime's own `EXTRA_CX.INTERNAL_LINE` is where the exception was
  raised (inside `cl_abap_unit_assert`), not where the test asserted. The
  **release asset `backend-<version>.tar.gz`** with
  `backend-manifest.json` at its root (packed by the framework's
  `node/setup/pack-backend.mjs`, attached by `backend-prebuilt.yaml`; the
  name, the three directories and the manifest are the contract
  `downloadPrebuilt` reads — a rename over there is a failed download here,
  reported by URL; the `.sha256` sidecar beside it, sha256sum's format, is
  the part of the contract that is allowed to be missing: a release without
  it unpacks unverified, said in the build log), the two `.claude/skills/*-check/`
  catalogues, and **`docs/agents/building-apps.md`** — the app-building guide
  `app_guide` serves. Its `## ` headings are the chapters that tool slices on;
  a rename of the file is a broken tool here (reported, not silent — the tool
  names the path it looked in). **`src/02/z2ui5_if_client.intf.abap`** is
  load-bearing the same way: `api_reference` parses it live (`lib/api.mjs` —
  methods, `cs_*` constants, types, the ABAP-Doc and inline notes), relying on
  the abaplint-pinned formatting; a move of the file is reported by path, and
  a formatting change upstream is a parser change here.
- abap2UI5 core: **the frontend wire protocol** the app tools speak
  (`lib/appclient.mjs`, `lib/snapshot.mjs`, `lib/viewxml.mjs`) - the request
  and response format documented at the top of `app/webapp/core/Server.js`
  (`{ value: { S_FRONT: { ID, EVENT, T_EVENT_ARG, ORIGIN, PATHNAME, SEARCH,
  TIMER? }, MODEL } }`, `PROTOCOL` 3 - `VIEWS`, `NAV`, `ACTIONS` - and 2 -
  `S_ACTION` - both read), the delta format of `core/Lib.js`
  `buildDeltaFromPaths` (ported as `buildDelta`), the `VIEW_SLOTS`
  display/destroy actions and the per-slot model ownership of
  `core/actions/Slots.js`, the toast/box options of
  `core/actions/ControlCall.js` (`onClose`, `actions`), and the event wire
  grammar `z2ui5_cl_ui5_srv_event` writes into view XML (`.eB(['EVENT',
  flags], args)`, `.eBP($event, cond, [...])`, `.eF(...)`, the quoting rule
  for static arguments; from protocol 3 the flags are an options object
  behind the name, `.eB(['EVENT',{queueLast:true}])`, which the client
  reads past). A protocol bump upstream is a change here and a
  re-recording of `test/fixtures/agent/`.
- **@abap2ui5/node-runtime** (npm; packed by abap2UI5's
  `node/setup/pack-npm.mjs`): the `.` export's `initialize` and `serve` (and
  `createApp`, for the compress path); the OPTIONAL `accelerate` and
  `compress`, feature-detected - a release without them boots and serves as
  before; the **`./output/*` export**, which every rewritten import of a dev
  module goes through (a narrowed exports map is every dev app failing to
  load, reported by the host as a module not found) - from the transpiler
  2.14 release on as `output/<folder>/<file>`; **`setup/own-apps.mjs`** in
  those releases (run as `node <pkg>/setup/own-apps.mjs <staging> <apps>`:
  its arguments, its exit code, and that it leaves the `project/` files
  under their names in `<apps>`); `./package.json` - the
  version, `abap2ui5.transpiler`, `abap2ui5.openAbapCore` (from the release
  after 1.145.0; `KNOWN_OPEN_ABAP_CORE` covers the one before), the express
  peer range; `downport/` (the transpile's library and the lint's
  dependency - a move is a failed build and lint); `output/init.mjs` (the
  install check). And the TRANSPILER's output shape, which the build now
  reads rather than merely runs: the `await import("./x.mjs")` lines at the
  start of a line (`rewriteImports`; a shape it does not know fails the
  build through `strayImports`), from 2.14 on the `project/` folder the
  transpile's input goes into (`outputLayout`, `PROJECT_DIR`), a runner
  `index.mjs` that imports `"./init.mjs"` (without it the build fails - the
  runner would boot nothing) and lists only non-dependency tests (2.14:
  `filename: "./project/<file>"`), `init.mjs`'s import order (the boot
  order; sorted when unreadable), and `RUNNER_LOOP`.
- abap-cloud-gui: **`tools/report2ui5/lib/convert.mjs`** (`convert(source,
  { file, className, textpool })` answering `{ ok, className, programName,
  files, draft, refusals, todos, notes }`), `textpool.mjs`
  (`parseTextpool`) and `report.mjs` (`migrationReport(result, { source,
  texts })`) - imported by `lib/migrate.mjs` from the first of
  `CONVERTER_DIRS` that has all three (`tools/report2ui5/lib`, then
  `tools/report2cloud/lib` of a 1.0.0 checkout), which checks the three
  exports and answers a checkout without them (or without `npm ci`) as a
  setup message. The checkout itself is recognized by
  `src/01/z2ui5_cl_cgui_report.clas.abap` (the probe in
  `lib/repo-dirs.json`), not by the converter's path. The converter turns the
  user interface of a report only and copies its logic: `migrate_report`
  answers no release list of tables and APIs any more. With `deploy: true` also the layout `src/01` and the popup set of
  the addon's `unit.yaml` (`POPUP_FILES`). A renamed export or a moved file
  over there is a broken `migrate_report` here, said by path.
- abap2UI5-addons/abap2ui5-addons.github.io: **`src/data/catalog.ts`** and
  **`src/data/addons/<repo>.json`** - the catalogue `addons` reads.
  catalog.ts is TypeScript read as TEXT (`parseCatalog` in
  `lib/addons-catalog.mjs`): the `groups` array literal, each group from its
  `id: "..."` to the next with `title` and `lead`, each entry a flat
  `{ repo: "...", site?: "...", org?: "..." }` object with string literals.
  Computed entries, a spread or a renamed key over there are groups this
  server does not see - reported ("names no group"), and the mirror then
  refuses to hydrate rather than cache an empty catalogue. Of the facts JSON
  it reads `title`, `tagline`, `summary`, `features`, `requirements`,
  `install.abapgit_url` / `install.notes`, `usage`, `cloud`, `nw702`,
  `status` and the optional `useWhen`, `entryPoints`, `dependsOn`
  (`"<org>/<repo>"`, the framework not named); a facts file that is missing
  or not JSON costs that addon its facts, never the catalogue. The mirror
  lists the facts files off the catalogue (`plan` in `lib/remote.mjs`), the
  way it lists the template's files off template.json. The hint the tool
  gives, `npm run add-addon -- <repo>`, is app-template's script: a rename
  there is a stale sentence here.
- docs: the `docs/` markdown tree (everything but `.vitepress`, `public` and
  `node_modules` is a page) and the **published URL scheme** its
  `scripts/generate-llms.mjs` derives — `https://abap2ui5.github.io/docs/<path>`
  plus `.html` for the rendered page and `.md` for the raw twin published
  beside it. `docs_search` (`lib/docs.mjs`) walks the same tree with the same
  exclusions and hands back that URL pair; a change to either upstream is a
  change here.
- app-template: **`abaplint.jsonc`** — the framework sandbox lints with it
  (`frameworkLintConfig` rewrites `global.files`, `dependencies` and
  `rules.object_naming` and keeps everything else), so a renamed key there is
  a lint that judges by other rules here. And **`template.json`** — the template's own description of what a
  project takes from it (the placeholder class, `files.shared` / `files.named`,
  and the substitutions that make them somebody's). `lib/scaffold.mjs` EXECUTES
  that description and keeps no list of its own; a checkout without the file is
  reported (`scaffold_app` says to pull), never guessed at. The template's
  `node scripts/rename.mjs` and the VS Code extension's "New Project from Template" are
  the other two executors — three programs, one description, so a file added to
  the template reaches all three at once. The **`agentSetup`** key of the same
  file (the subset of `files.shared` an EXISTING project takes, which two files
  are merged and how - `json` over named keys, `lines` - the
  `sourceFolder` edits and `existingVariants`) has two executors: the
  template's `create/agent-setup.mjs` (`npm create abap2ui5-app --
  --agent-setup`) and `lib/agent-setup.mjs` (`add_agent_setup`), which ports
  that file's planner rule for rule; `test/agent-setup.test.mjs` compares the
  two plans byte for byte when the sibling checkout has `create/`. A new merge
  kind there is a refusal here ("cannot do - update it") until it is ported.
- abap2UI5/protocol: **`renderers/adaptive-cards/`** - vendored, not read
  live (above); its `renderCard(state, { messages })`, `walk` and `inputsOf`
  and the card's input-id-is-the-binding-path convention are what
  `lib/adaptive-card.mjs` relies on. A re-vendor that changes them fails
  `test/adaptive-card.test.mjs`.
- modelcontextprotocol/ext-apps: the **MCP Apps spec** (2026-01-26) - the
  `ui://` scheme, `text/html;profile=mcp-app`, `_meta.ui.resourceUri`, the
  extension id in the client capabilities, the `ui/*` postMessage methods
  and the default CSP. The wire protocol is unchanged between the SDK's 1.x
  and 2.x; a new spec version is a change of `lib/mcp-app*.mjs` and its test.
- abap2UI5-linter: the package `exports` map entries `.`, `./findings`,
  `./config` and `./rule-docs` (and the shapes behind them: `checkFiles` and
  `screenshotFiles`, `severityOf` / `severityRank` / `SEVERITIES`,
  `findConfigFrom` / `loadConfig` / `applyConfig`, `RULE_DOCS`) — imported
  **via the exports map** by `importViewCheck` in `lib/repos.mjs`, so internal
  file-layout refactors there are safe, but a removed or renamed export breaks
  a tool here even while the linter's own tests stay green. Two of those are
  read **defensively**, because a linter CHECKOUT is an unpinned sibling and
  can be older than this server: a checkout without `screenshotFiles` gets a
  message saying so, and one without `./rule-docs` costs the agent the
  explanations and nothing else. Neither may cost it the findings. The npm
  side is declared since the release after 0.3.0: `package.json` names `@abap2ui5/linter` as a
  peer dependency at `>=0.8.0 <0.14.0` (npm 7+ installs a non-optional peer
  with the server, so `npx -p @abap2ui5/mcp-server` carries the property
  gate; `test/view-check-install.test.mjs` pins that the hoisted install is
  found) and `@abap2ui5/linter-render` as an OPTIONAL peer in the same range
  (a statement of compatibility, never an install - npm does not install
  optional peers, and the 123 MB of UI5 behind it must stay a choice). The
  range is a contract: when the linter's next minor lands, the exports the
  server imports are checked against it and the range moved, the way the
  linter moves its own range for linter-render (`npm run sync-peer-range`
  there). A range that is not moved is a working linter that `npm install`
  refuses with ERESOLVE beside this server - the same for an optional peer
  that IS installed, so making linter-render optional buys the user the
  choice, not a laxer check. `npm install` here installs the root's own
  regular peer too, so a bare checkout's `node_modules/@abap2ui5/linter`
  resolves after the siblings (CI's unit job runs the lintopts and fix-view
  suites against it); the tarball ships none of it.

## Side effects on sibling repos — expected, not a bug

The server **writes into the sibling checkouts**. When you (or another
agent) find these artifacts in a dirty sibling worktree, mcp-server caused them:

- `<samples-controls>/src/zz_dev/*.clas.abap` + `.clas.xml` (+
  `.clas.testclasses.abap` when `deploy_app` was given `testclasses`) +
  `package.devc.xml` — deployed dev apps (`remove_app` deletes them again).
- `<abap2UI5>/e2e-transpile.json` — temporary incremental-build config
  (deleted on close).
- `<abap2UI5>/node/` — a clone of `open-abap-core` during builds; and, after
  `build_backend` mode `prebuilt`, the unpacked release archive:
  `node/downport`, `node/output`, `node/deps` plus `backend-manifest.json`
  at the checkout root (the framework gitignores all four — its
  `backend-prebuilt.yaml` workflow is what packs them).
- `<abap2UI5>/node/downport/<class>.clas.*` — the incremental build's copies
  of the deployed dev apps, listed in `node/downport/.abap2ui5-mcp-dev-copies.json`
  (`syncDevCopies` in `lib/deploy.mjs`). Only files that manifest lists are
  ever removed — once their sandbox source is gone, by the next incremental
  build or by `remove_app` — because the framework keeps its own sources in
  that directory too.
- `<abap2UI5>/node/output/.abap2ui5-mcp-build.json` — the last incremental
  build's record (its fingerprint and the `init.mjs` it wrote), what the
  next `build_backend` compares against to answer `unchanged`. Deleting it
  costs one transpile.
- `<abap2UI5>/node/zz_dev/*.clas.abap` + `.clas.xml` (+ `.clas.testclasses.abap`)
  — the dev sandbox when there is no corpus checkout (gitignored there;
  `remove_app` deletes them again), and `<abap2UI5>/.abaplint-mcp-dev.jsonc`
  while a lint of it runs (removed in a `finally`, queued like the corpus one).
- `<abap2UI5>/node/output/index-mcp-<class>-<pid>-<n>.mjs` (or
  `index-mcp-selection-<pid>-<n>.mjs` for several classes; on the npm
  backend in `runtime/<version>/apps/`) — the filtered copy of the unit-test
  runner `run_unit_tests` writes, one per run (two runs at once must not
  share one), removed in a `finally`.
- `~/.abap2ui5-mcp/abap2UI5` (`A2UI5_MCP_WORKSPACE`) — the framework clone
  `build_backend` mode `prebuilt` or `transpile` (or `A2UI5_MCP_BACKEND=clone`)
  makes when no checkout is there at all: a real checkout with its npm
  install and its unpacked backend - and from then on the backend in use.
- `~/.abap2ui5-mcp/` (`A2UI5_MCP_WORKSPACE`) — the npm backend, not a
  sibling either but written by nobody else: `runtime/<version>/` (an npm
  project of its own - package.json, package-lock.json, node_modules, the
  install marker - and `apps/`, the transpiled dev apps), `runtime/current.json`
  and `runtime/registry.json`, `open-abap-core/<sha>/`, `sandbox/` (the dev
  apps when no checkout is there; `remove_app` deletes them again) and
  `.abaplint-mcp-dev.jsonc` at its root while a lint of that sandbox runs.
  `runtime/<version>/.staging-*` and `.apps-*` exist only during a build,
  `unit-*` and `runtime/<version>/apps-unit-*` only during an
  `abap2ui5-unit` run (with `--keep`, until deleted), `open-abap-core/.tmp-*`
  only during a fetch - unless the process was killed first (a session
  closed mid-build, a SIGKILL, Ctrl+C): their names carry the pid that made
  them, and the next build removes those whose process is gone
  (`sweepLeftovers`; ten minutes' grace, a day at most whatever the pid).
  Deleting any of it is safe: it is installed, fetched or built again.
- the dev sandbox (any of its three homes) after `migrate_report { deploy:
  true }`: the converted class's files and, beside it, every
  `z2ui5_cl_cgui_*` class, interface, table and data element of
  abap-cloud-gui's `src/01` (the variant and layout stores' `z2ui5_cgui_var`,
  `z2ui5_cgui_lay` and their DTELs) and the popups it
  calls (`z2ui5_cl_popup_context`, `z2ui5_cx_popup_error`, `_get_range`,
  `_to_confirm`, `_to_select`, `_input_val`) with all their files - what the
  class needs to transpile and run; `remove_app` takes the classes out one
  by one (the tables' XML stays until deleted by hand).
- the PROJECT an agent passes to `add_agent_setup` (or the server's working
  directory, when that has a `.git`, `.abapgit.xml` or `package.json`) - not
  a sibling, but the one place outside a sandbox or workspace this server
  writes into, and only when asked: the files template.json's `agentSetup`
  lists, new ones only, plus additions to `package.json` and `.gitignore`.
  Never a file the project has (beyond those two merges), never the source
  folder `.abapgit.xml` names, never through a symbolic link out of the
  project, and never the file system root, the home directory, this
  server's installation, the template checkout, the mirror cache or the
  workspace (`agentTargetProblem`; on Windows compared case-insensitively,
  `pathWithin` - neither the resolved path nor the home directory comes back
  there in one canonical case).
- `<tmp>/abap2ui5-mcp-remote/<repo>/` — the read-only GitHub mirrors (not a
  sibling worktree, but the same question "where did this come from": a
  directory that carries `.abap2ui5-mirror.json` is one, and deleting it is
  always safe). The default base is under the shared temp dir by a fixed
  name, so it is read and written only while it is a real directory of the
  user's own that nobody else can write - created 0700, refused with the
  reason otherwise (`remoteBaseProblem`, `lib/private-dir.mjs`); a base
  `A2UI5_MCP_REMOTE_DIR` names is not checked.

`<samples-controls>/.abaplint-mcp-dev.jsonc` (the patched lint config for
deployed dev apps, gitignored there) used to be on that list and is not any
more: `lintApp` removes it in a `finally`, so it exists only while a lint is
actually running. It keeps that exact file name because that is the name the
corpus gitignores — which is why `lintApp` QUEUES lints rather than giving each
one a suffix of its own: two concurrent lints over the one path meant the first
to finish deleted the config the second was still being linted against.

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
that counts as a pass. **No wall-clock windows in a test**: `node --test`
runs the files in parallel, and "took < 1000 ms" fails on a loaded runner
without a bug. A speed test asks whether the work scales linearly
(`scalesLinearly` / `scalesLinearlyAsync` in `test/helpers/timing.mjs`, n
against 4n, from abap2UI5/linter's `test/timing.mjs`); a test of a cancel,
a stop or a race asserts the order of events (a gate file the fake waits
for, a marker the fake writes), with at most a lower bound, which load
can only lengthen. **`bench/`** is abap2UI5-bench, a separate package (own
`package.json`, not shipped, not in `npm test`) that measures agents with and
without this server; [bench/README.md](bench/README.md) is its contract, and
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

## Maintenance traps (learned, do not repeat)

- The **tool surface has one source: the `TOOLS` array in `lib/tools.mjs`.**
  It used to be duplicated by hand in four places (the `server.mjs` header
  comment, the README table, this file, the test name lists) and each copy
  drifted in its own way — a missing `remove_app` row in the header, counts
  that lagged a tool behind. Now the stdio suites import the derived
  `TOOL_NAMES`, and `test/tool-surface.test.mjs` fails `npm test` when the
  README table or any written-out "N tools" count in the prose stops matching
  the array. Adding a tool therefore means: the array, its `handle` case, a
  README table row — and the gate tells you about every count left behind.
  The server `version` is read from `package.json` at startup and asserted by
  the tests.
- **`server.json` is the MCP Registry listing, and it repeats `package.json`.**
  Its `version`, its npm package's `version` and `identifier`, and its `name`
  (= `package.json`'s `mcpName`, the registry's npm ownership proof) are
  copies, and the registry only notices a drift after npm holds the version
  (`release.yml`'s `mcp-registry` job runs after the publish).
  `scripts/check-server-json.mjs` (`npm run check:server-json`, a CI step,
  a release step, and `test/server-json.test.mjs`) fails on any of them, and
  checks the listed environment variables in BOTH directions against what
  `server.mjs` and `lib/` read (plus `lib/repo-dirs.json`'s overrides): a new
  env var therefore means a `server.json` entry - optional, no `default`,
  since a set variable is authoritative here - or an entry in the script's
  `NOT_LISTED` with the reason. `npm version` syncs the two version fields by
  itself (the `version` script).
- **`smithery.yaml` is GENERATED from `server.json`; `glama.json` is two
  keys.** The Smithery listing repeats every listed environment variable as a
  `configSchema` property (same name, same description) and the README's
  start command; written by hand it would be a fourth copy to drift, so
  `scripts/check-server-json.mjs --sync` renders it and the same gate fails
  when the file on disk is not what `server.json` renders to - edit
  `server.json`, run `--sync`, commit both. `glama.json` carries only the
  schema URL and the maintainers' GitHub user names, which is all Glama's
  documentation describes; the gate refuses any other key, since a field
  the directory does not know is a guess nobody validates. RELEASING.md
  ("Listing a release in the registries") has the one-time steps on each
  site; neither file ships in the tarball (`files`), both are read from the
  repository.
- **The resource surface has the same one source: `lib/resources.mjs`.** The
  `RESOURCES` array (plus `RESOURCE_TEMPLATES` for the per-chapter guide) is
  what `resources/list` serves, and the same gate file checks the README's
  Resources table and every written-out "N resources" count against it. Two
  rules are load-bearing: **listing reads no file** (a client may poll it, and
  a missing sibling must not make the list shrink or fail — which is why the
  guide chapters are a template, not enumerated entries), and **a read
  degrades exactly like a tool call** (the `lib/siblings.mjs` message, thrown,
  reaching the client as the read request's JSON-RPC error —
  `test/missing-siblings.test.mjs` pins both). The resources hand over the
  same documents the tools slice; nothing may be bundled or paraphrased here.
  A third rule since the abap-check catalogue passed 100,000 characters:
  **a read fits the answer budget too** (`fitResourceText`): a document past
  `ANSWER_BUDGET` is cut at a `## ` heading (else `### `, else a line end)
  and ends in a note naming the call that pages the same document from the
  first section left out - the offset counted by that tool's own slicer
  (`sliceGuide`, `sliceCatalogue`), so `test/paging.test.mjs` can check that
  offset k - 1 is the last section shown. A JSON resource is shrunk as JSON;
  the MCP Apps screen is HTML a host renders and is never cut. A new
  document resource names its `rest`.
- **The prompt surface: `lib/prompts.mjs`, two prompts, deliberately no
  more** — `build-an-abap2ui5-app` and `port-a-ui5-sample`, one per job this
  server serves (the same split app_guide vs generation_rules draws). A
  prompt is an ORCHESTRATION script over the existing tools, never a copy of
  what a tool serves — the gate renders both and fails when a prompt names a
  tool the `TOOLS` array does not define, so a tool rename cannot leave a
  stale prompt behind. Prompts read no sibling checkout (the tools they
  point at carry the degradation), which `test/missing-siblings.test.mjs`
  pins by rendering one with every env var pointed at nowhere.
- **The server's `instructions` are read before any tool is chosen** -
  `lib/instructions.mjs`, sent in the initialize result, which clients put
  into the agent's system prompt. Without them an agent with no AGENTS.md of
  its own (the plugin, `claude mcp add`, a project that never started from
  app-template) wrote the app from memory - the API from before 1.143.0 - and
  called no tool. They carry the order of the loop and the renames a model
  gets wrong most, and nothing else: every agent pays for them in every turn.
  `test/instructions.test.mjs` holds every tool they name to the surface.
- **The lint config follows the client's workspace, asked through MCP
  roots** - `lib/roots.mjs`, `lintConfigOf` in `lib/repos.mjs`. Without a
  `project_dir`, validate_view and fix_view judged by the config of the
  directory the server was started in (else the corpus), which a client
  chooses, not the user. Order: `project_dir`, the first `file://` root
  holding an `abap2ui5lint.jsonc` (else the first root, taken at its word
  like `project_dir`), the cwd, the corpus; the answer's `configFrom` says
  which. Asking may never fail a call: no capability, no question; an error
  or a timeout is null and the cwd decides. `test/roots.test.mjs` pins the
  tracker over an in-memory client with and without roots, and the wiring
  over stdio.
- **playground_link** - `lib/playground-link.mjs`. The fragment format is
  abap2UI5/browser-playground's (`src/share/share.mjs` there): `2`, then
  base64url of the raw deflate of `[{ name, source }]`. Its file rules
  (`src/editor/files.mjs`) are MIRRORED here - lower-case abapGit names,
  the first file's class starts, an include needs its class - because a
  fragment the playground cannot read opens its sample instead of failing,
  so the refusal has to happen on this side. If the playground moves to a
  version 3 fragment, `LINK_VERSION` and the test that inflates the
  fragment by hand move with it; version 2 links keep opening there. The
  tool sends nothing: annotated read-only, not open-world.
- **`size` and `save_to` on run_app / interact_app** - `parseSize` and
  `saveShots` in `lib/screenshot.mjs`, `savedTo` in `server.mjs`. The
  viewport is the browser CONTEXT's (`appContextOptions(viewport)`), so a
  boot takes it and a kept session is resized with `setViewportSize`.
  `save_to` writes from the base64 the answer carries anyway - it works
  when the screenshot dir is not usable - under the name the picture has
  there, reduced to plain file-name characters, always `.png`.
- **The snapshot's `parts` bindings** - `partsOf` in `lib/viewxml.mjs`. A
  `parts: [...]` list whose entries are paths parses to a composite of
  those paths with a blank between them (`list: true`, `type` when named);
  a formatter over the list or on a part, or an entry that is no path,
  stays `{ computed }`. `resolve` in `lib/snapshot.mjs` trims such a list
  (a part without a value leaves no blank); TEXT_PROPS drops a part the one
  before it already ends with (number + unit bound to the same currency);
  `mainProp` asks TEXT_PROPS first, so an ObjectIdentifier cell is its
  title. `lib/viewxml.mjs` and `lib/snapshot.mjs` are vendored by the VS
  Code extension: the change reaches it with its next re-vendoring.
- **setup_status and the working directory** - `checkoutAt` in
  `lib/repos.mjs`, `workingDirectoryNote` in `lib/setup-status.mjs`. A note,
  not a resolver: the working directory is NOT added to the candidates,
  because a framework checkout as the backend needs `npm ci` there and
  changes what every app tool runs - the user sets the env var to choose
  that, the status only says so.
- **`file` instead of `abap_source`** - `lib/source-file.mjs`. The
  tools that judge one class (`FILE_TOOLS`) took its whole source as an argument, which an
  agent that had just written the file typed again on every call.
  `dispatchToolCall` reads `file` ONCE, before the handler (`sourceFromFile`:
  `abap_source` or `xml` filled, `file` replaced by the resolved path,
  `testclasses` from the include beside a class file), so the handlers and
  the stages verify_app composes are unchanged; `ctx.sourceFile` carries the
  path for `readFrom` in the answers and for fix_view's `write`. What a path
  may name is narrow because a model chooses it: a regular file whose name -
  the link's AND its target's - ends in `.abap` (`.xml` for the view tools),
  at most `FILE_MAX` bytes. A relative path is looked for under the working
  directory, then the workspace root (asked only then). The config above the
  file judges it (`configFrom: file`, after `project_dir`); a file with no
  config above it decides nothing and the old order goes on. A tool that
  takes `abap_source` and no `file` fails `test/source-file.test.mjs`.
- **report_issue drafts, it never posts** - `lib/report-issue.mjs`. The
  link opens the repository's issue form with the fields filled in by their
  ids (description, reproduction, version, environment, context - the ids of
  abap2UI5's bug_report.yml, and of the forms of this repository, docs and
  app-template made to match); renaming a field id in any of those forms
  breaks the prefill silently. The search is GitHub's public one,
  unauthenticated; offline it is skipped and said. No token, no posting:
  the user files it.
- **A "not found" on removed API names the replacement** -
  `lib/removed-api.mjs`. deploy_app and deploy_folder hand their abaplint
  findings through `explainRemoved`: a `Method "x" not found` / `Class x not
  found` whose name is in the docs' `docs/public/api/deprecations.json`
  (the docs checkout, else the mirror; the file the linter vendors too)
  carries `removed: { status, replacement, since, note }`, and the hint says
  so. An app written from memory used to get `Method "_bind_edit" not found`
  and nothing else - a typo and an API that left the framework looked the
  same. Nothing answers, nothing is added: never a guess.
- **The annotations decide what a client runs unasked** -
  `lib/annotations.mjs` (`readOnlyHint`, `destructiveHint`, `idempotentHint`,
  `openWorldHint`), one map per surface because `app_act` on a real system can
  post data and in the sandbox cannot. A new tool needs its entry there:
  `test/tool-surface.test.mjs` fails otherwise.
- **A tool description is the only documentation the agent reads.** It never
  sees this file, the README or a comment — it picks a tool from the sentence
  in `TOOLS`. So two tools that answer neighbouring questions have to say
  which is which IN those sentences: `app_guide` (building an app) against
  `generation_rules` (porting a demo-kit sample), and `screenshot_view`
  (seconds, the view alone) against `run_app` (a build, the running app).
  Both pairs were mis-served exactly this way — `generation_rules` described
  itself as "the canonical rulebook for writing an abap2UI5 app" while
  serving a document that opens "You are porting one official UI5 demo kit
  sample". The same holds for `scaffold_app` (a NEW project, handed back, nothing
  written) against `add_agent_setup` (an EXISTING project, written into):
  that is also why the agent setup is a tool of its own rather than an option
  of `scaffold_app` - different input (a directory, where `class`, `package`
  and `repo` mean nothing, as the create package refuses them beside
  `--agent-setup`), a different side effect, and a result shape of its own
  (`written` / `merged` / `skipped` / `warnings` / `next`) that would
  otherwise have made one tool's answer two contracts under the 1.0 promise.
- **Short in `tools/list`, whole in `tool_help`.** Every client sends the
  tool list with every turn: on 1.5.0 it was about 72,000 characters of JSON
  (some 18,000 tokens) in every request of every session, most of it edge
  cases an agent needs once. The descriptions in `lib/tools.mjs` now carry
  what picks the tool and calls it (the which-is-which sentences above stay
  there); the long text - defaults, edge cases, the answer fields and why -
  lives per tool (`details`) and per argument (`arguments`, an array item's
  field as `<arg>[].<field>`) in `lib/tool-help.mjs`, answered by `tool_help`,
  and every failed call ends with a second text item pointing there
  (`withHelpPointer` in `server.mjs`, inside the dispatch so `answerToolCall`
  stays the guard alone). A new detail goes into `lib/tool-help.mjs` first;
  `test/tool-budget.test.mjs` pins the budgets (the whole list, per tool, per
  description, per argument) and that every tool and argument has its long
  text.
- **`lib/repo-dirs.json` is THE rename history of the ecosystem**, and this
  repo owns it because this is the component that resolves the repos root.
  Per repo it carries the directory names a checkout can carry (newest first —
  `linter`, then the pre-rename aliases `abap2UI5-linter` and `ai-view-check`;
  `samples-controls`, then `abap2UI5-api` and `ai-demokit`; and so on), the env
  vars that override the guess, and the probe file that proves a candidate
  really is that checkout — plus, where that file alone cannot tell two repos
  apart, an `identify` check on a JSON key (`samples` and `samples-stack` both
  commit `SAMPLES.md`; the linter probe was a bare `package.json`, so any Node
  project in a directory named `linter` resolved as the linter and failed later
  and elsewhere). Those checks only ever rule a candidate OUT, and are skipped
  when the file they read is absent, so a checkout from before `catalogue.json`
  keeps resolving. `lib/repos.mjs` reads it — the constants it still
  exports (`VIEW_CHECK_DIRS`, `CORPUS_DIRS`, …) are views on the JSON, not
  literals. **Add a name here and nowhere else.** The VS Code extension used to
  keep a hand-written second copy in `src/repolayout.ts`; it now snapshots this
  file into `src/data/repo-dirs.json` with a weekly drift gate
  (`npm run repo-dirs:check`, `bump-repo-dirs.yml`), so a rename lands in one
  place and propagates. Dropping an alias still un-finds somebody's working
  checkout — do that only deliberately.
- **An answer has a size limit, and it is the client's.** Claude Code refuses
  a tool result over 25,000 tokens and the agent then sees nothing at all.
  `lib/budget.mjs` (`ANSWER_BUDGET`, about 60,000 characters) is what the
  tools that can grow past it page against — `scaffold_app` (`files`),
  `pitfalls`, `app_guide`, `examples`, `capabilities`, `addons` and `api_reference`
  (`offset`, all but `pitfalls` with `limit`; `app_guide` and `pitfalls`
  by chapter / section, never cut) — and each page names the arguments that fetch
  the rest; `read_app` and `read_example` (`from_line`) and `build_log` (`offset`, its `cut`
  names the call) page by line, a log line past `LOG_LINE_SHOWN` shown
  cut, and `build_backend`'s 30-line tail shortens each long line;
  `validate_view` and `fix_view` list the most severe findings that fit
  (`fitFindings`; the counts stay whole, `findingsCut` / `remainingCut`
  say what was left - a validator needs no paging, the agent fixes and
  validates again); `run_unit_tests` counts a long run's tests per object instead;
  `verify_app`, whose stages are those tools' answers, fits them together
  once more (`fitVerifyStages`);
  `docs_search` pages by `offset` (at most 50 pages a call);
  `test/paging.test.mjs` walks the pages to the end over fake checkouts.
  **One vocabulary for it, in every tool** - an agent learns it once:
  `matches` counts every hit and `returned` the page; `offset` (echoed
  when not 0) and `more`, a sentence naming the exact next call, page the
  lists; the line-paged reads name their next `from_line` (`read_app`:
  `lines` + `next`; `read_example`: `page` + `nextPage`, because its
  `lines` and `next` were taken before it paged) and answer a `from_line`
  past the end with `pastEnd`; a list that is cut rather than paged says
  what was left out in a `...Cut` sentence (`findingsCut`, `rulesCut`,
  `remainingCut`, `fixedCut`, `errorsCut`, `screenshotCut`, `failuresCut`
  (`run_unit_tests`), `entryPointsCut`
  (`addons` without arguments), `build_log`'s
  `cut`; the backstop's `__answerGuardCut`). Older names outside it, kept
  because a client reads them: `scaffold_app`'s `remaining`,
  `migrate_report`'s `files_left_out` (its fields are snake_case),
  `run_unit_tests`' `testsPerObject` + `testsNote`, `screenshot_view`'s
  per-view `notAttached`. A new paging field takes one of these names, and
  the tool description says it - `test/tool-surface.test.mjs` fails on a
  `...Cut` field the code answers that this list or the tool's description
  does not name, and on a paging argument a description does not mention. A
  tool whose answer can grow with upstream content pages the same way, never
  by dropping content. **Measure what is sent**: `text()` writes indented
  JSON, so a size is `sizeOf` (with the `depth` an item sits at in the
  answer), never `JSON.stringify(x).length` - the compact size let a
  600-test run through at 68,000 characters.
- **Every answer leaves through ONE place, and that place is guarded.**
  `server.mjs` registers a single tools/call handler, `answerToolCall` =
  `guardAnswer(await dispatchToolCall(...))` (lib/budget.mjs): the system
  mode, the sandbox tools and the error of a throw all pass the backstop,
  which also holds the pictures of one answer to `IMAGE_BUDGET`. Do not
  register a second handler, return from around it, or answer tools through
  the SDK's high-level `registerTool`: `test/answer-guard.test.mjs` reads
  the registration and sweeps every tool name over stdio under a loader hook
  (`test/helpers/guard-probe.mjs`) that marks what guardAnswer returned - an
  unmarked answer fails it.
- **A checkout file is read and written through `lib/contain.mjs`.** A
  checkout is untrusted content, and a repository can ship a symbolic link:
  `insideRoot` / `readInside` refuse a path that resolves outside its
  checkout (a DANGLING link counts as outside - a write through it creates
  its target), `writeNoFollow` / `writeInside` open with `O_NOFOLLOW` so a
  link in the last component fails the write instead of redirecting it.
  A new reader of a checkout document, a new writer into the sandbox or a
  checkout, uses them; `test/security.test.mjs` plants the links.
- **`migrate_report` refuses open-abap's `@KERNEL` escape.** `WRITE
  '@KERNEL <js>'.` writes text on SAP and runs `<js>` once transpiled;
  `transpilerHazards` (lib/migrate.mjs) finds it in the report (comments
  aside) and in the converter's output, before anything is converted or
  written. A dynamic `LOOP ... WHERE (cond)` is converted and flagged
  (`warnings`): @abaplint/runtime eval()s the condition.
- **Never `npx <tool>` inside a checkout.** Under an MCP client stdin is no
  TTY, so npx answers its own install prompt and runs whatever the registry
  holds under that name when the checkout has no local bin — `abap_transpile`
  is an unclaimed npm name, which made the incremental build a
  dependency-confusion hole. `localBin` in `lib/spawn.mjs` resolves a
  checkout's own `node_modules/<pkg>` bin and spawns it with node; a missing
  install is a sentence (`missingBinMessage`), pinned by
  `test/runtime.test.mjs` with an `npx` on PATH that must stay uncalled.
- **Never let a second copy of a framework module into the npm backend's
  runtime.** Transpiled modules register themselves in `abap.Classes` when
  they load, and the framework's CATCH compiles to `e instanceof
  abap.Classes['CX_ROOT']` - a dev module importing its own `cx_root` from a
  full transpiler output replaces the package's class, and every framework
  exception after that is uncatchable. The build keeps only the dev
  objects' files and points every other import at the package's
  `./output/*` (`rewriteImports` for a flat release, the package's own
  `own-apps.mjs` for a folder-layout one); keep it that way when the build
  changes, and keep the failing-build answer to an import shape it does not
  know. `test/npm-integration.test.mjs` pins it end to end: every import of
  `apps/` is checked against the package's files, and the app's unit test
  catches a runtime exception with `CATCH cx_root`; run it on a local build
  of the package with `A2UI5_MCP_TEST_RUNTIME_TGZ=<the .tgz abap2UI5's
  npm run pack:node-runtime writes>` before that package is released.
  The package README's "Your own apps" recipe (`import("./output/...")`
  beside a full output) has exactly this flaw - which is why this server
  does not follow it literally.
- **`KNOWN_OPEN_ABAP_CORE` is for releases that predate
  `abap2ui5.openAbapCore`** - 1.145.0 only. From the release after it the
  package records the commit itself; add an entry here only for a release
  without the field, verified against abap2UI5's `node/setup/fetch-deps.mjs`
  at that release's tag, never from memory.
- **`abap2ui5-unit` must stay dependency-free** - the action runs it without
  an `npm ci` (that is a third of its old cold time). An import of
  `@modelcontextprotocol/sdk`, of `playwright` or of anything under
  `node_modules` on its path breaks every app repository's CI; the lazy
  `import('playwright')` in `lib/browser.mjs` is only reached by `run_app`.
- The README's setup section and the sibling-layout table above must stay in
  sync — the README is the user-facing copy, this file is the contract.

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
