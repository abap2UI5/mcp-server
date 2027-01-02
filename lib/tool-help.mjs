/*
 * tool-help — the long text of every tool, answered by `tool_help`.
 *
 * WHY: tools/list goes out with every turn, so lib/tools.mjs keeps each
 * description to what picks the tool and calls it. What used to stand there
 * besides - the edge cases, the defaults, the answer fields and how each one
 * came about - lives here, per tool (`details`) and per argument
 * (`arguments`, an item of an array argument as `<arg>[].<field>`), and an
 * agent reads it when it needs it. test/tool-budget.test.mjs fails when a
 * tool has no entry here or an entry names no tool or argument.
 *
 * Plain data, no imports: tools.mjs stays the one list of names.
 */
export const TOOL_HELP = {
  setup_status: {
    details:
      'What this server can do RIGHT NOW, in one read - call it first, or whenever a tool says '
      + 'something is missing: per repository whether a local checkout, the read-only GitHub mirror '
      + 'or nothing resolves (and the env var or clone that fixes it), which dev sandbox deploy_app '
      + 'writes into (the corpus, the framework checkout, or the npm backend\'s workspace sandbox '
      + 'when there is neither) and what is deployed there, which backend runs the apps (a framework '
      + 'checkout, or the npm package @abap2ui5/node-runtime: its release, where it is installed, '
      + 'its transpiler and abaplint, the open-abap-core commit, what the next build_backend would '
      + 'do), whether it is built and running, whether the unit-test runner exists, and whether git, '
      + 'tar, npm, npx and a Chromium are on this machine. Reads only; changes nothing. Under '
      + 'A2UI5_MCP_TOOLS (the tool list narrowed to groups) a `tools` entry says which groups are '
      + 'listed, which tools are switched off, and what in the variable named nothing; under '
      + 'A2UI5_MCP_REMOTE_REF `settings.mirrorRefs` names the ref each mirror is pinned to (a '
      + 'mirror\'s own `ref` when it is not main) and `settings.mirrorRefProblems` what was ignored. '
      + 'With an abap-cloud-gui checkout, `repos.cloudGui.deploy` says whether migrate_report\'s '
      + '`deploy: true` would work and where ui-toolkit comes from - the sentence the deploy itself gives.',
  },
  capabilities: {
    details:
      'Query what abap2UI5 can express, from the verified capability map (CAPABILITIES.md — every '
      + 'entry names a proving port). Call this BEFORE deciding a UI5 feature cannot be built. '
      + 'Without arguments returns a summary; with `query` and/or `status` returns matching entries '
      + '(status: direct | workaround | needs-live-test | not-expressible) - paged: an answer stops '
      + 'at about 60,000 characters, and `more` names the `offset` to continue at.',
    arguments: {
      query: 'keywords matched against feature/how/evidence, e.g. "tree binding" or "dialog"',
      status: 'optional filter on the capability status',
      limit: 'maximum entries to return (default: every match that fits about 60,000 characters)',
      offset: 'skip this many matches - the paging cursor a `more` hint names (default 0)',
    },
  },
  examples: {
    details:
      'Find a WORKING APP that already does what you are about to build, across ALL THREE sample '
      + 'repositories (live-read from their committed catalogues — catalogue.json, or SAMPLES.md on '
      + 'an older checkout): abap2UI5/samples (patterns — value help, navigation, trees, tables), '
      + 'abap2UI5/samples-controls (the UI5 demo kit rebuilt control by control — ask this for "how '
      + 'do I express sap.m.Wizard") and abap2UI5/samples-stack (apps that need an OData service, '
      + 'RAP, APC or the launchpad — only propose one when the user has that). This is the pattern '
      + 'question and it differs from `capabilities`, which answers whether a UI5 control can be '
      + 'expressed at all. Ask this before writing an app from scratch. What comes back is a '
      + 'repository, a class name and its path: READ that class. It is a whole app that compiles, '
      + 'renders and is downported to every release the ecosystem supports, which is worth more than '
      + 'any snippet. A repository that is not checked out is reported, not fatal — the others are '
      + 'still searched. Entries also carry `docs` (the cookbook pages that sample is the worked '
      + 'example of) and, where the catalogue says so: `status` for a control port — checked (a '
      + 'human watched it run in a real system) over reviewed over generated, which breaks ties in '
      + 'the ranking — plus its `deviations` from the original, `stage` (the learning-path stage in '
      + 'samples), and `technology`/`needs` (what a stack sample requires from the system). A query '
      + 'also matches the control types a sample\'s view BUILDS (its repository\'s '
      + 'catalogue-derived.json), so "sap.m.Dialog" finds every sample that builds one - ranked '
      + 'below every match in the catalogue\'s own words, and named under `builds` (`foundByBuilds` '
      + 'counts them). Every term has to match; when no sample has them all, `closest` names the '
      + 'samples that have the most. Without arguments returns a summary. `matches` counts every hit; a page stops '
      + 'at `limit` (default 20) or about 60,000 characters, and `more` names the `offset` to '
      + 'continue at.',
    arguments: {
      query:
        'keywords matched against the catalogue title, description and search terms, and the '
        + 'control types the view builds, e.g. "value help f4" or "table binding" or "routing" or '
        + '"sap.m.Dialog"',
      repo:
        'optional filter to one repository. Use `samples-controls` when the question is about a '
        + 'specific UI5 CONTROL, `samples-stack` when the app may depend on the system (OData, RAP, '
        + 'APC, launchpad), `samples` for everything else.',
      area:
        'optional filter WITHIN abap2UI5/samples. `samples` is the supported set (src/, src/01 on '
        + 'an older checkout) and what you normally want; `experimental-or-test` is src/00 of an '
        + 'older checkout — work in progress and apps that exercise the framework from the outside, '
        + 'useful to read, not to copy wholesale (a current checkout has none).',
      limit:
        'maximum entries to return (default 20, at most 200); an answer also stops at about 60,000 '
        + 'characters and says `more` with the offset to continue at',
      offset: 'skip this many matches - the paging cursor a `more` hint names (default 0)',
    },
  },
  read_example: {
    details:
      'READ the source of a sample the `examples` tool pointed at — the whole class, from the '
      + 'repository the hit named — without leaving the conversation. Pass `class` (the entry\'s '
      + 'class name, looked up across the three catalogues) or `repo` + `path` (as the entry carries '
      + 'them). Read live from the local checkout when there is one, fetched from GitHub otherwise, '
      + 'so an `examples` hit is always one call away from its code. A sample is a complete, gated '
      + 'app: read it whole, then take the pattern, not the file. A long one comes in pages of whole '
      + 'lines: `page` says which, `nextPage` names the `from_line` to call again with, and a '
      + '`from_line` past the end answers the last line with `pastEnd`.',
    arguments: {
      class:
        'the sample class, e.g. Z2UI5_CL_SMP_APP_493 — resolved to its repository and path through '
        + 'the catalogues',
      repo: 'with `path`: the repository the examples entry named',
      path: 'with `repo`: the file path the examples entry carries, e.g. src/01/z2ui5_cl_smp_app_493.clas.abap',
      from_line:
        'optional: the first line to return (1-based) - a long sample comes in pages, each answer '
        + 'names the next from_line',
    },
  },
  app_guide: {
    details:
      'READ THIS BEFORE WRITING ABAP for an app of your own. The complete guide to BUILDING an '
      + 'abap2UI5 app, live from the framework checkout (abap2UI5 docs/agents/building-apps.md, '
      + 'written to be self-contained so no web access is needed): the app class template and its '
      + 'lifecycle (check_on_init / check_on_event / check_on_navigated), the '
      + 'z2ui5_cl_ui5_view_builder chain, data binding, events, popups, navigation, and the rules '
      + 'that keep an app portable to the oldest supported UI5. Without arguments the whole guide '
      + 'comes back, chapter by chapter — it is meant to be read once at the start of a task. '
      + '`section` (a chapter number or a word from its heading) or `query` narrows it once you know '
      + 'what you are looking for. Paged by chapter: an answer stops at about 60,000 characters, and '
      + '`more` names the `offset` to continue at. This is the BUILD rulebook; `generation_rules` is '
      + 'the different one for PORTING an existing UI5 demo-kit sample into the samples-controls '
      + 'corpus.',
    arguments: {
      section: 'one chapter: its number ("5") or a word from its heading ("events", "binding")',
      query: 'optional keywords — returns only the chapters carrying every term, e.g. "popup" or "value help"',
      offset: 'skip this many of the matching chapters (the `more` of the previous answer names it); default 0',
      limit: 'at most this many chapters; default every one that fits one answer',
    },
  },
  api_reference: {
    details:
      'The client API an app calls at runtime — z2ui5_if_client, parsed live from the framework '
      + 'checkout WITH its ABAP-Doc, so a signature is looked up instead of guessed from training '
      + 'data or fished out of the whole z2ui5_if_client source. Without arguments returns the '
      + 'compact surface: every method one line each (obsolete ones marked — they exist only so old '
      + 'apps keep compiling), the cs_* constant groups (cs_event, cs_view, cs_device, cs_nav_mode) '
      + 'and the named types. With `query` the matching entries come back WHOLE: a method with its '
      + 'full documentation and every parameter (type, default, per-parameter doc), a constant with '
      + 'its path (`cs_event-start_timer`) and value, a type with its fields. A name that left '
      + 'abap2UI5 (`_bind_edit`) answers `removed` with its replacement. Both lists are paged '
      + 'by entry (`offset`, `limit`): an answer stops at about 60,000 characters, and `more` names '
      + 'the `offset` to continue at. Ask it "toast", "follow_up_action", "prevent default", '
      + '"timer". This answers what EXACTLY can be called and with which arguments; `app_guide` is '
      + 'the prose on how an app is built, and `examples` finds a whole app to read.',
    arguments: {
      query:
        'keywords AND-ed over method names, documentation, parameter names/docs and constant '
        + 'paths/values, e.g. "toast", "_bind omit", "nav_app" or "clipboard"',
      kind:
        'optional filter on what comes back (default all); the singular - method, constant, type - '
        + 'is the same filter',
      limit:
        'maximum entries to return - methods, constant groups and types, in that order (default: '
        + 'every entry that fits about 60,000 characters); pages the compact list too',
      offset: 'skip this many entries - the paging cursor a `more` hint names (default 0); pages the compact list too',
    },
  },
  generation_rules: {
    details:
      'The rulebook for PORTING one official UI5 demo-kit sample to abap2UI5 as a '
      + 'z2ui5_cl_smpc_app_<n> class in the samples-controls corpus: what to do with the original '
      + 'Component.js/view.xml/controller, the corpus naming and file conventions, and the 1:1 '
      + 'fidelity rules its gates enforce. Use it when you are porting a named demo-kit sample. If '
      + 'you are building an app of your own, `app_guide` is the one you want — this document '
      + 'assumes an input sample you do not have and a corpus you are not writing into.',
  },
  scaffold_app: {
    details:
      'The files a NEW abap2UI5 project starts from, named after the app you are writing — served '
      + 'live from abap2UI5/app-template, the repository this ecosystem points people at to begin. '
      + 'Call this when the user wants an app of their own rather than a class to paste somewhere: '
      + '`app_guide` tells you how to write the CLASS, this hands you everything AROUND it that you '
      + 'cannot invent — the abaplint config with the framework pinned at a release, the '
      + 'abap2ui5lint config the render gate needs, the CI workflow, the abapGit metadata, an '
      + 'AGENTS.md briefing for whoever works on the project next (the project\'s own page plus the '
      + 'essentials of the app-building guide; the whole guide is one file under the build-an-app '
      + 'skill), the four agent skills, and one working app class with its .clas.xml sidecar. Pass '
      + '`class` and the class is renamed throughout, INCLUDING the sidecar\'s CLSNAME and the file '
      + 'names — renaming only the ABAP produces an object that looks right and does not activate. '
      + 'Returns file paths and contents for you to write; it writes nothing itself. The first answer '
      + 'carries what the names are in - the class, its sidecar and tests, the abapGit metadata - and '
      + 'the configs of the gates; `remaining` lists the rest (the skills, AGENTS.md, the scripts: '
      + 'over 400,000 characters). Do not fetch those through `files` one answer at a time: once the '
      + 'first files are written, add_agent_setup with the new folder as `project_dir` writes them '
      + 'from disk. With a shell, `npm create abap2ui5-app@latest <new folder> -- --class '
      + '<zcl_my_app>` (--package, --repo) writes the whole project in one command, this call '
      + 'included. A file marked `bom` starts with a byte order mark the text does not show; `bom` '
      + 'of the answer is the command that puts it there. `tooLarge` names a file over a whole '
      + 'answer, and where to copy it from. For a project that ALREADY EXISTS, call add_agent_setup '
      + 'instead.',
    arguments: {
      class:
        'the app class, lower case, e.g. `zcl_my_app` (^z(cl|cx)_, letters digits underscore, at '
        + 'most 30 characters - the rule the template\'s abaplint object_naming enforces). Left out, '
        + 'the files come back on the template\'s own `zcl_app_001`.',
      package: 'short text of the ABAP package, e.g. "My App" (the sidecar\'s CTEXT)',
      repo: 'the abapGit repository name written into .abapgit.xml, e.g. `my-app`',
      files:
        'only these paths (from `remaining`, with the same class) - to read one. One answer carries '
        + 'about 60,000 characters and lists what did not fit again; for the whole rest use '
        + 'add_agent_setup.',
    },
  },
  add_agent_setup: {
    details:
      'Set up an EXISTING abap2UI5 project for AI work - what `npm create abap2ui5-app -- '
      + '--agent-setup` does, executed from abap2UI5/app-template\'s own template.json '
      + '(`agentSetup`): adds AGENTS.md (a page about the project and the essentials of the '
      + 'app-building guide), docs/project.md, CLAUDE.md, the agent skills (the whole guide is one '
      + 'file among them: .claude/skills/build-an-app/references/building-apps.md), .mcp.json (this '
      + 'server), the .claude permission allowlist, the two gates (abaplint.jsonc with the framework '
      + 'pinned, abap2ui5lint.jsonc), the CI workflow that runs them and the scripts it calls. '
      + 'WRITES into the project directory, safely: a file the project has is never overwritten '
      + '(skipped and named); package.json and .gitignore are merged and only ever GAIN entries (a '
      + 'script, devDependency or pattern you have keeps its value, and each one kept on a different '
      + 'value is a warning); the configs follow the source folder .abapgit.xml names '
      + '(STARTING_FOLDER), and nothing is written into that folder, and never through a symbolic '
      + 'link (that file is skipped, the warning says why). Refused outright: the file system root, '
      + 'the home directory, this server\'s installation, the template checkout, the mirror cache and '
      + 'the workspace. Re-running changes nothing. Answers what was written, merged and skipped, '
      + 'the warnings and the next steps (npm install, npm run check). This is for a project that is '
      + 'already there - most abapGit repositories never started from the template; for a NEW '
      + 'project call scaffold_app, which hands back the whole template, app class included, for you '
      + 'to write.',
    arguments: {
      project_dir:
        'the project\'s root directory (where .abapgit.xml and .git are). Defaults to the server\'s '
        + 'working directory, which then has to look like a project (a .git, .abapgit.xml or '
        + 'package.json in it).',
      dry_run: 'decide everything and answer the same report, but write nothing (default false)',
    },
  },
  docs_search: {
    details:
      'Full-text search over the abap2UI5 documentation site (abap2ui5.github.io/docs), from its '
      + 'markdown sources in the local docs checkout — the cookbook chapters, setup and '
      + 'configuration, the advanced guides. Use it for the prose the other tools do not carry: how '
      + 'a feature is meant to be used, which cookbook chapter walks through it, what the setup for '
      + 'a stack looks like. Each hit names the page, the best-matching heading, a snippet, and the '
      + 'published URL pair — `url` (the rendered page for a human) and `markdown` (the raw page, '
      + 'the one to fetch). Terms are AND-ed - when no page has them all, `closest` names the pages '
      + 'that have the most; `matches` counts every page that matched, and `more` '
      + 'names the `offset` of the next page of hits. This searches the whole SITE; `app_guide` is '
      + 'the one self-contained build rulebook served chapter by chapter, and `api_reference` is the '
      + 'exact client API — reach for those first when the question is "how do I build" or "what can '
      + 'I call".',
    arguments: {
      query: 'keywords, e.g. "value help", "launchpad setup" or "custom control" — every term must match',
      limit: 'maximum pages to return (default 10, at most 50); `matches` counts every page that matched',
      offset: 'skip this many matching pages - the paging cursor a `more` hint names (default 0)',
    },
  },
  addons: {
    details:
      'Is there an ADDON for this? The catalogue of github.com/abap2UI5-addons - finished, '
      + 'installable building blocks and apps on top of abap2UI5 that the framework itself does not '
      + 'ship: popups (confirm, inform, select, input, file upload and download, value help - '
      + 'classes z2ui5_cl_popup_*), layout-management (user table layouts and variants), the '
      + 'classic-report model, range filters, custom controls, connectors, ready-made apps. Ask it '
      + 'BEFORE hand-building a dialog, a selection screen, a layout store or anything else that '
      + 'sounds like a reusable piece: calling one class beats writing and testing a view. Read live '
      + 'from the catalogue the addons site is built from (a checkout, else its read-only GitHub '
      + 'mirror). Without arguments: every addon, grouped, one line each - `useWhen` (when to reach '
      + 'for it) and `entryPoints` (the classes app code calls). `query`: the addons ranked against '
      + 'keywords - a match on any term counts, the more terms and the more specific the field (a '
      + 'class name, the title, `useWhen`) the higher; `matches` counts them, and `more` names the '
      + '`offset` to continue at. `repo`: one addon in full - the usage snippet, requirements, and '
      + '`install.order`: the abapGit repositories to pull, the framework first and every dependency '
      + '(`dependsOn`, resolved transitively) before what needs it - plus how to register it for '
      + 'abaplint in a project made from app-template (`npm run add-addon -- <repo>`). An addon is a '
      + 'dependency of the PROJECT and has to be installed on the system; the local sandbox of this '
      + 'server does not carry it, so say that you use one. This differs from `examples` (sample '
      + 'apps to read and imitate) and `capabilities` (whether a UI5 control can be expressed at '
      + 'all). An overview past one answer leaves the entry points out and says so '
      + '(`entryPointsCut`).',
    arguments: {
      query:
        'keywords for what you are about to build, e.g. "confirm before delete", "file upload", '
        + '"table layout variant" - any term may match, the best match comes first',
      repo:
        'one addon by its repository name, e.g. "popups" (or "abap2UI5-addons/popups") - answers '
        + 'its full facts; wins over `query`',
      limit: 'with `query`: maximum addons to return (default: every match that fits one answer)',
      offset: 'with `query`: skip this many matches - the paging cursor a `more` hint names (default 0)',
    },
  },
  pitfalls: {
    details:
      'The catalogues of defects a green CI does NOT catch, read live from the abap2UI5 checkout: '
      + '`abap` covers ABAP that has to survive a real SAP system (abapGit round trip and import, '
      + 'activation, extended check, downport/transpiler, runtime), `view` covers the view side '
      + '(names the 1.71 floor does not have, layout that only works on a newer release, views that '
      + 'fail to load rather than to render, CSP). Every entry is a defect that actually shipped. '
      + 'Read it before finishing a change — validate_view catches what a rule can decide, this is '
      + 'the rest. Paged by section, never cutting one: an answer stops at about 60,000 characters '
      + '(both catalogues whole are about twice that), and `more` names the `offset` to continue at.',
    arguments: {
      area: 'which catalogue (default: all)',
      query: 'optional keywords — returns only the matching sections, e.g. "icon" or "abapgit sidecar"',
      offset:
        'skip this many sections: an answer carries about 60,000 characters (both catalogues whole '
        + 'are twice that), and `more` names the offset the next page starts at (default 0)',
    },
  },
  scope_of: {
    details:
      'Authoritative in/out-of-scope verdict for UI5 control entities (exists since UI5 <= 1.71, '
      + 'not deprecated), read from the OpenUI5 source JSDoc. Needs an OpenUI5 checkout (OPENUI5_SRC '
      + 'or ../fork-openui5).',
    arguments: { entities: 'control entities, e.g. ["sap.m.Wizard", "sap.f.SidePanel"]' },
  },
  deploy_app: {
    details:
      'Deploy an abap2UI5 app: writes <class_name>.clas.abap (+ abapGit sidecar) into the dev '
      + 'sandbox - samples-controls\' src/zz_dev/, else the abap2UI5 checkout\'s node/zz_dev/, else '
      + '(no checkout at all, the default) the npm backend\'s ~/.abap2ui5-mcp/sandbox - and lints it '
      + '(the corpus\' abaplint config, or app-template\'s with the framework sources as the '
      + 'dependency: the lint a real project runs; on the npm backend the first lint installs its '
      + 'runtime, once). The class must implement z2ui5_if_app; ANY customer-namespace class name is '
      + 'accepted (zcl_my_app as much as z2ui5_cl_my_app), so an app of your own keeps the name it '
      + 'has in your repository. After deploying, run build_backend once (rebuilds the transpiled '
      + 'Node backend), then run_app to see it. Set lint:false to skip the lint (faster, not '
      + 'recommended). Pass `file` (the path of the class file) instead of `abap_source` when the '
      + 'class is on disk: it is read there, with the test include and the local classes '
      + '(.clas.locals_def.abap, .clas.locals_imp.abap, .clas.macros.abap) beside it.',
    arguments: {
      class_name:
        'lowercase ABAP class name starting z or y, <= 30 chars, e.g. zcl_my_app or '
        + 'z2ui5_cl_my_app; optional - left out, it is the class the source defines (its CLASS ... '
        + 'DEFINITION)',
      abap_source: 'full ABAP source of the class (CLASS ... DEFINITION + IMPLEMENTATION)',
      file:
        'instead of abap_source: the path of the class file, e.g. src/zcl_my_app.clas.abap '
        + '(absolute, or relative to the working directory or the workspace root) - read from disk, '
        + 'so the source is not sent - and the includes beside it (test and local classes, <name>.clas.*.abap) '
        + 'is taken as testclasses unless you pass them',
      description:
        'short class description (abapGit DESCRIPT; default "MCP dev app <class>" - unique per '
        + 'class, as abaplint identical_descriptions demands)',
      testclasses:
        'optional: the local test classes (the .clas.testclasses.abap include — `CLASS ltcl_... '
        + 'FOR TESTING`, typically with a local z2ui5_if_client double, see app_guide chapter 9). '
        + 'Written beside the class and run by run_unit_tests after the next build_backend. Omitting '
        + 'it on a redeploy removes a previous one.',
      lint: 'run abaplint after writing (default true)',
    },
  },
  lint_abap: {
    details:
      'abaplint a class - the app or any other - WITHOUT deploying it: the same lint deploy_app runs (app-template\'s rules, '
      + 'the framework sources resolved as the dependency, the project\'s @abaplint/cli), and the dev '
      + 'sandbox exactly as it was afterwards. Syntax errors, unknown methods and classes, types - '
      + 'what validate_view, which checks the view, does not look at. Use it while writing, before '
      + 'deploy_app: a class deploy_app writes stays in the sandbox even when its lint fails, and '
      + 'every build_backend then fails on it. A "not found" on abap2UI5 API that was removed '
      + 'carries `removed.replacement`. class_name is optional (the class the source defines). '
      + '`file` (a path) instead of `abap_source` reads the class - and the test and local includes beside it - '
      + 'from disk.',
    arguments: {
      abap_source: 'full ABAP source of the class (CLASS ... DEFINITION + IMPLEMENTATION)',
      file:
        'instead of abap_source: the path of the class file, e.g. src/zcl_my_app.clas.abap '
        + '(absolute, or relative to the working directory or the workspace root) - read from disk, '
        + 'so the source is not sent - and the includes beside it (test and local classes, <name>.clas.*.abap) '
        + 'is taken as testclasses unless you pass them',
      class_name: 'optional - left out, the class the source defines',
      testclasses: 'optional: the local test classes, linted with the class',
    },
  },
  deploy_folder: {
    details:
      'Deploy the ABAP objects of a FOLDER on this machine into the dev sandbox in one call - a '
      + 'project\'s src, or one package of it: classes with their includes and abapGit sidecars, '
      + 'interfaces, database tables and structures, data elements, domains, table types (abapGit file names '
      + '<name>.<clas|intf|tabl|dtel|doma|ttyp>[.<include>].<abap|xml>). Use it when the app needs more than '
      + 'its own class - helper classes, an interface, a table it reads, test classes beside it; '
      + 'deploy_app takes one app class. All or nothing: every name has to be a customer-namespace '
      + 'name that is not one of the framework\'s own, or nothing is written. Symbolic links, '
      + 'node_modules and dot folders are skipped; at most 300 objects. A redeployed object replaces '
      + 'its earlier files. Then lints the deployed objects (as deploy_app does) and names the apps '
      + 'found (classes implementing z2ui5_if_app). Next: build_backend once, then run_app / '
      + 'interact_app and run_unit_tests. remove_app removes an object again.',
    arguments: {
      path: 'the folder, absolute or relative to the directory the server runs in, e.g. src or src/lift',
      lint: 'run abaplint after writing (default true)',
    },
  },
  read_app: {
    details:
      'Read back the source of a DEPLOYED dev app exactly as it sits in the dev sandbox — the file '
      + 'run_app\'s backend was (or will be) built from — plus staleness: `staleInBackend: true` '
      + 'means the class is not in the built backend as it is now, so run_app still boots the OLDER code until '
      + 'the next build_backend. Use it to check what is actually deployed before blaming an edit '
      + 'that never arrived; deploy_app writes, remove_app lists and deletes. A long class comes in '
      + 'pages of whole lines: `lines` says which, `next` names the `from_line` to call again with, '
      + 'and a `from_line` past the end answers the last line with `pastEnd`.',
    arguments: {
      class_name: 'the deployed dev app class, e.g. zcl_my_app (remove_app without arguments lists them)',
      from_line:
        'optional: the first line to return (1-based) - a long class comes in pages, each answer '
        + 'names the next from_line',
    },
  },
  validate_view: {
    details:
      'Fast static validation via abap2UI5-linter, BEFORE the build/run loop: reconstructs the '
      + 'view from the z2ui5_cl_ui5_view_builder calls (or takes raw view XML), runs the UI5 '
      + 'property gate (@since floor, deprecation) and renders it headless with a typed mock model. '
      + 'Seconds instead of a build+boot — use it after writing ABAP, then deploy_app once it is '
      + 'clean. Each finding carries severity (error = the app breaks, warning = not necessarily on '
      + 'your target UI5, hint = advisory), a message and the line/column in the source you passed '
      + 'in, listed most severe first (source order within a severity); `counts` has every finding, '
      + 'and past one answer\'s room the list keeps its head and `findingsCut` says how many were '
      + 'left out. ok is false while any error or warning is left (hints are advisory). Each rule '
      + 'that fired also comes back explained under `rules` (pass explain:true for the full '
      + 'paragraph; past half an answer the explanations of the most severe findings are kept and '
      + '`rulesCut` names how many were left out), so a finding never needs a web search. The '
      + 'checked project\'s abap2ui5lint.jsonc (rule overrides, allow list, UI5 floor) is honoured; '
      + 'explicit arguments win. Pair it with screenshot_view, which photographs the same '
      + 'reconstructed view: this says whether the view is legal, that says what it looks like. '
      + '`file` (a path) instead of `abap_source` / `xml` reads the source from disk; the '
      + 'abap2ui5lint.jsonc above that file then judges it (`configFrom: file`).',
    arguments: {
      abap_source: 'ABAP class source building its view with z2ui5_cl_ui5_view_builder',
      file:
        'instead of abap_source or xml: the path of a .abap class file or a .xml view (absolute, '
        + 'or relative to the working directory or the workspace root) - read from disk, so the '
        + 'source is not sent - and its folder is where the project\'s abap2ui5lint.jsonc is looked '
        + 'for first',
      xml: 'alternatively: raw view/fragment XML',
      project_dir:
        'the project this source belongs to — its abap2ui5lint.jsonc (searched upwards from here) '
        + 'supplies the rule overrides, allow list and UI5 floor, so a finding matches what that '
        + 'project\'s own CI says. Left out, it is the client\'s workspace root when the client offers '
        + 'MCP roots (the first root holding an abap2ui5lint.jsonc, else the first root - its config '
        + 'or none); without roots the working directory, then the samples-controls corpus. The '
        + 'answer names the file (`config`) and what chose it (`configFrom`: project_dir, roots, cwd '
        + 'or corpus).',
      min_ui5: 'UI5 floor for the property gate (default 1.71)',
      allow: 'accepted deviations, e.g. ["sap.m.GenericTile.systemInfo"]',
      render: 'run the headless render gate (default true)',
      explain:
        'add the full explanation of every rule that fired — why the defect matters and what the '
        + 'fix looks like (default false; the one-line summary of each rule is always included)',
    },
  },
  fix_view: {
    details:
      'Apply the linter\'s MECHANICAL fixes to a source and get the corrected source back — nothing '
      + 'is written anywhere, you decide where it goes. Takes abap_source or xml exactly like '
      + 'validate_view (whose findings mark what this can clear with `fixable: true`): runs the '
      + 'property-gate findings, applies the fixes they carry (an obsolete client call renamed, a '
      + 'bare ABAP boolean moved onto the boolean parameter, a missing namespace declared), repeats '
      + 'until nothing more applies, and reports which findings were fixed and which remain — a '
      + 'remaining finding needs a decision a mechanical fix cannot make. The corrected `source` '
      + 'always comes whole; past one answer\'s room the two lists keep their head and `fixedCut` / '
      + '`remainingCut` say how many were left out. The checked project\'s abap2ui5lint.jsonc is '
      + 'honoured the same way validate_view honours it. With `file` (a path) the source is read '
      + 'from disk, and `write: true` puts the corrected source back into that file - the answer '
      + 'then names it under `written` and leaves `source` out.',
    arguments: {
      abap_source: 'ABAP class source building its view with z2ui5_cl_ui5_view_builder',
      file:
        'instead of abap_source or xml: the path of a .abap class file or a .xml view (absolute, '
        + 'or relative to the working directory or the workspace root) - read from disk, so the '
        + 'source is not sent',
      xml: 'alternatively: raw view/fragment XML',
      project_dir:
        'the project this source belongs to — its abap2ui5lint.jsonc (searched upwards from here) '
        + 'supplies the rule overrides, allow list and UI5 floor. Left out: the client\'s workspace '
        + 'root (MCP roots), else the working directory, then the samples-controls corpus - as in '
        + 'validate_view.',
      min_ui5: 'UI5 floor for the property gate (default 1.71)',
      allow: 'accepted deviations, e.g. ["sap.m.GenericTile.systemInfo"]',
      write:
        'with file: write the corrected source back into that file when a fix applied (default '
        + 'false: nothing is written)',
    },
  },
  screenshot_view: {
    details:
      'LOOK at the view your ABAP builds, in seconds and without a system, a build or a backend. '
      + 'The view is reconstructed from the z2ui5_cl_ui5_view_builder calls (or taken as raw XML), '
      + 'seeded with a model derived from the class\'s own TYPES/DATA, rendered against the local '
      + 'OpenUI5 runtime and returned as an IMAGE. Use it while writing the view — beside '
      + 'validate_view, which says whether the view is legal; this says what it looks like, which is '
      + 'the half no finding can tell you (a control in the wrong aggregation, a layout that '
      + 'collapses, a table that is empty). Ask for several viewports at once (`sizes`) — one '
      + 'browser session renders them all, so a phone/desktop pair costs barely more than one '
      + 'picture. What it cannot show: anything that only exists at runtime — rows a SELECT would '
      + 'fetch (pass `model` for preview data), and whatever an event does. run_app is the expensive '
      + 'tool that shows those, after a build. A picture is full-page; one over 8000 px a side, or '
      + 'past the answer\'s 8 MB image budget, is not attached and its `views` entry says why under '
      + '`notAttached`. `file` (a path) instead of `abap_source` / `xml` photographs the source on '
      + 'disk.',
    arguments: {
      abap_source: 'ABAP class source building its view with z2ui5_cl_ui5_view_builder',
      file:
        'instead of abap_source or xml: the path of a .abap class file or a .xml view (absolute, '
        + 'or relative to the working directory or the workspace root) - read from disk, so the '
        + 'source is not sent',
      xml: 'alternatively: raw view/fragment XML',
      sizes: 'viewports as WIDTHxHEIGHT, e.g. ["390x844", "1280x900"] (default one 1280x900)',
      theme: 'UI5 theme, e.g. sap_horizon (default) or sap_horizon_dark',
      model:
        'preview data merged over the derived model — the way to photograph a list with rows in '
        + 'it, e.g. { "T_ITEMS": [{ "TEXT": "first" }, { "TEXT": "second" }] }',
    },
  },
  build_backend: {
    details:
      'Rebuild the transpiled Node backend so run_app and run_unit_tests pick up deployed/edited '
      + 'ABAP. Without an abap2UI5 checkout (the default on a fresh machine) mode auto is npm: the '
      + 'framework comes transpiled in the npm package @abap2ui5/node-runtime, installed once per '
      + 'release into ~/.abap2ui5-mcp (the registry\'s latest, or the release '
      + 'A2UI5_MCP_RUNTIME_VERSION pins; a minute the first time), and only the deployed apps are '
      + 'transpiled against it - seconds; no clone, no framework devDependencies. With a checkout '
      + '(A2UI5_HOME or a sibling) auto is incremental when a prior build exists (only the dev '
      + 'sandbox re-copied and re-transpiled, ~1-2 min) and otherwise prebuilt, followed in the same '
      + 'call by that incremental build of the deployed apps. mode prebuilt (alone: the framework, '
      + 'no dev app) downloads the backend the framework\'s release workflow built '
      + '(backend-<version>.tar.gz) into the checkout, and clones the release into the workspace '
      + 'first when there is none - the explicit way to a framework clone (refused under '
      + 'A2UI5_MCP_BACKEND=npm, which keeps the package the backend: prebuilt, transpile and full '
      + 'would build nothing it serves). mode npm builds on the package explicitly (refused while a '
      + 'framework checkout is the backend in use - A2UI5_MCP_BACKEND=npm puts the package first '
      + 'beside one). mode transpile runs the framework\'s own build in its checkout (npm run '
      + 'downport + auto_transpile, a few minutes, cloning the same way) - what auto falls back to '
      + 'when the release carries no asset yet. mode full runs the complete e2e-build (tens of '
      + 'minutes, needs samples-controls). A failed download or install is reported, never silently '
      + 'turned into a tens-of-minutes full build; a construct the transpiler rejects fails with its '
      + 'message (simplify the ABAP). Stops a running backend first - unless nothing changed since '
      + 'the last build (the same sandbox bytes against the same release, transpiler and '
      + 'open-abap-core, or on a checkout the same node/downport and config): then nothing is '
      + 'transpiled, the backend and the app tools\' sessions on it stay as they are, and the answer '
      + 'carries `unchanged: true`. Only one build runs at a time: a second call with the same '
      + 'effective mode joins the in-flight build and returns its result - or, when the sandbox '
      + 'changed after that build read it, waits for it and builds again; a call with a different '
      + 'mode fails fast with "build in progress" — retry when the running build has finished (a '
      + 'full build is never silently downgraded to an incremental result, and vice versa). Long '
      + 'builds emit MCP progress notifications (at most one per second, carrying the latest build '
      + 'output line) when the call includes a progressToken; a client\'s cancel '
      + '(notifications/cancelled) stops the build and kills its child processes. The answer carries '
      + 'the last lines of the output (build_log reads all of it) and, after an explicit prebuilt or '
      + 'transpile, `devAppsNotBuilt` naming the deployed apps that build left out.',
    arguments: { mode: 'default auto' },
  },
  build_log: {
    details:
      'Read the full output of the LAST build_backend run — the tool result itself carries only a '
      + 'short tail, so this is how to see the error that tail cut off without paying another build. '
      + 'Returns the requested line slice plus when the build ran, its mode and how it ended (exit '
      + 'code, timeout, cancellation). Without `offset` the last `tail` lines come back; with it, '
      + '`tail` lines from that line on (`start` and `totalLines` in the answer are the paging '
      + 'cursor; lines that do not fit one answer are left out and `cut` names the call that reads '
      + 'them, and a line longer than 4000 characters is shown shortened). The log survives a server '
      + 'restart. Nothing to read until a build has run.',
    arguments: {
      tail: 'how many lines (default 100, max 2000)',
      offset: '0-based line to start from; leave out to get the LAST `tail` lines',
    },
  },
  run_app: {
    details:
      'Boot an app class headless in Chromium against the local backend (?app_start=<class>) and '
      + 'LOOK at it: returns booted/ok, real page errors + failed backend calls (benign UI5 noise '
      + 'filtered; a repeated one listed once with its count, at most 20 distinct - `errorsCut` '
      + 'counts the rest; UI5 itself not loading - the CDN out of reach - is an error that says so, '
      + 'a theme or library that did not load a `ui5` note), and a full-page screenshot as an image '
      + '(a page taller than 4096 px is pictured to that height, `screenshotCut` says so; the PNG is '
      + 'also saved and its path is `screenshot`, or `screenshotNotSaved` says why not). The RUNNING '
      + 'app, so it is the only tool that sees what the ABAP does — the data a SELECT fetched, what '
      + 'an event changes — and it needs a build_backend first: a class no build has seen is refused '
      + 'with what to run, one deployed again since the build runs its OLDER code and `staleBuild` '
      + 'says so. To look at the view alone while '
      + 'writing it, screenshot_view answers in seconds with no build at all. Also works for the '
      + 'existing ports and z2ui5_cl_smpc_app_overview. `size` boots it in another window '
      + '("390x844": a phone), `save_to` writes the picture into a folder you name as well. A UI5 '
      + 'module that answered 404 (a control name the release does not have - the page shows an '
      + 'error dialog where the app should be) makes `ok` false with the module named. '
      + '`ui5` boots it on another OpenUI5 release from the CDN: "oldest" (the newest patch of 1.71, '
      + 'the oldest release abap2UI5 supports - the CDN keeps only the newest patches), "newest", a '
      + 'release such as "1.120.30", or "both" (oldest and newest: `runs` and two pictures). '
      + '`ui5Version` is the release that ran. It cannot show a system: OpenUI5, not SAPUI5 (no '
      + 'sap.ushell, sap.suite), not its patch level, not its theme. `a11y: true` checks the rendered '
      + 'app after the picture, on the control tree: an input-like control no Label refers to, an '
      + 'icon-only Button without tooltip, text below 4.5:1 where the APP styled it (a custom style '
      + 'class; the theme\'s own contrast is counted, not listed), a control Tab never reaches - each '
      + 'finding names the control, its id and binding and the fix, and makes `ok` false. Not an '
      + 'audit: what a screen reader says, reading order and focus in popups are not checked.',
    arguments: {
      class_name: 'the app class to start, e.g. zcl_my_app, z2ui5_cl_my_app or z2ui5_cl_smpc_app_005',
      ui5: 'oldest (the newest 1.71 patch), newest, both (two runs, two pictures) or a release such as "1.120.30"; left out, the page loads the newest',
      a11y: 'true: check labels, names, contrast of app-styled text and Tab reach on the rendered app (default false)',
      params:
        'optional start parameters the app reads with client->get_start_param( ), as a real launch '
        + 'URL carries them beside app_start - e.g. { "source": "demo" } starts '
        + '?app_start=<class>&source=demo (names: letters, digits, _ - .; values: string, number or '
        + 'boolean; at most 20; never app_start)',
      timeout_ms: 'boot timeout in ms (default 60000, between 5000 and 600000)',
      size: 'the browser window as WIDTHxHEIGHT, e.g. "390x844" for a phone (default 1280x800)',
      save_to:
        'a folder to write the picture(s) into as well - the project, a place the person can open; '
        + 'created when missing, the answer lists the files under `saved`',
    },
  },
  interact_app: {
    details:
      'Boot an app class headless like run_app, then DRIVE it: a short script of actions — click a '
      + 'control (by its builder `id`, a CSS `selector` or its exact visible `text`), fill an input '
      + '(`value`; the field is committed with Tab so the change event and its roundtrip fire), '
      + 'press a key, wait, DRAG (mouse down, move, up - a canvas, a splitter, a sortable list: to '
      + 'another element or by dx/dy pixels, from x/y inside the element), SCREENSHOT (a picture '
      + 'after that step, of the page or the element; at most 5), READ a DOM attribute or property '
      + 'into the answer (the src of an iframe, a value, innerText) and SAVE the resource an element '
      + 'points at to disk (an iframe\'s PDF, an img, a link - data:, blob: and backend URLs alike) — '
      + 'performed in order against the running app, then the roundtrips settle and the result is '
      + 'photographed. A DOWNLOAD the app offers (cs_event-download_b64_file) is written to disk '
      + 'too: `files` lists the paths, to check with ordinary tools (pdftotext, a parser). '
      + '`keep_open: true` keeps the browser: the answer carries `browser_session`, and the next '
      + 'call passes it (instead of class_name) to go on from that screen - no new boot, no 30-step '
      + 'ceiling over a long flow; `close: true` ends it. This is the only tool that reaches the '
      + 'EVENT branch of `main( )` without a system: what a button does, what an input changes, '
      + 'whether a popup opens. Returns run_app\'s report plus one entry per action (performed, or '
      + 'why not — the first failing action stops the script, `notPerformed` counts the steps after '
      + 'it, and the picture is still taken) and the screenshot as an image. `size` ("390x844") '
      + 'boots it in a window of that size - or resizes a kept one - and `save_to` writes the '
      + 'pictures into a folder you name as well. Needs a build_backend first; run_app boots and '
      + 'looks, this one boots, acts and looks.',
    arguments: {
      class_name: 'the app class to start, e.g. zcl_my_app - or leave it out and pass browser_session',
      params:
        'optional start parameters the app reads with client->get_start_param( ), as a real launch '
        + 'URL carries them beside app_start - e.g. { "source": "demo" } starts '
        + '?app_start=<class>&source=demo (names: letters, digits, _ - .; values: string, number or '
        + 'boolean; at most 20; never app_start)',
      actions:
        'the script, at most 30 steps per call: { action: click | fill | press | wait | drag | '
        + 'screenshot | read | save, id? | selector? | text?, value? (fill), key? (press, e.g. '
        + 'Enter), ms? (wait, <= 10000), commit? (fill: false leaves the field focused), to_id? | '
        + 'to_selector? | to_text? | dx?, dy? (drag: where to), x?, y? (drag: start point inside the '
        + 'element, default its centre), steps? (drag: mouse moves, default 10), attribute? | '
        + 'property? (read; save: the attribute holding the URL, default src/href/data), name? '
        + '(save: a file name) }',
      'actions[].id':
        'the control id the builder wrote (`a( n = `id` v = `save` )`) — matched as is or as the '
        + 'UI5 view-prefixed `--save`',
      'actions[].selector': 'a CSS selector, when there is no id',
      'actions[].text': 'the exact visible text, e.g. a button label',
      'actions[].value': 'fill: the text to enter ("" clears)',
      'actions[].key': 'press: a Playwright key name (Enter, Tab, Escape, ArrowDown, ...)',
      'actions[].ms': 'wait: milliseconds (default 500, max 10000); with a locator instead: wait until it is visible',
      'actions[].commit': 'fill: press Tab afterwards so the change event fires (default true)',
      'actions[].to_id': 'drag: the control id to drop on',
      'actions[].to_selector': 'drag: a CSS selector of the element to drop on',
      'actions[].to_text': 'drag: the exact visible text of the element to drop on',
      'actions[].dx': 'drag: pixels to move right (negative: left), instead of a to_* target',
      'actions[].dy': 'drag: pixels to move down (negative: up)',
      'actions[].x': 'drag: where in the element the drag starts, pixels from its left edge (default its centre)',
      'actions[].y': 'drag: pixels from its top edge (default its centre)',
      'actions[].steps': 'drag: intermediate mouse moves (default 10, max 100)',
      'actions[].attribute':
        'read: the DOM attribute to answer, e.g. "src"; save: the attribute that holds the URL '
        + '(default src, href, data)',
      'actions[].property': 'read: the DOM property to answer, e.g. "value", "checked", "innerText", "naturalWidth"',
      'actions[].name':
        'save: the file name to write (letters, digits, _ - .; the extension follows the content '
        + 'type when left out)',
      keep_open:
        'keep the browser open after the script: the answer carries `browser_session` for the next '
        + 'call (at most 3 open, closed after 15 min idle and by every backend stop)',
      browser_session:
        'go on in the browser a keep_open call left open (its `browser_session`), instead of '
        + 'booting class_name; the session stays open until close: true',
      close: 'with browser_session: close it after the actions (or at once, without actions)',
      timeout_ms: 'boot timeout in ms (default 60000, between 5000 and 600000)',
      action_timeout_ms: 'per-action timeout in ms (default 10000, between 500 and 120000)',
      size:
        'the browser window as WIDTHxHEIGHT, e.g. "390x844" for a phone (default 1280x800); with '
        + 'browser_session the kept browser is resized',
      save_to:
        'a folder to write the picture(s) into as well - the project, a place the person can open; '
        + 'created when missing, the answer lists the files under `saved`',
    },
  },
  app_list: {
    details:
      'The app classes the built backend can start with app_start: the deployed dev apps (source '
      + '"dev") and the framework\'s own (its z2ui5_cl_pop_* popups, the startup app; source '
      + '"framework"), read from the transpiled output - an app deployed after the last '
      + 'build_backend is not in it yet. Optional `filter`: a substring of the class name. Needs a '
      + 'build_backend first; starts nothing.',
    arguments: { filter: 'substring of the class name, case-insensitive (e.g. "smp_app_00")' },
  },
  app_start: {
    details:
      'Start an app class on the local backend and get its screen as an AGENT SNAPSHOT (v1): the '
      + 'fields you can fill (id, model path, label, kind, current value, editable, choice values), '
      + 'the actions you can fire (the event name and arguments of each button/link/row/value-help '
      + 'wire), the tables (columns, the first rows, selection), the messages (toast, message box, '
      + 'MessageStrip, field value states) and some static text - read from the real abap2UI5 JSON '
      + 'protocol, no browser, no CSS selector, no screenshot. Continue with app_act using the '
      + 'snapshot\'s `session`. Optional `values` are applied as pending edits right after the start. '
      + 'A class deployed again since the last build starts with its older code - said beside the snapshot. '
      + 'The cheap way to operate an app: interact_app clicks and photographs it in Chromium; this '
      + 'speaks the wire protocol the frontend speaks. In a chat host that renders MCP Apps the '
      + 'screen is also shown to the user, who can operate it - what they do arrives as app_act '
      + 'calls, so re-read the session if it moved on. A snapshot past one answer (about 60,000 '
      + 'characters) is fitted: values over 2000 characters are cut and read-only in that answer, '
      + 'then its largest table shows fewer rows (`truncated`; `rowCount` counts them all, and '
      + 'app_act still reaches a cell of a row not shown), and a text after the snapshot says what '
      + 'was cut. Needs a build_backend first (the backend is started like run_app starts it).',
    arguments: {
      app: 'the app class to start, e.g. z2ui5_cl_smp_app_009 or zcl_my_app (app_list names the built ones)',
      params:
        'optional start parameters the app reads with client->get_start_param( ), as a real launch '
        + 'URL carries them beside app_start - e.g. { "source": "demo" } starts '
        + '?app_start=<class>&source=demo (names: letters, digits, _ - .; values: string, number or '
        + 'boolean; at most 20; never app_start)',
      values:
        'optional { "<field id, model path or name>": value } kept as pending edits (sent with the '
        + 'next app_act event)',
      max_rows: 'table rows per table in the snapshot (default 20, max 200)',
      format:
        'optional: "adaptive-card" adds the screen as an Adaptive Card 1.5 (an embedded resource, '
        + 'application/vnd.microsoft.card.adaptive) after the snapshot - for hosts that render cards '
        + '(Copilot, Teams); default "snapshot" (or the server\'s A2UI5_MCP_APP_FORMAT)',
    },
  },
  app_describe: {
    details:
      'The current agent snapshot of a running app session (see app_start) - answered from the '
      + 'last response this server kept, no roundtrip, so it is free. Pending edits (values sent '
      + 'without an event) show as the fields\' values and are listed under `pending`. Fitted to one '
      + 'answer like app_start\'s. It is also the resync after an app_act whose event was sent but '
      + 'whose answer never arrived (a timeout, a cancel): the event may have run, and the session '
      + 'takes no further event until app_describe (or a fresh app_start).',
    arguments: {
      session: 'the `session` of the last snapshot (the draft id to continue with)',
      max_rows: 'table rows per table (default: what app_start used)',
      format:
        'optional: "adaptive-card" adds the screen as an Adaptive Card 1.5 (an embedded resource, '
        + 'application/vnd.microsoft.card.adaptive) after the snapshot - for hosts that render cards '
        + '(Copilot, Teams); default "snapshot" (or the server\'s A2UI5_MCP_APP_FORMAT)',
    },
  },
  app_act: {
    details:
      'Operate a running app session semantically: fill fields and fire an event, then get the new '
      + 'agent snapshot. `values` { "<field id | model path | name>": value } (table cells as '
      + '"<table path or id>/<row>/<COLUMN>", e.g. "/T_TAB/2/SELKZ" to select a row) go out as the '
      + 'model delta of the roundtrip; `event` is an action\'s event name or its id ("a3"); `row` '
      + '(0-based) fills the row-dependent arguments of a row action ("$row:FIELD", "$source:text", '
      + 'and the row-valued event parameters such as '
      + '${$parameters>/listItem}.getBindingContext()...); on a SelectDialog/TableSelectDialog the '
      + '`confirm` action is the pick: `row` selects that row as a click does (its selectionField, '
      + 'sent as the model delta) and fills selectedItem/selectedContexts arguments from it; `args` '
      + '(positional, null = let the client fill it) supplies arguments the browser would compute '
      + '("$expr:...", "$parameters:...", a message box\'s "$action"). Without `event` the values '
      + 'stay pending, as typing does in the browser. Strict: an event that is not among the '
      + 'snapshot\'s actions, a field that is not on the screen or not editable, a choice outside its '
      + 'values is refused - the error names what is allowed - and nothing is sent. "@CLOSE_POPUP" / '
      + '"@CLOSE_POPOVER" actions close the dialog locally, as the browser does without a roundtrip. '
      + 'The new snapshot is fitted to one answer like app_start\'s.',
    arguments: {
      session: 'the `session` of the last snapshot',
      values: '{ "<field id, model path or name>": value, "<table path>/<row>/<COLUMN>": value }',
      event: 'the action to fire: its event name (e.g. "SAVE") or its id ("a3")',
      args: 'event arguments, positional to the action\'s `args`; null where the client fills the value in',
      row:
        'for a row action: the row index (0-based) in its table - for a selection dialog\'s '
        + 'confirm, the row to pick',
      max_rows: 'table rows per table in the answer (default: what app_start used)',
      format:
        'optional: "adaptive-card" adds the screen as an Adaptive Card 1.5 (an embedded resource, '
        + 'application/vnd.microsoft.card.adaptive) after the snapshot - for hosts that render cards '
        + '(Copilot, Teams); default "snapshot" (or the server\'s A2UI5_MCP_APP_FORMAT)',
    },
  },
  call_handler: {
    details:
      'Send one HTTP request to a deployed HTTP handler - a class implementing if_http_extension, '
      + 'what a system serves through a service node in SICF: a REST endpoint, a webhook, the door a '
      + 'device or a middleware polls - and get the answer: { status, content_type, headers, body, bytes, '
      + 'truncated } - `headers` the ones the handler set (a redirect is answered with its location, not '
      + 'followed), a binary body as base64 with `encoding`, its first bytes only. A handler that raises '
      + 'answers 500 with the exception\'s class and text. The npm backend runs every deployed handler class at /__a2ui5/icf/<CLASS>, '
      + 'nothing to configure; get_form_field reads `query` and the form fields of the body, '
      + 'set_status and set_cdata come back as status and body. For screens use app_start / app_act '
      + '(the app protocol) or run_app (Chromium); this is for the classes that are no app. Needs '
      + 'deploy_app or deploy_folder, then build_backend; starts the backend when it is not running. '
      + 'The npm backend only (not a framework checkout\'s).',
    arguments: {
      class: 'the handler class, e.g. "zcl_my_endpoint" - it must implement if_http_extension',
      method: 'default GET',
      path:
        'optional: the path after the class, e.g. "orders/42" (what ~path_info would be); no ? - '
        + 'parameters go into `query`',
      query: 'optional: the query parameters - an object ({"lift": "L1"}) or a query string ("lift=L1&status=IDLE")',
      body: 'optional: the request body (refused with GET, the default, and HEAD) - a string is sent as is, anything else as JSON',
      content_type: 'optional: the body\'s content type; default text/plain for a string, application/json otherwise',
    },
  },
  run_unit_tests: {
    details:
      'Run the ABAP Unit tests in the transpiled backend — the local test classes deployed with an '
      + 'app (deploy_app `testclasses`, built by build_backend) — and get ASSERTIONS instead of a '
      + 'picture: which test methods ran, which the framework skips, and every failure with its '
      + 'error. A failing test does not stop the run: each method gets its own `status` in `tests` '
      + '(passed, failed, skipped), `failures` lists every failure (`fixture` when a class_setup, '
      + 'constructor or setup threw before the method ran; `line` and `file`: the line of the test '
      + 'include the failing statement - for an assertion, the cl_abap_unit_assert call - starts on, '
      + 'where the build carries source maps), `failed` is the first of them, and `tests` keeps '
      + 'every failing method but that first one out (they are in `failures`). With `class_name` '
      + 'only that object\'s test classes run (the generated runner is filtered on it), with `method` '
      + 'beside it only that test method; without it every deployed app\'s tests run on the npm '
      + 'backend, and on a framework checkout every test of the transpiled tree, the framework\'s own '
      + 'included, which takes minutes. A test that passes here passes on the system too, short of '
      + 'what the open-abap runtime cannot model (see pitfalls, area abap). A run too long to list '
      + 'in one answer counts its tests per object (`testsPerObject`, the skipped ones still listed) '
      + 'instead of naming each, and past that keeps the failures that fit (`failuresCut` counts the '
      + 'rest) - class_name narrows it. Needs a build_backend after the deploy that carried the '
      + 'tests.',
    arguments: {
      class_name:
        'the app class whose test classes to run, e.g. zcl_my_app; leave it out (or null) for '
        + 'every deployed app\'s tests - on a framework checkout the whole tree, minutes. An empty '
        + 'string is refused, not read as "all"',
      class_names:
        'several classes in one run (the deployed apps of a project, say); null is the same as '
        + 'leaving it out, an empty list is refused',
      method:
        'with class_name: run only this test method, e.g. "test_save" - or "ltcl_app->test_save" '
        + 'when two local test classes have a method of that name',
    },
  },
  verify_app: {
    details:
      'The whole loop in ONE call, stopping at the first stage that fails: validate (the linter\'s '
      + 'gates over the source, seconds), deploy (write the class and its test include into the '
      + 'sandbox, abaplint it), build (build_backend mode auto - incremental after the first time), '
      + 'unit (run_unit_tests for the class, when test classes were given) and boot (run_app: the '
      + 'running app, its errors and a screenshot). Returns every stage\'s result under `stages`, '
      + '`ok`, and `stoppedAt` naming the stage that failed (the call is then an error result, '
      + 'isError) - so one call answers "is this app right", and the stage that says no is the one '
      + 'to read. The single tools stay for iterating on one stage; this is for the end of an '
      + 'iteration and for a first look at somebody else\'s class. `file` (the path of the class '
      + 'file) instead of `abap_source` reads the class and the test and local includes beside it from disk - '
      + 'what is verified is what is in the file.',
    arguments: {
      ui5: 'the boot stage on another UI5 release - oldest, newest, both or a release, as run_app takes it',
      a11y: 'true: the boot stage also checks accessibility, as run_app does - a finding fails the stage',
      class_name: 'lowercase ABAP class name, e.g. zcl_my_app; optional - left out, it is the class the source defines',
      abap_source: 'full ABAP source of the class',
      file:
        'instead of abap_source: the path of the class file, e.g. src/zcl_my_app.clas.abap '
        + '(absolute, or relative to the working directory or the workspace root) - read from disk, '
        + 'so the source is not sent - and the includes beside it (test and local classes, <name>.clas.*.abap) '
        + 'is taken as testclasses unless you pass them',
      testclasses: 'optional: the local test classes (see deploy_app)',
      description:
        'short class description (abapGit DESCRIPT; default "MCP dev app <class>" - unique per '
        + 'class, as abaplint identical_descriptions demands)',
      boot: 'run the boot stage (default true; false stops after the unit tests, or after the build)',
      params: 'optional start parameters for the boot stage, as run_app takes them - e.g. { "source": "demo" }',
      render: 'validate with the render gate (default: what the project config says)',
      project_dir:
        'the project whose abap2ui5lint.jsonc validate judges by (as in validate_view: left out, '
        + 'the client\'s workspace root, else the working directory)',
      timeout_ms: 'boot timeout in ms (default 60000, between 5000 and 600000)',
    },
  },
  verify_project: {
    details:
      'verify_app for a FOLDER - a project is several classes, a table, test includes and its own '
      + 'abaplint.jsonc, not one class as source text. One call, stopping at the first stage that '
      + 'fails: deploy (deploy_folder: every object of the folder, and its BSP served), lint (with '
      + 'the PROJECT\'s abaplint.jsonc - found in the folder or above it, up to the repository root - '
      + 'retargeted at the sandbox with the framework as the dependency; app-template\'s rules when '
      + 'the project has none), build (build_backend auto), unit (run_unit_tests for every class of '
      + 'the folder with a .clas.testclasses.abap) and boot (run_app of class_name - or of the '
      + 'folder\'s one app). Returns every stage under `stages`, `ok` and `stoppedAt` (then isError) '
      + '- the gate a repository\'s own `npm run check` would be, without leaving the server.',
    arguments: {
      ui5: 'the boot stage on another UI5 release - oldest, newest, both or a release, as run_app takes it',
      a11y: 'true: the boot stage also checks accessibility, as run_app does - a finding fails the stage',
      path: 'the folder, absolute or relative to the directory the server runs in, e.g. src',
      class_name: 'the app to boot; optional when the folder holds exactly one class implementing z2ui5_if_app',
      boot: 'run the boot stage (default true)',
      lint: 'run the lint stage (default true)',
      project_dir:
        'where to look for the project\'s abaplint.jsonc (default: the folder, then its parents up '
        + 'to the repository root)',
      params: 'optional start parameters for the boot stage, as run_app takes them',
      timeout_ms: 'boot timeout in ms (default 60000, between 5000 and 600000)',
    },
  },
  build_static: {
    details:
      'Build a project FOLDER as a STATIC SITE that runs the app without any server - for GitHub '
      + 'Pages or any static host: the framework and the folder\'s classes are transpiled to '
      + 'JavaScript (the npm backend\'s build, one runtime), bundled for the browser with esbuild, '
      + 'and written to `out` with the page, the database\'s wasm (sql.js) and the files of the '
      + 'folder\'s BSPs. The whole ABAP backend then runs in the visitor\'s tab and starts class_name '
      + '(another class by ?app_start=). What a hand-made build trips over is built in: Node\'s zlib '
      + '(cl_abap_gzip) and crypto stand-ins, the frontend\'s ?z2ui5-bundle scripts answered in the '
      + 'tab, the endpoint with or without the trailing slash of a project page, the BSP paths '
      + 'pointed at the site\'s own files. `out` must be new, empty or an earlier build_static\'s '
      + 'folder; the first call installs esbuild and the stand-ins once into the workspace (a '
      + 'minute). The page loads UI5 from the CDN - pass `ui5` (e.g. "1.136.11") to freeze the '
      + 'release; the default is the one the backend names, the newest. `self_contained: true` puts '
      + 'UI5 into the site instead (the folder resources/): the site is run once in the headless '
      + 'browser against the CDN, every UI5 file it asks for is kept, the libraries the project\'s '
      + 'views name are loaded on top, and a second boot with every other host refused proves it - '
      + 'for a host that allows no CDN: an intranet, or a page under a content security policy such '
      + 'as a Claude artifact, where the app then runs in the chat. It adds some 10 MB and needs '
      + 'Chromium and the CDN at build time; `ui5.missing` names a file the proof still asked for. '
      + 'Data lives in the tab: a reload starts from the tables\' initial content. Then: commit `out` '
      + 'to the branch GitHub Pages serves, or open it through any static server (not file://). A '
      + 'rebuild is cheap: the collected UI5 is kept under <workspace>/static-ui5 by what decides it '
      + '(the release - or, with none named, the runtime, renewed daily - `libs`, `languages` and the '
      + 'sap.* namespaces the sources name), so another build copies it and a rebuild into the same '
      + '`out` keeps it in place (`ui5.cached`: kept, true or false). `changes` ({ since, changed, '
      + 'added, removed }; null for a first build into the folder) names the files that differ from '
      + 'the build before - what a published copy of the site needs again.',
    arguments: {
      path: 'the project folder, absolute or relative to the directory the server runs in, e.g. src',
      class_name: 'the app the page starts; optional when the folder holds exactly one class implementing z2ui5_if_app',
      out:
        'the site folder (default: `site` beside the project folder) - new, empty, or written by '
        + 'an earlier build_static',
      ui5:
        'the OpenUI5 release the page loads from sdk.openui5.org, e.g. "1.136.11" (default: what '
        + 'the backend writes, the newest)',
      minify: 'minify the bundle (default true; names are kept either way - RTTI reads them)',
      self_contained:
        'ship UI5 with the site (resources/) so the page loads nothing from another host (default '
        + 'false: UI5 from the CDN)',
      libs:
        'with self_contained: UI5 libraries to carry beyond the ones the boot loads and the views '
        + 'name, e.g. ["sap.ui.table"] - for a view built at runtime',
      languages:
        'with self_contained: the languages whose UI5 texts the site carries, the first one the '
        + 'fallback (default ["en"])',
    },
  },
  migrate_report: {
    details:
      'Convert the USER INTERFACE of a CLASSIC ABAP REPORT (REPORT ... PARAMETERS / '
      + 'SELECT-OPTIONS, event blocks, WRITE list, ALV) into an abap2UI5 app class of the '
      + 'abap-cloud-gui addon (inherits z2ui5_cl_cgui_report: selection_screen( ), '
      + 'start_of_selection( ), write( ), alv( ), message( )) - deterministically, by its converter '
      + 'report2UI5. The logic of the report (its tables, function modules, native SQL, batch input) '
      + 'is copied as it is, unchecked - whether it runs on the target system is the caller\'s to '
      + 'check. Answers the generated files (class source, abapGit sidecar, local-class includes), '
      + 'the MIGRATION REPORT (markdown: the TODOs, what was not carried over, every mapped '
      + 'construct by line) and the REFUSALS (file:row:col and the reason - a dynpro it cannot '
      + 'build, reading the list back by index, a SAP GUI control without a stand-in; a refused '
      + 'report yields no class unless `partial`). A report that carries open-abap\'s `@KERNEL` '
      + 'escape (WRITE \'@KERNEL ...\' becomes JavaScript once transpiled) is refused whole, before '
      + 'anything is converted; a dynamic WHERE (cond) is converted and named under `warnings`. A '
      + 'class too large for one answer leaves the mapped-construct table and then the files out '
      + '(`files_left_out` says so - deploy: true and read_app reach them). Pass the .prog.xml as '
      + '`texts_xml` for the real selection texts and text symbols. `deploy: true` also writes the '
      + 'class with the addon\'s runtime and what it takes from ui-toolkit (a checkout at UI_KIT_HOME, '
      + '.deps/ui-kit of the addon or ../ui-toolkit - else fetched at the commit the addon pins) into '
      + 'the dev sandbox, builds the local backend '
      + 'and answers app_start\'s agent snapshot of its selection screen (continue with app_act). For '
      + 'a NEW app use app_guide and scaffold_app instead; this tool is for an existing report.',
    arguments: {
      source: 'the report source, as in <report>.prog.abap',
      texts_xml:
        'optional: the report\'s abapGit <report>.prog.xml - its text pool (selection texts, text '
        + 'symbols, title); without it the texts are placeholders and TODOs',
      class_name: 'optional: the class to generate (default zcl_ + the report name, e.g. zcl_flights for ZFLIGHTS)',
      partial: 'optional: on refusals, still return the draft class with the refused statements marked (default false)',
      deploy:
        'optional: deploy the class (with abap-cloud-gui\'s src/01 and what it takes from '
        + 'ui-toolkit - utilities, popups, the variant/layout stores and their table) into the dev '
        + 'sandbox, build_backend and app_start it; the answer gains `deploy` with each stage - '
        + '`uiKitWarning` there when the ui-toolkit checkout is not at the commit the addon pins '
        + '(default false)',
    },
  },
  backend: {
    details:
      'Manage the local express backend serving the transpiled apps: status | start | stop | '
      + 'restart. run_app starts it automatically; use this for diagnostics or to free the port.',
    arguments: { action: 'default: status' },
  },
  remove_app: {
    details:
      'Remove a previously deployed dev app from the dev sandbox (takes effect in the served '
      + 'backend after the next build_backend). Takes every object deploy_folder writes, not classes '
      + 'alone: an interface or a table left broken in the sandbox stops the build of every app too. '
      + 'Without class_name lists the deployed classes (`devApps`) and the rest (`otherObjects`, as '
      + 'zif_x.intf).',
    arguments: {
      class_name:
        'the object to remove, e.g. zcl_my_app or zif_my_api - with its type (zord_status.doma) only '
        + 'that one where several share the name; omit to list what is deployed',
    },
  },
  playground_link: {
    details:
      'An app as a LINK the person opens: the browser playground '
      + '(abap2ui5.github.io/browser-playground) runs the class in their browser tab - the framework '
      + 'transpiled, no SAP system, no server - with the source in an editor beside it. The link '
      + 'carries the source itself, deflated into the URL fragment, so nothing is uploaded and '
      + 'nothing is built here: it answers in milliseconds. Use it to SHOW the person an app you '
      + 'wrote (run_app shows it to you), or to hand over a reproduction. Takes `file` (the class '
      + 'file - its test and local includes beside it come along), `path` (a folder: its classes, '
      + 'interfaces, tables and rows, at most 40 files) or `abap_source`. The first file\'s class is '
      + 'the one that starts: with several classes it is the one implementing z2ui5_if_app, or '
      + '`class_name`. `view`: editor (default), app (the app under the playground\'s bar) or full '
      + '(the app alone). Answers `url`, its `length` and the files it carries; past 2000 characters '
      + '`long` is true - some chat clients cut such a URL, and a cut link opens the playground\'s '
      + 'own sample. The app runs on the framework release the playground carries, and on what is in '
      + 'the link alone: a class that needs a database table of the system, or another class that is '
      + 'not among the files, does not start there. The link IS the source: who has it has the code.',
    arguments: {
      file:
        'the class file, e.g. src/zcl_my_app.clas.abap (absolute, or relative to the working '
        + 'directory or the workspace root); the includes beside it are added',
      path: 'instead of file: a folder whose ABAP objects the link carries (for an app of several classes)',
      abap_source: 'instead of file: the full source of one class',
      class_name: 'the class to start, when the files hold more than one app class',
      view:
        'editor (default): source and app side by side; app: the app with the playground bar; '
        + 'full: the app alone',
    },
  },
  test_data: {
    details:
      'Write plausible ROWS for the database tables of a project, so an app that SELECTs from its own '
      + 'tables shows data where this server runs it: the local backend creates the sandbox\'s tables '
      + 'EMPTY at every boot, a playground link and a static site start from empty tables. Reads every '
      + '.tabl.xml under `path` (and the .dtel.xml beside them for the field types) and writes '
      + '`data/<table>.tabu.json` - a `data` folder beside the folder of each transparent table, outside '
      + 'the package abapGit pulls, so no test row goes to a system; the browser playground reads that '
      + 'place, and a rows file beside the table, which wins - in its format: '
      + 'a JSON array of rows keyed by field name, MANDT left to the runtime. The values follow the '
      + 'field\'s type and name (an ID numbered, an e-mail like one, a date a date, a price with its '
      + 'decimals, a STATUS from a few states), the key unique, the same rows on every call. A type '
      + 'that cannot be resolved here (a data element whose domain is not in the folder) is filled as '
      + 'text and named in `notes`. An existing rows file (either place) is kept unless `overwrite` - it '
      + 'may be the developer\'s own - and overwritten where it is. Then: deploy_folder or verify_project carries the rows into the local '
      + 'backend, which inserts them after creating the tables at every boot (a row that names a field '
      + 'the table does not have, or a value its field cannot hold, fails the build with the row named); playground_link { path } and '
      + 'build_static take them with the folder. The rows are made up: commit them as test data only.',
    arguments: {
      path: 'the project folder (absolute, or relative to the directory the server runs in), e.g. src',
      table: 'one table by name; default every transparent table under path',
      rows: 'rows per table (default 12, between 1 and 500); fewer when the key takes no more distinct values',
      overwrite: 'true: replace an existing rows file where it is (default false: it is kept and listed under `kept`)',
    },
  },
  report_issue: {
    details:
      'Draft a GitHub issue for a defect in abap2UI5 or its tools - NOT in the app you are writing '
      + '- for the USER to file: answers a link that opens the repository\'s new-issue form with the '
      + 'fields filled in, the same text as markdown, and the open issues that look like the same '
      + 'problem (a public search, so a known one is commented on instead of filed twice). Files '
      + 'nothing itself: show the user the draft and the link. Call it when you have shown the '
      + 'defect is the framework\'s (a minimal app that reproduces it - verify_app or run_app on it - '
      + 'or a tool answer that is plainly wrong), not for a question or a bug of your own code. '
      + '`repo`: abap2UI5 (the framework), mcp-server (this server), docs, app-template, samples, '
      + 'samples-controls, samples-stack.',
    arguments: {
      repo: 'where the defect is',
      title: 'one line: what is wrong, e.g. "popup_display: a second popup closes the first"',
      what_happened: 'what happened, and what you expected instead',
      reproduction: 'the smallest app class (or tool call) that shows it - for the framework a class verify_app runs',
      version: 'abap2UI5 release (z2ui5_if_app=>version), or this server\'s (setup_status)',
      environment: 'optional: system release / ABAP Cloud / the local npm backend, UI5 version',
    },
  },  flow_record: {
    details:
      'Records a flow (lib/flow.mjs, format flowVersion 1): the start of `app` (with `params` and `values`), '
      + 'then every step as app_act would get it - `values` keyed by field id, model path or name, `event` by its '
      + 'name or action id, `row` and `args` as app_act takes them. Ids are per snapshot, so the file names the '
      + 'model path and the event name instead (with `actionIs` where several actions share the name). The steps '
      + 'are run three times, a second apart; the file keeps, per screen, the essence of the first run that the two '
      + 'others repeated: `title`, `layer`, `fields` (value by model path), `actions` (the event names offered), '
      + '`tables` (rowCount and the rows, as a multiset), `messages` (type and text), `texts`. What differed is '
      + 'listed under `notAsserted` in the answer and is not in the file (`messages.text`: the message is still '
      + 'expected, with any text). A step with `row` is written with '
      + '`rowIs`, the cells of the row that did not differ between the runs, and replayed on the row with that content wherever it is. Edit the file '
      + 'freely: delete a fact that is not the point, add an essence path to "ignore" ("texts", '
      + '"fields./S_SCREEN/CREATED_AT", "tables./T_LOG.rows", "messages"). Replaying compares only what the file '
      + 'holds - a new field or button is no failure, a recorded fact missing or different is, and messages and '
      + 'table rows are compared whole. Put flows into a `flows` folder at the project root: verify_app (with '
      + '`file`) and verify_project find the first `flows` folder at or above the class or folder and replay the '
      + 'flows of their apps as the stage `flows`; the abap2ui5-flow bin replays them in CI.',
    arguments: {
      file: 'the flow file to write, ending in .flow.json; replaced when it exists (the answer says `replaced`)',
      app: 'the app class the flow starts',
      steps: 'the steps, in order: { values?, event?, row?, args? } each - as app_act takes them; any other key is refused',
      params: 'start parameters (client->get_start_param( )), as app_start takes them',
      values: 'pending edits applied right after the start, as app_start takes them',
      name: 'a short description, written into the file',
      ignore: 'essence paths never asserted, written into the file',
    },
  },
  flow_run: {
    details:
      'Replays flow files (lib/flow.mjs): each is started with its params, every step acted on, and after the '
      + 'start and each step the screen\'s essence is compared with the recorded one. Answers `ok`, and per flow '
      + '`steps` [{ step, ok, differences: [{ at, expected, actual }] }] and `failedAt`; a step whose act fails ends '
      + 'that flow, a step whose screen differs is reported and the replay goes on. A file that is no flow is '
      + 'reported as such. The call is an error result when a flow fails. Replays against what the backend was '
      + 'last built from - deploy and build_backend first; a flow of a class deployed again since carries '
      + '`staleBuild`, one of a class the build does not hold fails with what to run.',
    arguments: {
      file: 'one *.flow.json',
      path: 'a folder: every *.flow.json directly in it',
    },
  },
  tool_help: {
    details:
      'Answers the long text of one tool: `details` (what the tool does, its edge cases, the fields of '
      + 'its answer) and `arguments` (each argument in full). The descriptions tools/list carries are kept '
      + 'short because every client sends them with every turn; nothing that was cut from them is lost - '
      + 'it is here.',
    arguments: { tool: 'the tool name as tools/list carries it' },
  },
};

/** The answer of tool_help: the long text of `name`, or null for no such tool. */
export function toolHelp(name) {
  const key = String(name || '').trim();
  if (!Object.prototype.hasOwnProperty.call(TOOL_HELP, key)) return null;
  return { tool: key, ...TOOL_HELP[key] };
}

/** The line an error of `name` ends with: where the long text is. Null for a
 *  tool without one (the system mode's, tool_help itself). */
export function helpPointer(name) {
  if (name === 'tool_help' || !Object.prototype.hasOwnProperty.call(TOOL_HELP, name)) return null;
  return `The full description of ${name} and its arguments: tool_help { "tool": "${name}" }`;
}
