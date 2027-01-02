# Maintenance traps (learned, do not repeat)

> Part of the agent documentation of mcp-server. [AGENTS.md](../../AGENTS.md) is the
> entry and holds the rules that always apply; this page is read when the work
> touches its subject.

One entry per trap: the rule, where it lives in the code, and the test that pins it.

- The **tool surface has one source: the `TOOLS` array in `lib/tools.mjs`.**
  It used to be duplicated by hand in four places (the `server.mjs` header
  comment, the README table, AGENTS.md, the test name lists) and each copy
  drifted in its own way — a missing `remove_app` row in the header, counts
  that lagged a tool behind. Now the stdio suites import the derived
  `TOOL_NAMES`, and `test/tool-surface.test.mjs` fails `npm test` when the
  README table or any written-out "N tools" count in the prose stops matching
  the array. Adding a tool therefore means: the array, its handler in the
  module of its group (`lib/handlers-*.mjs`), its group in `lib/toolsets.mjs`, a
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
  `saveShots` in `lib/screenshot.mjs`, `savedTo` in `lib/handler-helpers.mjs`. The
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
  because a client reads them: `scaffold_app`'s `remaining` (and `tooLarge`, a
  file over a whole answer: where to copy it from, never a part of it),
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
