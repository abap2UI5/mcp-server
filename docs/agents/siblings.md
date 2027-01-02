# The sibling checkouts

> Part of the agent documentation of mcp-server. [AGENTS.md](../../AGENTS.md) is the
> entry and holds the rules that always apply; this page is read when the work
> touches its subject.

Which repositories this server reads, how each is found, what a missing one costs, and what the tools write into them.

## Every tool reads live from a sibling checkout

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
| `ABAP_CLOUD_GUI_HOME` | `../abap-cloud-gui` | `tools/report2ui5/lib/{convert,textpool,report}.mjs` (`tools/report2cloud/lib` in the addon's 1.0.0) — the report converter `migrate_report` imports in-process, with the checkout's own `node_modules` (`npm ci` there; LOCAL only, no mirror - `resolveCloudGui`, not in `RESOLVERS`); with `deploy: true` also its `src/01`, its `scripts/ui-kit.mjs` and `.github/deps.json`, and a ui-toolkit checkout (`UI_KIT_HOME`, else `.deps/ui-kit` of the checkout, else `../ui-toolkit` beside it - in that order, `resolveUiKit`), else ui-toolkit fetched at the pinned commit |
| `AI_VIEW_CHECK_HOME` | `../linter` (legacy aliases: `../abap2UI5-linter`, `../ai-view-check`) — which for an npm/npx install is ALSO where npm hoists the declared peer `@abap2ui5/linter` (`node_modules/@abap2ui5/{mcp-server,linter}`), then an INSTALLED one elsewhere: `<cwd>/node_modules/…` (app-template's devDependency), the server's own `node_modules/…`, then wherever Node's resolver finds the package from `lib/repos.mjs` (`viewCheckCandidates`, `nodeResolvedViewCheck`) | `validate_view` + `fix_view` + `screenshot_view`: dynamic import of the linter's package `exports` entries `.`, `./findings`, `./config`, `./rule-docs` (via `importViewCheck`) |

One more checkout is read but not by this server: **`OPENUI5_SRC`** (default
`../fork-openui5`, relative to the SAMPLES-CONTROLS checkout, not to this one)
is where samples-controls' `scripts/scope-of.mjs` reads the OpenUI5 JSDoc from,
so `scope_of` needs it as much as it needs the corpus. It used to be named
only inside that tool's description in `lib/tools.mjs`, which is the one place
a maintainer setting a machine up does not look.

## A missing checkout degrades per tool

A missing checkout degrades **per tool** (the server still starts;
`resolve*` returns null and the affected tool returns a uniform, actionable
error — which repo, how to clone it, which env var; the repo-and-hint table is
`lib/siblings.mjs`, wrapped by `missingSibling` in `lib/handler-helpers.mjs` and thrown
as the read error by `lib/resources.mjs`, so tools and resources degrade
with the same words) — `validate_view`/`screenshot_view` need the linter,
`run_app`/`backend`/`run_unit_tests` need a build - on the npm backend no
checkout at all, and the core repo only when `A2UI5_HOME` names one
(`missingBackend` in `lib/handler-helpers.mjs`) - `pitfalls`, `app_guide` and
`api_reference` need the core repo (their documents and interface are
maintained beside the framework sources; mirrored when absent), almost
everything else needs samples-controls. The README used to call the linter
"optional" — true for every tool but the two that ARE the fast loop, and
therefore the wrong word; its tool table now carries a **Needs** column naming
the sibling each tool is dead without, and that column must keep saying what
this section says. `test/missing-siblings.test.mjs` pins this contract per
tool by pointing every env var at a nonexistent directory.

`examples` is the ONE exception and deliberately so: it reads three
catalogues, and one of them missing is not a reason to refuse the other two.
It answers from what it can read, names what it could not under
`notSearched`, and only fails when all three are absent — a thinner answer to
"has somebody built this" is worth more than a refusal.

## Side effects on sibling repos - expected, not a bug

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
  `z2ui5_cl_cgui_*` class and interface of abap-cloud-gui's `src/01`, and of
  ui-toolkit every object of its `src/00` (the `z2ui5_*_utk_util_*`, `_ajs_*`
  and `_srt_*` utilities, the table `z2ui5_utk4`) and the objects the addon's
  `UI_KIT_OBJECTS` lists (the `z2ui5_cl_utk_pop_*` popups, the variant and
  layout stores, their table `z2ui5_utk1`) with all their files - some
  ninety objects, what the class needs to transpile and run; `remove_app`
  takes the classes out one by one (the tables' XML stays until deleted by
  hand). The ui-toolkit checkout itself is only read; with none, the server
  fetches ui-toolkit at the addon's pin into `<workspace>/ui-toolkit/<sha>` -
  into its own workspace, never into the addon checkout. Which of the two it
  will be, or why neither, is decided by `uiKitPlan` without network or
  running anything - `setup_status` reports it (`repos.cloudGui.deploy`) and
  the deploy acts on it, so the report cannot promise what the tool refuses.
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
- `<tmp>/abap2ui5-mcp-remote/<repo>/` (`<repo>@<ref>/` under a pin) — the
  read-only GitHub mirrors (not a sibling worktree, but the same question "where did this come from": a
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
