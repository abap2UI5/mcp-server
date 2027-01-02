# The backends

> Part of the agent documentation of mcp-server. [AGENTS.md](../../AGENTS.md) is the
> entry and holds the rules that always apply; this page is read when the work
> touches its subject.

The expensive half: which backend runs the apps, the npm backend, a framework checkout, and what both share.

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
re-exports everything the modules below export, and `server.mjs`, the tool
handlers (`lib/handlers-*.mjs`), `scripts/ci-unit.mjs` and the tests import it
and nothing else. It was one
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
| `lib/with-parent.mjs` | preloaded into the backend child: it ends when the server does, a SIGKILL of the server included |
| `lib/ui5-routing.mjs` | the benign console rules, UI5 from the local `@openui5` packages, the CDN cache (`ui5RouteHandler`) |
| `lib/bsp.mjs` | the frontend files of addons with controls, served from their abapGit BSP files (`bspRoots`, `bspIndex`, `bspRouteHandler`) |
| `lib/browser.mjs` | Chromium (`resolveChromium`, `getBrowser`), `runApp`, `interactApp`, the screenshots |
| `lib/unit.mjs` | `runUnitTests`: the runner filtered to the classes (and the one `method`) asked for and made to go on after a failure (`keepGoingRunner`), `parseUnitOutput`, the ABAP line of a failure (`abapPosition`) |
| `lib/setup-status.mjs` | `setupStatus`, `scopeOfNote` |
| `lib/spawn.mjs` | the child processes of all of them: timeouts, tree kills, `localBin` (it was the first module out) |

## The npm backend - `lib/npm-backend.mjs`, `lib/npm-host.mjs`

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
  (`<name>.tabl.xml` / `<name>.dtel.xml`, their XML alone) - with the
  domains and table types (`.doma.xml`, `.ttyp.xml`): abapGit leaves the
  type out of a data element that has a domain, and the transpile fails on a
  field without one. They are transpiler input (`transpileConfig`
  input_filter `clas|intf|tabl|dtel|doma|ttyp`),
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
  same way. `lint_abap` never puts its class into the sandbox for a warm lint:
  the files go into a temp directory and the worker reads them in place of the
  class's own (`overlay`), because a build beside it transpiles the sandbox
  folder as it is; only the CLI fallback has them there. Whatever writes the
  sandbox takes a turn in the lint queue (`sandboxTurn`).
  The CLI stays the fallback, and `lintWarm` says why it ran:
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

## With a framework checkout - and what both backends share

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
