# mcp-server

**The MCP server for abap2UI5** — gives any AI coding agent (Claude Code,
Cursor, VS Code Copilot, or any MCP client) the full abap2UI5 development
loop, without an SAP system:

```
examples -> app_guide -> validate_view + screenshot_view -> deploy_app -> build_backend -> run_app -> pitfalls
(has somebody  (how an app  (SECONDS, no system:        (write ABAP,  (transpile      (boot headless,  (what a green
 built it       is built)    is the view legal,          lint)         to Node)        errors +         run still
 already?)                   and what does it LOOK like)                               SCREENSHOT)      does not prove)
```

The agent writes an ABAP class, validates the view **and looks at a picture of
it** in seconds, deploys it, boots it in a real browser and looks at the
running app — then iterates. Everything runs locally on infrastructure that
already guards the abap2UI5 ecosystem in CI: the abaplint transpiler +
open-abap runtime, the framework's express shim, the
[samples-controls](https://github.com/abap2UI5/samples-controls) build and boot
gates, and the [linter](https://github.com/abap2UI5/linter) validation core.

## Documentation

**→ [The MCP server, in full](https://abap2ui5.github.io/docs/advanced/mcp_server.html)**
— what MCP means here, the three setup levels and what each one buys, how to
register the server with your client, every tool with what the agent gets from
it, and the loop they are meant to be used in.

**→ [Building with AI](https://abap2ui5.github.io/docs/get_started/ai.html)** —
the whole AI setup in rising order of effort. This server is the top rung; the
cheaper ones matter first.

## Quick start

### One-click install

[![Install in VS Code](https://img.shields.io/badge/VS_Code-VS_Code?style=flat-square&label=Install%20Server&color=0098FF)](https://insiders.vscode.dev/redirect/mcp/install?name=abap2ui5&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22--yes%22%2C%22-p%22%2C%22%40abap2ui5%2Fmcp-server%22%2C%22abap2ui5-mcp%22%5D%7D)
[![Install in VS Code Insiders](https://img.shields.io/badge/VS_Code_Insiders-VS_Code_Insiders?style=flat-square&label=Install%20Server&color=24bfa5)](https://insiders.vscode.dev/redirect/mcp/install?name=abap2ui5&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22--yes%22%2C%22-p%22%2C%22%40abap2ui5%2Fmcp-server%22%2C%22abap2ui5-mcp%22%5D%7D&quality=insiders)
[![Install in Cursor](https://cursor.com/deeplink/mcp-install-dark.svg)](https://cursor.com/en/install-mcp?name=abap2ui5&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyItLXllcyIsIi1wIiwiQGFiYXAydWk1L21jcC1zZXJ2ZXIiLCJhYmFwMnVpNS1tY3AiXX0%3D)

Every button registers the same stdio server, named `abap2ui5`:

```json
{"command":"npx","args":["--yes","-p","@abap2ui5/mcp-server","abap2ui5-mcp"]}
```

The badges go through a web redirect because GitHub does not render links to
an editor's own URL scheme; the direct links, to paste into a browser or
`xdg-open`/`open`, are:

```text
vscode:mcp/install?%7B%22name%22%3A%22abap2ui5%22%2C%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22--yes%22%2C%22-p%22%2C%22%40abap2ui5%2Fmcp-server%22%2C%22abap2ui5-mcp%22%5D%7D
cursor://anysphere.cursor-deeplink/mcp/install?name=abap2ui5&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyItLXllcyIsIi1wIiwiQGFiYXAydWk1L21jcC1zZXJ2ZXIiLCJhYmFwMnVpNS1tY3AiXX0%3D
```

(`vscode-insiders:` in place of `vscode:` for Insiders.) Claude Code:

```sh
claude mcp add abap2ui5 -- npx --yes -p @abap2ui5/mcp-server abap2ui5-mcp
```

**Claude Code plugin.** The abap2UI5 plugin bundles the framework's agent
skills (building an app, the ABAP and UI5 pitfall catalogues, the view-chain
layout, ...) together with this server, registered the same way as above —
one install for both:

```text
/plugin marketplace add abap2UI5/abap2UI5
/plugin install abap2ui5@abap2ui5
```

Releases from 1.0.0 on are also listed in the
[official MCP Registry](https://github.com/modelcontextprotocol/registry) as
`io.github.abap2UI5/mcp-server` ([`server.json`](server.json)), for clients
that install from the registry. The same command is what the
[Smithery](https://smithery.ai) ([`smithery.yaml`](smithery.yaml)) and
[Glama](https://glama.ai/mcp/servers) ([`glama.json`](glama.json))
directories list: one npm package, one version, whichever catalogue a client
reads.

That is level 1 below: `validate_view` and `fix_view` work out of the box,
and `setup_status` tells the agent what else works on this machine and what
is missing.

### What each install brings

Level 1 — `validate_view`, `fix_view` and `screenshot_view`, the tools most
work happens at. They need the [linter](https://github.com/abap2UI5/linter),
which the server declares as a **peer dependency** (`@abap2ui5/linter`,
`>=0.8.0 <0.14.0` — the range this server is built against). npm 7+ installs a
non-optional peer by itself, so the one-liner below brings the linter along
and `validate_view`/`fix_view` work out of the box. The render gate behind
`screenshot_view` needs the UI5 libraries and Playwright on top
(`@abap2ui5/linter-render`, declared as an **optional** peer: the compatible
range is stated, the package is NOT installed for you — plan on
**~150–200 MB** and a few minutes the first time you add it):

```sh
claude mcp add abap2ui5 -- npx --yes -p @abap2ui5/mcp-server abap2ui5-mcp                            # validate_view, fix_view
claude mcp add abap2ui5 -- npx --yes -p @abap2ui5/mcp-server -p @abap2ui5/linter-render abap2ui5-mcp # + screenshot_view
```

The server looks for the linter, in this order: `AI_VIEW_CHECK_HOME`; a
`linter` checkout next to the server (which is also where npm puts the peer
for an npx run: `node_modules/@abap2ui5/{mcp-server,linter}`); the project it
is started in (`node_modules/@abap2ui5/linter` — app-template has it as a
devDependency, so `npm install` there is all it takes); the server's own
`node_modules`; whatever Node's module resolution finds from the server's
location. A set env var decides alone. Or work from a checkout:

```sh
git clone https://github.com/abap2UI5/linter        # AI_VIEW_CHECK_HOME
cd linter && npm ci
```

The server itself is on npm, so it needs no checkout; the registration above
is the whole install. (With npm 6 or `--legacy-peer-deps`, add
`-p @abap2ui5/linter` yourself.)

(`-p … abap2ui5-mcp` names the bin explicitly, which every published version
answers. The shorter `npx --yes @abap2ui5/mcp-server` needs a bin named after
the package, which 0.2.0 and earlier do not have — npx stops there with "could
not determine executable to run". That bin, `mcp-server`, is deprecated and
goes with 2.0.0: the name is too generic to own in a project's
`node_modules/.bin` — register `abap2ui5-mcp`.)

(The install is ~47 MB: 19 MB of it a Playwright driver only `run_app` uses,
2 MB the linter — paid on the first start, cached after. From a checkout instead:
`git clone https://github.com/abap2UI5/mcp-server && cd mcp-server && npm ci`,
then `claude mcp add abap2ui5 -- node /path/to/mcp-server/server.mjs`.)

Cursor, VS Code and Claude Desktop take the standard stdio shape — the
[documentation](https://abap2ui5.github.io/docs/advanced/mcp_server.html#registering-it-with-your-client)
has the JSON, and the two further levels (the sample catalogues and deploying,
then the headless build-and-boot loop). A tool whose prerequisites are missing
answers with a message naming what it needs; the server starts either way.

The [abap2UI5 VS Code extension](https://github.com/abap2UI5/vscode-extension)
registers this server for you, and adds a second one of its own for the tools
that need a real SAP system.

**Everything in one command** — for a machine (or
[Codespace](https://codespaces.new/abap2UI5/mcp-server?quickstart=1)) dedicated
to the full build-and-boot loop, [`setup.sh`](setup.sh) clones the framework,
corpus and linter checkouts next to this repo, installs their dependencies and
the headless browser (existing checkouts are reused, safe to re-run):

```sh
git clone https://github.com/abap2UI5/mcp-server && ./mcp-server/setup.sh
```

`setup.sh --no-corpus` clones the framework and the linter only, which is
the whole loop for an app of your own since the framework sandbox exists;
the corpus is for `scope_of`, the full build and the locally served UI5.

A Claude Code started inside the checkout picks the server up automatically
via the committed [`.mcp.json`](.mcp.json); the
[devcontainer](.devcontainer/devcontainer.json) runs the same setup on create.

**Level 0 — no checkout at all.** The knowledge tools (`app_guide`,
`api_reference`, `pitfalls`, `capabilities`, `examples`, `read_example`,
`docs_search`, `addons`, `scaffold_app`, `generation_rules`) read committed files, so
when no checkout resolves and no env var is set they read them from GitHub
instead: the files land in a per-user cache (`<tmp>/abap2ui5-mcp-remote`, a
day at a time - used only while it is a directory of the user's own, created
0700; `A2UI5_MCP_REMOTE_DIR` moves it) that the server treats as a read-only checkout; `add_agent_setup`
reads the template from there too, and writes only into the project it is
given. And the
expensive half runs on the npm package `@abap2ui5/node-runtime` (below), so
`npx --yes -p @abap2ui5/mcp-server abap2ui5-mcp` in a fresh project covers
`deploy_app`, `build_backend`, `run_app`, `interact_app`, `run_unit_tests`
and `verify_app` too, with no clone of anything. What still needs a checkout
is the corpus' part (`scope_of`, `build_backend` mode `full`, the locally
served UI5). `A2UI5_MCP_REMOTE=0` or `A2UI5_MCP_OFFLINE=1` switches the
mirror off. The docs mirror lists its pages through GitHub's API, which
allows 60 unauthenticated requests an hour per address; a `GITHUB_TOKEN` (or
`GH_TOKEN`) in the environment raises that and is sent to `api.github.com`
only.

**The backend without a framework checkout: `@abap2ui5/node-runtime`.**
The framework is published on npm already transpiled, with the ABAP sources
of the same release commit to transpile apps against. With no abap2UI5
checkout (and none configured), `build_backend` installs that package once
per release into `~/.abap2ui5-mcp/runtime/<version>` — with the transpiler
it names, express, and app-template's abaplint for the lint, at exact
versions with a lockfile, `--ignore-scripts` — fetches open-abap-core at the
commit the release was built with, and then transpiles **only the deployed
apps** against it: seconds, never the framework. `deploy_app` writes into
`~/.abap2ui5-mcp/sandbox` (and lints with app-template's own config against
the package's sources), `run_app` boots the package's server with the apps
registered, `run_unit_tests` runs the apps' own tests. The release is the
one the project pins in its `abaplint.jsonc` (the directory the client started
the server in, or `A2UI5_MCP_PROJECT_DIR`), else the registry's latest (asked
through npm, cached a day); `A2UI5_MCP_RUNTIME_VERSION` overrides both. Measured here with a cold npm cache:
the first install about 10 s, open-abap-core about 1 s, then 7–8 s per build
and about a second for the unit tests. `setup_status` shows the release, the
workspace and what the next build would do.

**With a framework checkout** (`A2UI5_HOME` or a sibling) everything works
as before: `build_backend` downloads the release's prebuilt backend
(`backend-<version>.tar.gz`) into the checkout the first time and
re-transpiles the deployed apps from its `node/zz_dev` afterwards.
`A2UI5_MCP_BACKEND=npm` runs on the package beside a checkout;
`build_backend` mode `prebuilt` (or `A2UI5_MCP_BACKEND=clone`) clones the
release into `~/.abap2ui5-mcp/abap2UI5` instead — the path this server took
without a checkout until the package existed. The full corpus build stays
available as `mode: "full"` for a checkout on an unreleased commit.

## Tools

Every tool reads live from a sibling checkout, and each one needs a specific
sibling — there is no "optional" repository, only tools you do or do not use.
The **Needs** column says which checkout a tool is dead without: the linter
alone carries `validate_view`, `fix_view` and `screenshot_view` (the fast
loop, where most iterations happen — and the one dependency npm installs with
the server, as its declared peer), the framework checkout carries the guide, the pitfalls and
the interface (all three mirrored from GitHub when it is absent), the npm
package `@abap2ui5/node-runtime` carries the backend when no framework
checkout is there, and the corpus carries almost everything else. A tool
whose checkout is missing answers with the clone command and env var that
fix it.

| Tool | What it does | Needs |
|---|---|---|
| `setup_status` | What resolves, what is built, what is missing and how to fix it — one read, call it first | nothing |
| `capabilities` | Whether abap2UI5 can express a UI5 feature at all, from the verified capability map | samples-controls |
| `app_guide` | How to build an app, live from the framework checkout | abap2UI5 |
| `api_reference` | The client API (`z2ui5_if_client`) with its ABAP-Doc: methods, parameters, defaults, the `cs_*` constants | abap2UI5 |
| `scaffold_app` | The files a new project starts from, live from app-template; `{ class: … }` renames throughout, sidecar `CLSNAME` included | app-template |
| `add_agent_setup` | Set up an **existing** project for AI work — what `npm create abap2ui5-app -- --agent-setup` does: AGENTS.md (the project's page and the guide's essentials), `docs/project.md`, the skills (the full guide is one file among them), `.mcp.json`, the allowlist, both gates and the CI job, written into `project_dir`; never overwrites, merges `package.json`/`.gitignore`, follows the `STARTING_FOLDER` | app-template |
| `examples` | Search the three sample catalogues, verification status and all — answers with a class to read, never a snippet to trust | any of samples / samples-controls / samples-stack (or the GitHub mirror) |
| `read_example` | Read the source of a sample an `examples` hit named — from the checkout, or fetched from GitHub | the sample's repository (or the GitHub mirror) |
| `docs_search` | Full-text search over the documentation site's pages: page, heading, snippet and the published URL | docs |
| `addons` | Is there an addon for this? The catalogue of [abap2UI5-addons](https://abap2ui5-addons.github.io/): grouped, ranked against a `query`, or one `repo` in full — entry-point classes, usage snippet, the install order with its dependencies resolved | abap2ui5-addons.github.io (or the GitHub mirror) |
| `generation_rules` | The rulebook for porting a UI5 demo-kit sample into samples-controls | samples-controls |
| `pitfalls` | The defects a green run does not catch: `{ area: "abap" }` and `{ area: "view" }` | abap2UI5 |
| `scope_of` | In/out-of-scope verdict for a UI5 control | samples-controls + an OpenUI5 checkout |
| `validate_view` | The linter's gates in seconds, judged by your project's own `abap2ui5lint.jsonc` | linter |
| `fix_view` | Apply the linter's mechanical fixes and get the corrected source back — writes nothing | linter |
| `screenshot_view` | See the view in seconds — no build, no backend | linter |
| `deploy_app` | Write the class + abapGit sidecar (+ test include) into the dev sandbox, then abaplint it | nothing (the npm backend's `~/.abap2ui5-mcp/sandbox`); samples-controls' `src/zz_dev` or abap2UI5's `node/zz_dev` when present |
| `lint_abap` | abaplint a class without deploying it: the lint deploy_app runs, the sandbox exactly as it was afterwards; removed abap2UI5 API comes with its replacement | the sandbox (as deploy_app) |
| `deploy_folder` | Write the ABAP objects of a local folder (a project's `src`, or one package) into the dev sandbox in one call - classes with their includes, interfaces, tables, data elements - then abaplint them and name the apps among them | the sandbox (as deploy_app) |
| `read_app` | Read a deployed dev app's source back, and whether the built backend already carries it | the sandbox (as deploy_app) |
| `build_backend` | Get the transpiled Node backend: without a checkout `@abap2ui5/node-runtime` from npm and only the dev apps transpiled (seconds); with one `prebuilt` downloads the framework's released backend and `incremental` re-transpiles the dev apps on top; `prebuilt`/`transpile` clone the framework when asked to; `full` runs the corpus' e2e-build | nothing (npm), or abap2UI5 (`full` needs samples-controls) |
| `build_log` | Page through the last build's full output — the error the result's short tail cut off | nothing (reads the record the last build left) |
| `run_app` | Boot an app headless: status, real page errors, and a **screenshot**; optional start `params` (`{ "source": "demo" }` boots `?app_start=<class>&source=demo`), `size` (`"390x844"`: a phone), `save_to` (a folder for the picture), `ui5` (`"oldest"` - the newest 1.71 patch -, `"newest"`, `"both"` for two pictures, or a release) and `a11y` (labels, icon-only buttons, contrast of app-styled text, Tab reach - on the control tree, only what the app can fix) | a build (npm backend or abap2UI5 checkout); samples-controls serves UI5 locally when present, the CDN otherwise |
| `interact_app` | Boot an app, then click, fill, press and wait through a short script — the **event branch**, photographed; `size` and `save_to` as in `run_app` | a build (same as run_app) |
| `app_list` | The app classes the built backend can start — the deployed dev apps and the framework's own | a build (npm backend or abap2UI5 checkout) |
| `app_start` | Start an app (optional start `params`, as run_app) and get its **agent snapshot**: fields (path, label, kind, value), actions (event + arguments), tables, messages — over the abap2UI5 JSON protocol, no browser; in an MCP Apps host also an interactive screen, with `format: "adaptive-card"` also an Adaptive Card | a build (same as run_app) |
| `app_describe` | The current agent snapshot of a session, from memory — no roundtrip | a session from app_start |
| `app_act` | Fill fields and fire an event by name — validated against the snapshot, sent as the real model delta — and get the next snapshot | a session from app_start |
| `call_handler` | Send one HTTP request (method, path, query, body) to a deployed `if_http_extension` class — a REST endpoint, a webhook — which the npm backend serves at `/__a2ui5/icf/<CLASS>`, and get status, content type and body | a build (npm backend) |
| `run_unit_tests` | Run the deployed apps' test classes (on a checkout: or the whole transpiled tree) in the open-abap runtime: assertions, not pictures | a build (npm backend or abap2UI5 checkout) |
| `verify_app` | The whole loop in one call — validate, deploy, build, unit, boot — stopping at the first stage that fails | what the stages need |
| `verify_project` | The same loop for a FOLDER — deploy_folder, the lint with the project's own `abaplint.jsonc`, build, the unit tests of every class with a test include, the boot of its app (`ui5` and `a11y` as run_app takes them) — stopping at the first stage that fails | what the stages need |
| `build_static` | A project folder as a **static site** (GitHub Pages): the framework and its classes transpiled, bundled for the browser, the whole backend running in the visitor's tab, starting the app you name. `self_contained` puts UI5 beside the page, for a host that loads from nowhere but itself (a page under a content security policy that names no CDN, such as a Claude artifact; an intranet), its UI5 cached between builds; `changes` names the files that differ from the build before | the npm backend (installed on first use), esbuild (installed on first use); `self_contained`: Chromium and the UI5 CDN at build time |
| `migrate_report` | Convert the **user interface of a classic ABAP report** into an abap-cloud-gui app class (report2UI5, the logic copied as it is): the class files, the migration report (TODOs, what was not carried over), the refusals with `file:row:col`; `deploy: true` builds it here and answers its selection screen's agent snapshot | abap-cloud-gui (with `npm ci`); `deploy` also ui-toolkit and a build |
| `backend` | `status` / `start` / `stop` / `restart` of the local express backend | a build (start/restart; status and stop always work) |
| `remove_app` | Delete a dev app (or an interface, a table, ... `deploy_folder` wrote) from the sandbox, or list what is deployed | the sandbox (as deploy_app) |
| `playground_link` | An app as a **link the person opens**: the browser playground runs the class in their browser tab, source beside it - the link carries the source itself (deflated into the URL fragment), nothing is built or uploaded here. From `file`, a folder (`path`) or `abap_source`; `view` editor, app or full | nothing |
| `test_data` | **Plausible rows** for the database tables of a project folder, from its `.tabl.xml` (and `.dtel.xml`): `data/<table>.tabu.json` beside the project folder, outside the package abapGit pulls - the local backend inserts them at every boot, `playground_link` and `build_static` carry them, so an app that reads its tables shows data | nothing |
| `report_issue` | Draft a GitHub issue for a defect in abap2UI5 or its tools for the user to file: a prefilled new-issue link, the markdown, and similar open issues. Posts nothing | nothing (the issue search is GitHub's public one) |
| `flow_record` | Keep a walk through an app as a test: the steps (values, event, row) run three times and written to a `*.flow.json` with what each screen showed - what differed between the runs left out, rows compared in any order | a build (same as run_app) |
| `flow_run` | Replay recorded flows: per step whether the screen still shows what was recorded, and the differences | a build (same as run_app) |
| `tool_help` | The full description of one tool and of each of its arguments - the long text `tools/list` leaves out to stay small | nothing |

The descriptions `tools/list` carries are short on purpose: every client sends
the whole list with every turn, so each sentence there is paid for in every
request. The long text of each tool - edge cases, defaults, the answer fields -
is one `tool_help { "tool": "<name>" }` away, and a failed call ends with that
pointer. A test pins a budget per tool and for the whole list.

`verify_app` is the loop in one call: validate, deploy, build, unit tests and
boot, stopping at the first stage that fails and reporting every stage before
it. `interact_app` is `run_app` with hands: after the boot it clicks, fills and
presses through a short script and photographs the result, which is how the
event branch of an app becomes visible without a system; `run_unit_tests`
runs the test classes `deploy_app` wrote beside the app (a local
`z2ui5_if_client` double, see the app guide's chapter 9) in the open-abap
runtime and answers with assertions.

The tools that judge one class - `validate_view`, `fix_view`,
`screenshot_view`, `lint_abap`, `deploy_app`, `verify_app` - take its source
as `abap_source`, or the path of its file as `file`: the class is then read
from disk (with the `<name>.clas.testclasses.abap` beside it, for the tools
that take test classes), so a class that is already a file is not sent
again with every call. A path names a `.abap` file - or a `.xml` view, for
the three view tools - absolute, or relative to the working directory or the
workspace root. `fix_view` with `file` and `write: true` puts the corrected
source back into that file.

`validate_view` and `fix_view` judge a source by a project's
`abap2ui5lint.jsonc`, found in this order: the `project_dir` the call names;
the one above the `file` the source was read from, when there is one;
the client's workspace root, when the client supports MCP roots (the first
`file://` root that holds an `abap2ui5lint.jsonc`, else the first root - its
config or none, never another repository's); the directory the server was
started in; the samples-controls corpus. The roots are asked for once and
again after the client announces a change; a client without roots, an error
or a timeout falls through to the working directory and never fails the
call. The answer names the file (`config`) and what chose it (`configFrom`).

`scaffold_app` and `add_agent_setup` both execute app-template's own
`template.json`, for the two kinds of project. `scaffold_app` hands back a
NEW project and writes nothing: first the app class with its sidecar, the
abapGit metadata and the gates' configs, then a list of the rest, which
`add_agent_setup` writes into the new folder from disk - or
`npm create abap2ui5-app@latest <folder> -- --class <zcl_my_app>` writes the
whole project in one command, without an agent. `add_agent_setup`
is for the abapGit repository that already exists - most of them never
started from the template - and does what
`npm create abap2ui5-app -- --agent-setup` does there, by the template's
`agentSetup` key: it writes the agent setup and the two gates into
`project_dir` (default: the server's
working directory, when that looks like a project), never overwrites a file
the project has (each one is listed as skipped), merges `package.json` and
`.gitignore` by only adding what is missing (each value kept that differs
from the template's is a warning), points the configs at the source folder
`.abapgit.xml` names and writes nothing into it. A second run changes
nothing; `dry_run: true` answers the same report without writing. Every path
it writes comes from the template's file list and is checked first - a plain
relative path, a shared file of the template, outside the source folder; one
that fails refuses the whole call before anything is written. A symbolic
link, or a folder that leads out of the project through one, is never
written through: that file is skipped, and the answer says why.

**Every answer fits the client.** A client shows the agent nothing of a
tool result over its cap (Claude Code: 25,000 tokens), so no answer is
larger than about 60,000 characters. The tools whose answers grow with
upstream content page instead of cutting: `matches` counts every hit,
`returned` the page, and `more` names the exact call for the rest
(`offset` - `examples`, `capabilities`, `api_reference`, `app_guide`,
`pitfalls`, `docs_search`, `addons`; `files` - `scaffold_app`; `from_line` -
`read_app`, `read_example`; `build_log` names its next `offset` under
`cut`). A list that is shortened rather than paged says so in a `...Cut`
field (`findingsCut`, `rulesCut`, `errorsCut`, ...), and a last-line backstop trims anything that still
passes the cap and marks it (`__answerGuardCut`). The resources follow the
same budget (below).

`examples` degrades per catalogue instead of failing: it searches the
checkouts it finds and names the ones it could not, so a thinner answer never
reads as "nobody has built this". It reads each repository's committed
`catalogue.json` where the checkout has one — which is what carries a control
port's verification status (checked over reviewed over generated, used to
break ranking ties), the learning-path stage, and what a stack sample needs
from the system — and falls back to parsing `SAMPLES.md` on a checkout from
before that file existed. Where samples and samples-controls commit
`catalogue-derived.json` beside it, a query also matches the control types
each sample's view builds, so `sap.m.Dialog` finds every sample that builds
one, not only those filed under it. `screenshot_view` and `run_app` answer the
same question at three orders of magnitude apart: the first photographs the
reconstructed **view** with no backend, the second the **running app** after a
build. Most iterations should end at the first.

### Calling an HTTP handler

Not every class of an app is a screen: a REST endpoint, a webhook, the
door a device or a middleware polls implement `if_http_extension` and are
served by a service node in SICF on a system. The npm backend runs every
deployed one at `/__a2ui5/icf/<CLASS>`, and `call_handler` sends it one
request — `{ "class": "zcl_my_endpoint", "method": "POST", "query":
{ "id": "42" }, "body": "..." }` — and answers with `status`,
`content_type` and `body`. Nothing to configure; deploy, `build_backend`,
call.

### Operating an app without a browser

`app_start`, `app_act` and `app_describe` make every abap2UI5 app
agent-operable: they speak the JSON protocol the UI5 frontend speaks — the
app start, the event with its arguments, the model delta of what was typed —
against the local backend, and answer with an **agent snapshot** derived from
the response's view XML and model: the fields an agent may fill (model path,
label, kind, current value, choice values, editable), the actions it may fire
(event name, static and row-dependent arguments), the tables (columns, the
first rows, selection - a SelectDialog/TableSelectDialog is a table too, and
`app_act` with `row` picks from it), the messages (toast, message box,
MessageStrip, field value states, MessagePopover and MessageView items) and
some static text. An act is validated against the snapshot
before anything is sent: an unknown event, a field that is not on the screen
or not editable, a choice outside its values is refused with the list of what
is allowed. A short session against `z2ui5_cl_smp_app_009` of
abap2UI5/samples:

```text
app_start { app: "z2ui5_cl_smp_app_009" }
  -> fields f1..f5 (f3 "Input with value", /S_SCREEN/COLOR_02, text, ""),
     actions a1 POPUP_TABLE_VALUE (valueHelpRequest of f3), ..., a5 BUTTON_SEND
app_act { session, values: { f4: "Smith" }, event: "POPUP_TABLE_VALUE" }
  -> layer "popup", table t1 /T_SUGGESTION_SEL (6 rows, Single, editableCells [SELKZ]),
     action a1 POPUP_TABLE_VALUE_CONTINUE
app_act { session, values: { "/T_SUGGESTION_SEL/2/SELKZ": true }, event: "POPUP_TABLE_VALUE_CONTINUE" }
  -> layer "main", f3 = "BLACK", f4 = "Smith", message { toast, "value selected" }
```

The snapshot shape is shared with the VS Code extension and the ABAP agent
addon; [docs/agent-snapshot.md](docs/agent-snapshot.md) is its reference —
the derivation rules, the operations, the deviations from the original
contract and what the snapshot cannot see yet. `interact_app` stays the tool
for what only a browser shows (the rendered page, client-side behaviour).

### The screen in the chat: MCP Apps and Adaptive Cards

The snapshot is text for the agent. Two optional surfaces show the same
screen to the **user** in the chat, and send what the user does back through
`app_act` - the same validation as the agent's own acts, so nothing the
snapshot does not allow can be fired, and the agent sees the act:

- **MCP Apps** ([SEP-1865](https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/2026-01-26/apps.mdx),
  stable 2026-01-26, extension `io.modelcontextprotocol/ui`). `app_start`,
  `app_describe` and `app_act` name the UI resource `ui://abap2ui5/app-screen`
  (`_meta.ui.resourceUri`, MIME type `text/html;profile=mcp-app`) when the
  client advertises the extension in its `initialize`. A host that renders MCP
  Apps (the extension's own README lists Claude, ChatGPT, VS Code and Goose)
  shows it as a sandboxed iframe beside the result: fields to fill, buttons,
  row actions, table cells, messages. A click is a `tools/call` of `app_act`
  through the host, built from the snapshot on screen; afterwards the page
  tells the model what happened (`ui/update-model-context`) and renders the
  new snapshot. The page is one self-contained HTML document - no external
  URL, no network, no eval - so it runs under the spec's restrictive default
  CSP; it needs nothing else. `A2UI5_MCP_UI=on` declares the screen for a host
  that renders MCP Apps without advertising the extension, `off` never; the
  tools' text answers do not change either way.
- **Adaptive Cards** for Copilot/Teams-style hosts: `format: "adaptive-card"`
  on `app_start`, `app_describe` and `app_act` (or `A2UI5_MCP_APP_FORMAT=adaptive-card` for every call)
  adds the screen as an Adaptive Card 1.5 - an embedded resource of type
  `application/vnd.microsoft.card.adaptive` after the unchanged snapshot -
  rendered by abap2UI5/protocol's renderer (vendored under
  `lib/vendor/adaptive-cards`). Off by default. Each `Action.Submit` carries
  `session` (and `row` for a row's action); a submitted payload maps to one
  `app_act` call: `event` and `row` as they are, every input whose value
  changed as `values["<binding path>"]`, a message box button as the box's
  close action with the button as its `$action` argument, the popup/popover
  close wire as `@CLOSE_POPUP` / `@CLOSE_POPOVER` (`cardSubmitToAct` in
  `lib/adaptive-card.mjs`; the full table is in
  [docs/agent-snapshot.md](docs/agent-snapshot.md#the-screen-in-the-chat-mcp-apps-and-adaptive-cards)).

### Migrating a classic report

`migrate_report` takes the source of a classic report (`REPORT`,
`PARAMETERS`, `SELECT-OPTIONS`, the event blocks, a `WRITE` list, an ALV) and
its `.prog.xml` text pool, and answers the class of the
[abap-cloud-gui](https://github.com/abap2UI5-addons/abap-cloud-gui) addon
that keeps its programming model — `selection_screen( )`,
`start_of_selection( )`, `write( )`, `alv( )`, `message( )` — together with
the migration report (the TODOs, what the list does not carry over) and the
statements of the user interface it refused with `file:row:col` (a dynpro it
cannot build, reading the list back by index). It converts the user interface
only: the logic of the report - its tables, function modules, native SQL,
batch input - is copied as it is, and whether it runs on the target system is
yours to check. A report that carries open-abap's `@KERNEL` escape (`WRITE
'@KERNEL ...'.`, JavaScript once transpiled) is refused before anything is
converted, and a dynamic `WHERE (cond)` is converted but flagged under
`warnings` - the runtime evaluates it with `eval()` (SECURITY.md). The
converter is the addon's own `report2UI5` (`tools/report2ui5`; called
`report2cloud` in the addon's 1.0.0, whose path still loads), run from a
checkout of the addon — it is not on npm:

```sh
git clone https://github.com/abap2UI5-addons/abap-cloud-gui   # ABAP_CLOUD_GUI_HOME
cd abap-cloud-gui && npm ci
```

With `deploy: true` the class is also written into the dev sandbox together
with the addon's runtime (`src/01`, its database tables included - the
backend creates a deployed table at boot) and what that runtime takes from
[ui-toolkit](https://github.com/abap2UI5-addons/ui-toolkit) - its utilities,
and the popups and stores the addon's `scripts/ui-kit.mjs` lists (a checkout
at `UI_KIT_HOME`, else the addon's `.deps/ui-kit`, where its own scripts
fetch it, or `../ui-toolkit` beside it, in that order; it has to be at the
commit the addon pins in `.github/deps.json`, and the answer says when it is
not). With no checkout there the server fetches ui-toolkit itself, with git at
exactly that commit, into its workspace - so cloning the addon is all the
setup there is; `A2UI5_MCP_OFFLINE=1` fetches nothing and names where to put
one. This needs the addon from its release 1.153.0 on. The backend is
built, and the answer carries `app_start`'s snapshot of the selection screen —
`app_act` with `CGUI_EXECUTE` runs the report. The database tables a report
reads are not in the local backend: the screen runs, a run that reads them
does not.

## System mode: operating apps on a real SAP system

Everything above runs without a system. With `A2UI5_MCP_SYSTEM_URL` set, the
same server is something else: the app tools against a **real SAP system**,
logged on as the configured user — for MCP clients that are not the VS Code
extension (whose own system server does this for the clients of its window):
Claude Desktop, Claude Code, Cursor, any stdio client. The sandbox tools are
not offered in this mode; register the server twice, once with and once
without the variable, to have both.

| Tool | What it does |
|---|---|
| `system_status` | The endpoint and user (never the password) and ONE request that shows whether the host answers, the certificate is accepted and the logon works — `ok` only when the abap2UI5 start page answers, not a form logon page that also answers 200 — call it first |
| `app_list` | Class names on the system, from the ADT quick search (`filter`: start of the name, `*` as wildcard; at most 50) |
| `app_start` | Start an app on the system and get its agent snapshot — the same snapshot, arguments and refusals as the sandbox's `app_start` |
| `app_describe` | The current snapshot of a session, from memory — nothing is sent |
| `app_act` | Fill fields and fire an event, validated against the snapshot, sent as the real model delta — **runs for real** |

Claude Desktop (`claude_desktop_config.json`: Settings → Developer → Edit
Config), the sandbox server beside the system one:

```json
{
  "mcpServers": {
    "abap2ui5": {
      "command": "npx",
      "args": ["--yes", "-p", "@abap2ui5/mcp-server", "abap2ui5-mcp"]
    },
    "abap2ui5-dev-system": {
      "command": "npx",
      "args": ["--yes", "-p", "@abap2ui5/mcp-server", "abap2ui5-mcp"],
      "env": {
        "A2UI5_MCP_SYSTEM_URL": "https://host:44300/sap/bc/z2ui5?app_start={class}&sap-client=100",
        "A2UI5_MCP_SYSTEM_USER": "DEVELOPER",
        "A2UI5_MCP_SYSTEM_PASSWORD_CMD": "security find-generic-password -s abap2ui5-dev -w"
      }
    }
  }
}
```

Claude Code, the same as one command:

```sh
claude mcp add abap2ui5-dev-system \
  -e A2UI5_MCP_SYSTEM_URL='https://host:44300/sap/bc/z2ui5?app_start={class}&sap-client=100' \
  -e A2UI5_MCP_SYSTEM_USER=DEVELOPER \
  -e A2UI5_MCP_SYSTEM_PASSWORD_CMD='security find-generic-password -s abap2ui5-dev -w' \
  -- npx --yes -p @abap2ui5/mcp-server abap2ui5-mcp
```

| Variable | |
|---|---|
| `A2UI5_MCP_SYSTEM_URL` | The launch URL as the VS Code extension's F9 knows it, `{class}` as a query parameter — or the endpoint without the class. Switches the mode on |
| `A2UI5_MCP_SYSTEM_USER` | The SAP user (Basic authentication) |
| `A2UI5_MCP_SYSTEM_PASSWORD` | Its password — in the client's configuration file, in plain text |
| `A2UI5_MCP_SYSTEM_PASSWORD_CMD` | Instead: a shell command that prints the password, run once and kept in memory. macOS keychain: store it with `security add-generic-password -s abap2ui5-dev -a DEVELOPER -w`, read it as above; Linux: `secret-tool lookup service abap2ui5-dev` |
| `A2UI5_MCP_SYSTEM_CERT_SHA256` | The SHA-256 fingerprint of the system's certificate (`openssl x509 -noout -fingerprint -sha256 -in cert.pem`; colons and case do not matter): exactly that certificate is accepted without a CA, any other is refused before the logon is sent. The way to a development system's self-signed certificate |
| `A2UI5_MCP_SYSTEM_INSECURE_TLS` | `1` accepts ANY certificate, unverified - the password goes to whoever answers. Read-only: the write tools refuse it. Better: the pin above, or `NODE_EXTRA_CA_CERTS` pointing at the system's CA certificate (PEM) |

What to know before switching it on:

- **It acts for real.** An `app_act` event runs on the system as the
  configured user and may save, post or delete data. Use a development
  system and a user whose authorizations fit what the agent may do; the
  agent sees only what that user may see.
- **A rejected logon is sent once.** SAP locks a user after a few failed
  logons, and an agent retries. After a `401` nothing more is sent with that
  password — every tool says so — until the server is restarted with the
  corrected one (Claude Desktop: quit and reopen), or the password command
  answers a different one.
- **Basic authentication only.** SAML, X.509 or SSO logons are not
  supported in this mode; the VS Code extension's system server (its auth
  proxy) is the way there.
- **Use `https:`.** Basic authentication sends the password with every
  request; over plain `http:` to anything but the loopback (`127.0.0.1`,
  `[::1]`) it travels in clear text. The app tools still work there, but
  `system_status` answers with the warning, and the write tools refuse it. `system_status` also says how the certificate
  is treated (`tls`): verified, pinned, or accepted unverified.
- **One system per registration.** Two systems are two entries with two
  names.
- **No proxy of its own.** The requests go straight to the host;
  `HTTPS_PROXY` is read only where node itself is told to
  (`NODE_USE_ENV_PROXY=1`, in the releases of node that know it).
- The protocol client is the sandbox's (`lib/appclient.mjs`): it does the
  CSRF token handshake and keeps the stateful session's `sap-contextid`
  itself; this mode adds the logon, the system's cookies and the start
  location (`lib/system.mjs`). `app_list` needs the ADT services and the
  user's authorization for them — `app_start` works without both when the
  class name is known.

### Writing to the system (experimental, opt-in)

Everything above operates apps that are already on the system. With
`A2UI5_MCP_SYSTEM_WRITE=1` set **in addition to** `A2UI5_MCP_SYSTEM_URL`,
the mode lists three more tools that put a class there over the ADT REST
API. Without that variable they are not listed, and a call by name is
refused before anything is sent.

> **Experimental.** The write tools are written from the ADT request
> shapes (the ones the VS Code extension's Push and Activate checked against
> the open-source client abap-adt-api, plus class creation and the ABAP Unit
> run) and have only been tested against a fake system in this repository's
> test suite - never against a real SAP system. Expect to find differences
> on one; use a development system, and read every answer.

| Tool | What it does |
|---|---|
| `system_write_class` | Create or update a global class from its abapGit files — `source` (`.clas.abap`), optional `testclasses` (`.clas.testclasses.abap`), the description from `xml` (`.clas.xml`): lock, write the parts that differ, unlock. Leaves the class inactive. `package` is required (`$TMP` for a local object), every other package needs `transport` |
| `system_activate` | Activate the class and return the activation messages: the abapGit file, `line` (1-based), `column` (0-based), severity and text of each |
| `system_unit_tests` | Run the class's ABAP Unit tests through ADT: one entry per test method, a failed assertion with its details and stack |

| Variable | |
|---|---|
| `A2UI5_MCP_SYSTEM_WRITE` | `1` lists the write tools. Off by default |
| `A2UI5_MCP_SYSTEM_WRITE_ALLOW` | A regular expression (case-insensitive) a class name has to match to be written, activated or tested; default `^Z\|^Y\|^/\w+/`, the customer namespaces. Narrow it to your project's prefix, e.g. `^ZCL_ACME_` |

What it will not do, whatever it is asked:

- **Write the framework or an SAP object.** `Z2UI5_*` (abap2UI5 itself), a
  name in SAP's range (one that starts with neither `Z`, `Y` nor a
  `/NAMESPACE/`) and the namespaces SAP delivers objects in are refused
  before a request is sent — the allow pattern can narrow the names, never
  widen them past this.
- **Choose or create a transport request.** `package` and `transport` are
  arguments; only `$TMP` needs no request. A class that already sits in
  another request than the one given is refused, naming it.
- **Overwrite somebody else's work silently.** An existing class whose last
  change is not the logged-on user's is refused unless the call says
  `overwrite: true`; so is one in another package than the one given.
- **Write over an unprotected connection.** `A2UI5_MCP_SYSTEM_INSECURE_TLS`
  and a plain `http:` URL off the loopback make every write tool answer
  with the misconfiguration, unsent; pin the certificate with
  `A2UI5_MCP_SYSTEM_CERT_SHA256` instead.
- **Leave a lock behind.** From the moment the class is locked, the unlock
  is sent whatever happens — a refused write, a dropped connection, a
  cancelled call — and the answer says whether the system confirmed it.

Every answer says what happened: `created`, the files `written`, the ones
left `unchanged`, the package and request used, and that the class is still
inactive until `system_activate`. Not written: local class includes
(`.clas.locals_def.abap`, `.clas.locals_imp.abap`), any object that is not a
class, and the description of a class that already exists. abapGit stays the
way to bring a whole repository onto a system.

## Unit tests in CI, without a system

The same runtime runs an app repository's ABAP Unit tests in GitHub Actions
(or at a terminal): `@abap2ui5/node-runtime` at the release the project's
`abaplint.jsonc` pins, installed once and cached, the classes transpiled
against it, the tests run through the generated runner — no framework
clone, none of the framework's devDependencies, and no `npm ci` of this
package either (the runner imports none of its dependencies). Against
app-template's starter app, measured on one machine: 16 s cold and 8 s
with the cache, where the clone of 0.2.0 took 30 s and 23 s and left a
231 MB workspace instead of 67 MB.

```yaml
- uses: abap2UI5/mcp-server@v1
  with:
    paths: src
```

`framework: X.Y.Z` pins another release than the project's, `backend:
clone` takes the old path (the release cloned, its backend downloaded or
built) — which is also what a pin older than the package (1.145.0) gets by
itself.

`@v1` is a floating major tag: the release workflow moves it to every 1.x
release it publishes, so a workflow naming it picks up fixes without
picking up a breaking change. It is created by the 1.0.0 release; until that
release is out, pin `@v0` (0.3.0, where it stays) or a release tag such as
`@v0.3.0`.

```sh
npx -p @abap2ui5/mcp-server abap2ui5-unit src     # the same, locally
```

Every class and interface under `paths` is deployed with all of its files
(an app or not; test and local-class includes too), and every test include
runs. On the package the run uses a sandbox and a build of its own, so an
MCP session's apps on the same machine are neither part of it nor touched by
it. A failing test does not stop the run: the result is the job's verdict
plus a step summary naming every test method and every failure, each with
the line of the test include it failed on where the build's source maps
say (`--json`: per class `tests`, `failed` - its first failure - and
`failures`); `--class <name> --method <test method>` runs one method. An object that cannot be deployed (a
namespaced name) fails the run rather than leaving its tests out. [app-template](https://github.com/abap2UI5/app-template)
ships the job in its `check.yml` and the command as `npm run test:unit`. What
the runner cannot see is what the open-abap runtime cannot model (see
`pitfalls`, area `abap`); a test that passes here passes on the system short of
that, and a `PARTIALLY IMPLEMENTED` test double has to implement every method
the code under test calls, because the runtime generates no empty stubs.

### Recorded flows

A unit test checks a method; a **flow** checks what a person does with the
app. `flow_record` keeps a walk the agent verified with `app_start` /
`app_act` - the values filled, the events fired (by name), the row acted on
(by its content) - and, per screen, what it showed: title, layer, field
values by model path, the events offered, each table's row count and rows,
messages, texts. The steps are run three times, a second apart, and what
differed between the runs (a timestamp, a generated id) is not asserted;
rows compare in any order; anything else that is noise by nature goes into
the file's `ignore` list. Replaying fails on a recorded fact that is gone or
different - a new field or button is no failure, an extra message or row is.
Flows live in a `flows/` folder at the project root: `flow_run` replays them,
`verify_app` (with `file`) and `verify_project` replay the ones of their apps
as the stage `flows`, and in CI:

```sh
npx -p @abap2ui5/mcp-server abap2ui5-flow src     # deploy, build, replay flows/*.flow.json
```

It deploys into the sandbox an MCP session on the machine uses (fresh on a
CI runner), exits 1 when a flow fails, 2 when nothing could be replayed, and
writes a step summary under GitHub Actions.

### A preview in every pull request

Two reusable workflows comment on a pull request with, for each app class
it changes, a browser-playground link and pictures of the running app
before and after the change - built without a system, like everything here.
They are two because one of them runs the pull request's code: that one
(`pr-preview-build.yml`) runs on `pull_request` - read-only, no secrets,
also for a fork - and uploads a manifest and the pictures; the other
(`pr-preview-comment.yml`) runs on `workflow_run`, never runs the pull
request's code, checks the artifact as data, pushes the pictures to a branch
of the repository (`abap2ui5-previews`; a comment shows a picture only by
URL) and writes one comment, updated on each push. `pull_request_target` is
not used.

```yaml
# .github/workflows/preview.yml
name: abap2UI5 preview
on: pull_request
jobs:
  build:
    uses: abap2UI5/mcp-server/.github/workflows/pr-preview-build.yml@v1
```

```yaml
# .github/workflows/preview-comment.yml - active once it is on the default branch
name: abap2UI5 preview comment
on:
  workflow_run:
    workflows: [abap2UI5 preview]
    types: [completed]
jobs:
  comment:
    uses: abap2UI5/mcp-server/.github/workflows/pr-preview-comment.yml@v1
    permissions: { contents: write, pull-requests: write, actions: read }
```

A playground link carries the class's source. `links: auto` (the default)
puts links in on a public repository and leaves them out on a private one,
saying so; `always` and `never` decide it. Both workflows run the
`abap2ui5-preview` bin of this package (`server` names the npm spec,
default the latest release); `abap2ui5-preview shoot` and `comment` are what
they run, at a terminal too.

## Resources

The knowledge documents behind those tools are also MCP **resources**, for
clients that surface them (context pickers, attach-a-document UIs) and for
agents that want a document whole instead of sliced. Same live reads from the
same sibling checkouts: listing is free (no checkout needed), reading a
resource whose checkout is missing answers with the same actionable error the
tool gives. A document longer than a client shows of one read (about
60,000 characters - today the abap-check catalogue and the capability map)
is cut at a section heading, and its last line names the tool call that
reads on from the first section left out (`pitfalls { area, offset }`,
`app_guide { offset }`, `capabilities { status }`).
The one resource that is not a document is `ui://abap2ui5/app-screen`, the
MCP Apps screen of the app tools (see "The screen in the chat" above); it is
part of this server and needs no checkout.

| Resource | Content | Needs |
|---|---|---|
| `abap2ui5://guide` | The app-building guide, whole (`app_guide` slices it) | abap2UI5 |
| `abap2ui5://guide/{chapter}` | One guide chapter, by number or heading keyword (a resource template) | abap2UI5 |
| `abap2ui5://api` | The client API summary — every `z2ui5_if_client` method, constant group and type, one line each | abap2UI5 |
| `abap2ui5://pitfalls/abap` | abap-check — the ABAP defects a green CI does not catch | abap2UI5 |
| `abap2ui5://pitfalls/view` | ui5-check — the view defects a green CI does not catch | abap2UI5 |
| `abap2ui5://capabilities` | CAPABILITIES.md — the verified capability map | samples-controls |
| `abap2ui5://generation-rules` | The rulebook for porting a UI5 demo-kit sample | samples-controls |
| `ui://abap2ui5/app-screen` | The MCP Apps screen of the app tools (`text/html;profile=mcp-app`) - the snapshot as a page the user operates in the chat | - |

## Prompts

Two prompts — one per job this server serves — put an agent straight into the
loop instead of leaving it to reconstruct the order from the tool
descriptions alone. Each renders an orchestration script over the tools above and
duplicates none of their content:

- **`build-an-abap2ui5-app`** (argument: `task`, what the app should do) —
  orient with `examples`/`addons`/`capabilities` (has somebody built it
  already - as a sample to read, or as an addon to call), learn the shape from `app_guide`,
  write the class, iterate through `validate_view`/`screenshot_view` in
  seconds, prove it with `deploy_app` → `build_backend` → `run_app`, close
  with `pitfalls`.
- **`port-a-ui5-sample`** (argument: `sample`, the demo-kit sample) — the
  corpus job: `generation_rules` as the brief, `scope_of` and `capabilities`
  before writing, neighbouring ports from `examples`, then the same
  validate/screenshot/deploy/run loop.

## Notes

- **Dev sandbox:** deployed apps land in the samples-controls checkout's
  gitignored `src/zz_dev/`, else the abap2UI5 checkout's gitignored
  `node/zz_dev/`, else `~/.abap2ui5-mcp/sandbox` (`A2UI5_MCP_WORKSPACE`
  moves it) — nothing an agent deploys can leak into a commit.
- **Backend:** without a framework checkout the npm package
  `@abap2ui5/node-runtime` — `A2UI5_MCP_RUNTIME_VERSION` pins its release
  (default: the project's `abaplint.jsonc` pin, else the registry's latest,
  asked once a day), `A2UI5_MCP_BACKEND=npm`
  uses it beside a checkout too, `A2UI5_MCP_BACKEND=clone` restores the
  framework clone as the default. Everything it installs lives in
  `~/.abap2ui5-mcp` and is safe to delete.
- **Port:** the backend listens on 3000 (`A2UI5_MCP_PORT` overrides).
- **Fewer tools:** every client sends the whole tool list with every request.
  `A2UI5_MCP_TOOLS` narrows it to the groups a setup uses - `knowledge`,
  `project`, `view`, `deploy`, `backend`, `run`, `app`, `verify` - and to
  single tools, comma-separated: `A2UI5_MCP_TOOLS=knowledge,view` is the cheap
  half alone (about a third of the list), `knowledge,view,lint_abap` adds
  the lint. `setup_status` and `tool_help` are always there, and
  `setup_status` says what is switched off and what in the variable named
  nothing. Unset: every tool.
- **The same answers next month:** without a checkout the knowledge tools
  read the tip of each repository's `main`. `A2UI5_MCP_REMOTE_REF` pins that
  per repository to a tag, a branch or a commit
  (`abap2UI5=1.152.0,docs=4f2a9c1`); a repository it does not name stays on
  `main`.
- **The lint:** `deploy_app` lints with app-template's abaplint config.
  On the npm backend a long-lived worker keeps `@abaplint/core` (installed
  beside `@abaplint/cli` at the same version) with the framework parsed, so
  a deploy's lint takes milliseconds instead of a fresh abaplint process
  (2-3 s, mostly the framework's parse); whenever the worker cannot stand
  in for the CLI - a checkout without that core, a config it does not
  mirror - the CLI runs as before. `A2UI5_MCP_LINT_WORKER=0` switches the
  worker off; `A2UI5_MCP_LINT_IDLE_MS` (default 10 minutes, 0 = never) is
  how long it is kept without a request - with the framework parsed it
  holds about 300 MB - before it exits and the next lint starts a fresh one.
- **Timeouts:** every spawned child is killed (whole process tree) when it
  exceeds its limit — lint/scope 5 min, unit tests 10 min, build (with the
  prebuilt download and the npm install) 30 min by default;
  `A2UI5_MCP_LINT_TIMEOUT_MS`, `A2UI5_MCP_SCOPE_TIMEOUT_MS`,
  `A2UI5_MCP_UNIT_TIMEOUT_MS` and `A2UI5_MCP_BUILD_TIMEOUT_MS` override
  (values in ms).
- **Download limits:** what is read from GitHub is capped by size as well as
  by time - 8 MB for a file of the read-only mirror, the docs tree listing
  and the release list (the largest today is 0.34 MB), 200 MB for the
  prebuilt backend archive (2.7 MB for 1.146.0). An answer over the cap is
  refused (when it declares its size) or cut at the cap, and the tool says
  so by URL; a cached mirror or the previous build stays in place.
- **The prebuilt backend is verified before it is unpacked:** the framework
  attaches a `backend-<version>.tar.gz.sha256` sidecar beside the archive
  (releases after 1.148.0), and `build_backend` compares the download's
  sha256 against it - a mismatch discards the download and keeps the
  previous build. For a release after 1.148.0 a sidecar that is missing,
  cannot be fetched or is no sha256sum line refuses the download the same
  way (a mirror has to serve it beside the archive); only a release up to
  1.148.0, which never had one, unpacks unverified, and the build log says
  so. The archive is code `run_app` boots, so
  `A2UI5_MCP_PREBUILT_URL` must be `https:` - a plain `http:` mirror off the
  loopback is refused unless `A2UI5_MCP_PREBUILT_INSECURE=1` says the
  network is trusted (the sidecar is looked for at `<url>.sha256` there too).
- **UI5 sources** are served from the samples-controls checkout's `@openui5`
  packages when that checkout is there, so booting needs no network; without
  it `run_app` and `interact_app` load UI5 from the CDN (and say so at once
  when it cannot be reached, instead of waiting out the boot timeout). The
  built theme CSS is not in those packages — with
  network access it loads from the CDN (styled screenshots); without, apps
  render unstyled but structurally complete. What the CDN answers is kept
  in memory across calls (`A2UI5_MCP_UI5_CACHE_MB`, default 64; 0 switches
  it off), so a second boot does not download UI5 again.
  `A2UI5_MCP_OFFLINE=1` forces the hermetic behaviour.
- **Addon controls:** an app that uses the controls of an addon (for example
  `z2ui5_cci.cc.ScanInput` of
  [custom-controls](https://github.com/abap2UI5-addons/custom-controls))
  loads their files from `/sap/bc/ui5_ui5/sap/<bsp>/`, which the Node backend
  does not serve. `run_app` and `interact_app` answer those requests from the
  addon's abapGit BSP files in a local checkout: the directories in
  `A2UI5_MCP_BSP_DIRS` (separated like `PATH`) when it is set, else the
  directory the server runs in and a `custom-controls` or
  `customer-frontend-extension` checkout beside the server. A file nobody
  carries is reported in `errors` with that remedy.
- **Chromium:** `A2UI5_MCP_CHROMIUM` (or `CHROMIUM_BIN`, which the linter
  reads too) names the executable; otherwise the Playwright-managed browser
  (`npx playwright install chromium`); otherwise a system chromium.
  `setup_status` says which one it found and where it came from.
  `validate_view`'s warm render gate keeps 2 pages of that browser, which
  concurrent calls queue on; `A2UI5_MCP_RENDER_PAGES` (1 to 8) sets it.
- **Screenshots:** `run_app` and `interact_app` write their PNG to
  `<tmp>/abap2ui5-mcp-screenshots/<class>-<stamp>.png` (the newest 50 are
  kept, older ones of that pattern removed) and return the path beside the
  image — deliberately not into the install directory, which is inside
  `node_modules` when you install from npm. The last build's log, which
  `build_log` reads after a restart, lives there too. That directory is created 0700 and
  used only while it is your own (`/tmp` is shared on Linux); otherwise the
  image is returned but not saved, and `screenshotNotSaved` says why.
  `A2UI5_MCP_SCREENSHOT_DIR` puts them somewhere you keep.
- **`scope_of` needs an OpenUI5 checkout** as well as the corpus: it reads the
  JSDoc from `OPENUI5_SRC`, or from `../fork-openui5` beside the
  **samples-controls** checkout when that variable is unset.
- **If you set this up earlier:** the corpus repository was `ai-demokit`, then
  `abap2UI5-api`, and is `samples-controls` today. Nothing needs changing — an
  existing checkout is still found under any of the three directory names, and
  `AI_DEMOKIT_HOME` is still read alongside `SAMPLES_CONTROLS_HOME`.
- **Real-system deployment** stays what it is today: abapGit. This server is
  the inner dev loop; the real-system half lives in the
  [VS Code extension](https://github.com/abap2UI5/vscode-extension), whose own
  MCP server exposes it as `run_app_on_system`. Both servers are registered in
  the same editor window, which is why that tool is not called `run_app`.
  The one exception is opt-in and experimental: in system mode with
  `A2UI5_MCP_SYSTEM_WRITE=1`, `system_write_class` puts a single class on a
  system over ADT (above) — for the class an agent just wrote, not for a
  repository.

## Working on this repository

```sh
npm ci
npm run check    # the manifests gate, ESLint and the tests
```

`AGENTS.md` carries the layout and the rules that apply to every change, and
points at one page per subsystem under [`docs/agents/`](docs/agents/) - the
environment variables are a table there
([environment.md](docs/agents/environment.md)). `CONTRIBUTING.md` and
`RELEASING.md` carry the rest of the workflow.

`bench/` is [abap2UI5-bench](bench/README.md): how often an AI agent's
abap2UI5 app passes the template's gates, with and without this server. It is
a package of its own and not part of the published server.
