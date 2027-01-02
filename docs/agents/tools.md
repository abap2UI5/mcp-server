# Notes on single tools

> Part of the agent documentation of mcp-server. [AGENTS.md](../../AGENTS.md) is the
> entry and holds the rules that always apply; this page is read when the work
> touches its subject.

What is not obvious from the code of one tool: the composed tools, the static site, the browser tools, the addon BSPs, the flows, the UI5 release, accessibility, test data and the addons catalogue.

## verify_app and verify_project

**`verify_app`** is the loop as ONE call, composed in `lib/handlers-verify.mjs` out of the
single tools' handlers (`handle('validate_view', …)` of `lib/handler-registry.mjs` and so on — one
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

## build_static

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

## interact_app, run_app and the browser

**`interact_app`'s steps beyond click/fill/press/wait** (`lib/interact.mjs`
parses, `performAction` in `lib/browser.mjs` performs): `drag` is the mouse
(down, move in `steps`, up) from a point of an element to another element or
by dx/dy - a canvas or a splitter listens to exactly that; `screenshot` adds a
picture after its step (at most `MAX_STEP_SHOTS`); `read` answers an attribute
or a property, a long value cut at `READ_MAX`; `save` writes what the src/href of
an element points at to `<screenshot dir>/files`: a backend URL fetched inside
the page, a data: URI decoded in the server and a blob: URL taken as a
download - the page's own `connect-src 'self'` refuses a fetch of either. Every download the page offers is written there
too and listed under `files` (`saveDownload`); names are made safe by
`safeFileName`, the newest `FILES_KEPT` are kept. `keep_open` keeps the
context in `sessions` (at most `MAX_SESSIONS`, closed after
`SESSION_IDLE_MS` idle and by `closeAppContexts`, i.e. every backend stop):
the next call passes `browser_session` instead of `class_name`, and its error
log starts empty while the listeners wired at the boot follow it
(`state.errors`). Calls on one session take turns (`takeTurn`; a `close` waits
like any other), the idle clock stands still while one runs, and a cancel of
the running one closes the page and with it the session.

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

**Where a class stands between the sandbox and the build** is asked once, by
`buildStanding` (`lib/backend-process.mjs`), for every tool that starts an app
(`run_app`, `interact_app`, `app_start`, `flow_record`, `flow_run`): not built
and not deployed are refused with the tool to run, before a browser or a
roundtrip; *changed since the build* starts and is said (`staleBuild`; beside
the snapshot in `app_start`, whose JSON is a contract). Absence is decided by
the class's module in the output, never by `app_list`, which misses a class
that inherits `z2ui5_if_app`. Staleness is a comparison of text, not of dates:
every build that ends well leaves the digests of the sandbox files it read
beside the marker (`noteBuilt`, `lib/build.mjs`), and `changedSinceBuild`
compares them with the sandbox - by dates, a class deployed while a build ran
counted as built, and one deployed again with the same text as changed for
good. An output another program built has no such note, and then the dates
decide. An app is also older when a sandbox object it uses changed (a helper
class, an interface, a table). Do not touch `init.mjs` for any of it - the
checkout's build record and the module cache hang on its date.

## The addon BSPs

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

## Recorded flows — `lib/flow.mjs`, `flow_record`, `flow_run`, the `abap2ui5-flow` bin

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
actions are no part of the essence (an id a step was given is written as the
model path or the event name it stood for, plus `actionIs` - label, arguments,
table - where the name alone fires another action), rows are a canonically sorted
multiset; a step's `row` is recorded as `rowIs` (the row's content, without the
cells that differ between the runs; with the index beside it only where that
fits several rows) and found again by content; `recordFlow` runs the steps three times
(`gapMs` apart) and `stableEssence` drops what any run did not repeat -
answered as `notAsserted` (of a message only the text: `{ type }` alone still
asserts that one of that type comes, where leaving it out would assert that
none does); the rest goes into `ignore` (essence paths, a
prefix covers its children). `runFlow` stops a flow at a step whose act
fails and goes on past a step whose screen differs. Where flows are found:
`flowsDirOf` - the first `flows` folder at or above the class file or the
folder, not past a `.git`. `verify_app` (only with `file`: it has no path
otherwise) and `verify_project` replay the flows of their apps as the stage
`flows` between unit and boot (`flowStage` in `lib/handler-helpers.mjs`). The bin
(`scripts/ci-flow.mjs`) is deploy_folder + build_backend + startBackend +
the same `runFlow`; unlike `abap2ui5-unit` it deploys into the shared sandbox
- a backend serving a build of its own is plumbing the unit runner did not
need, and on a CI runner the sandbox is fresh anyway.

## The UI5 release, accessibility and test data — `lib/ui5-release.mjs`, `lib/a11y.mjs`, `lib/test-data.mjs`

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
settled (`noteOverlay`, `FATAL_PROBE`) and reports its text as an error,
and `interactApp` after every action - an event that dumps opens it too;
`ui5LoadReport`
also makes a UI5 module answered 404 an error that names it. Both kept
apart from `booted`, which still says whether UI5 came up.

**A backend that stops answering.** `timeout_ms` covers the page, UI5 and the
app's FIRST roundtrip (`trackRoundtrips`): the frontend's shell meets the boot
check before that one is answered, so an app looping in `main( )` was `ok`
with an empty picture, and a first SELECT of more than 10 s too. Unanswered at
the end it is an error, and `interact_app` performs nothing on such a screen.
`page.evaluate` has no timeout of its own and never returns while a navigation
hangs: every look at the page goes through `look`, which has one.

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
the operated controls outside list rows. Left out, because each was a finding
on a faultless app: a control its parent made for itself (`internal`), a radio
button of a group and a breadcrumb link (arrow keys), the page behind an open
dialog. The Tab walk ends when the focus is back at its first ELEMENT - never
on a repeated control id, a Calendar has several stops - and what a walk cut
at its limit did not reach is `keyboardUnchecked`, not a finding. It runs after the screenshot (the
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

## addons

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
brings addon classes (abap-cloud-gui and ui-toolkit) into a build.
