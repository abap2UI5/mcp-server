# The CI runner and the pull-request preview

> Part of the agent documentation of mcp-server. [AGENTS.md](../../AGENTS.md) is the
> entry and holds the rules that always apply; this page is read when the work
> touches its subject.

What this package runs in OTHER repositories' CI: the abap2ui5-unit bin and action.yml, and the preview workflows.

## The CI runner — `scripts/ci-unit.mjs`, `action.yml`, the `abap2ui5-unit` bin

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

## The pull-request preview — `lib/pr-preview.mjs`, `scripts/pr-preview.mjs`, `.github/workflows/pr-preview-*.yml`

Two reusable workflows an app repository calls (README, "A preview in
every pull request"). The SPLIT is the security design and the reason for
every other choice: `pr-preview-build.yml` runs the pull request's code (its
classes deployed, transpiled and booted) and therefore runs on
`pull_request` - read-only token, no secrets, a fork's pull request too -
with `persist-credentials: false`; it uploads `manifest.json` and the PNGs.
`pr-preview-comment.yml` runs on `workflow_run`, holds `contents: write` and
`pull-requests: write`, and never checks out or runs the pull request: the
artifact is data (and `lib/pr-preview.mjs`, which it loads, imports
`lib/app-class.mjs` - which changed class is an app - and nothing else of
`lib/`), `checkManifest` takes it field by field (class names,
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
