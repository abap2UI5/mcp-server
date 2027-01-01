# The compatibility surface

> Part of the agent documentation of mcp-server. [AGENTS.md](../../AGENTS.md) is the
> entry and holds the rules that always apply; this page is read when the work
> touches its subject.

The upstream file names and shapes this server depends on: a rename there breaks a tool here silently.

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
  answers no release list of tables and APIs any more. With `deploy: true` also the layout `src/01`,
  **`scripts/ui-kit.mjs`** with its export **`UI_KIT_OBJECTS`** (entries
  `<folder>/<name>.<clas|intf|tabl|dtel>` below ui-toolkit's `src/`, read by
  `uiKitOf` - the list is the addon's, this server keeps no copy: the copy it
  kept of the popups addon's files went stale unnoticed when the runtime
  moved to ui-toolkit) and **`.github/deps.json`** (the key
  `abap2UI5-addons/ui-toolkit` with the pinned `sha`, compared with the
  checkout's commit for `uiKitWarning`). A renamed export or a moved file
  over there is a broken `migrate_report` here, said by path.
- abap2UI5-addons/ui-toolkit ("ui-kit" in the addon's words): **`src/00`**
  whole, subfolders included, and the objects of `UI_KIT_OBJECTS` under
  `src/<folder>/` - copied by `deployFiles` for `migrate_report { deploy:
  true }`. The checkout is recognized by
  `src/00/z2ui5_cl_utk_util_context.clas.abap` (`UI_KIT_PROBE`). A checkout
  is taken where there is one (`UI_KIT_HOME`, `.deps/ui-kit` of the addon,
  `../ui-toolkit` beside it); else `fetchUiKit` fetches it into
  `<workspace>/ui-toolkit/<sha>` at the pinned commit - `ensureGitLibrary`,
  the fetch of open-abap-core: by the exact sha, `rev-parse` verified, renamed
  into place. By the pin only: a checkout of the addon that pins nothing gets
  no fetch (a branch head would be a guess at what the addon is written
  against), and neither does `A2UI5_MCP_OFFLINE` or a set `UI_KIT_HOME`.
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
