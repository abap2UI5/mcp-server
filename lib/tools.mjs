/*
 * tools — the server's tool surface, the array MCP clients see in tools/list.
 *
 * In a module of its own, away from server.mjs, for two reasons. The practical
 * one: server.mjs connects the stdio transport at module scope, so nothing that
 * wants the tool list — a test, a doc check — may import it without hanging.
 * The structural one: this list used to be duplicated by hand in four places
 * (the server.mjs header comment, the README table, AGENTS.md, the test name
 * lists), and each copy drifted in its own way. Now the array is the source:
 * the tests import TOOL_NAMES, and test/tool-surface.test.mjs fails the build
 * when the README table or a written-out tool count stops matching it.
 *
 * A tool DESCRIPTION is the only documentation the agent reads. It never sees
 * the README or AGENTS.md — it picks a tool from the sentence here. So two
 * tools that answer neighbouring questions have to say which is which IN those
 * sentences (app_guide vs generation_rules, screenshot_view vs run_app).
 *
 * SHORT on purpose: every client sends this whole list with every turn, so a
 * sentence here is paid for in every request of every session - the list was
 * about 18,000 tokens before it was cut to what picks the right tool and calls
 * it correctly. The long texts were not deleted: lib/tool-help.mjs keeps them
 * per tool and per argument, and `tool_help` answers them on demand (an error
 * of any tool points there). test/tool-budget.test.mjs pins a budget per tool
 * and for the whole list, so it does not grow back.
 */
export const TOOLS = [
  {
    name: 'setup_status',
    description:
      'Call first, and whenever a tool says something is missing: which repositories, sandbox, '
      + 'backend (npm package or framework checkout; built, running), unit runner and programs (git, '
      + 'npm, Chromium) this server has right now, and what fixes a gap. Reads only.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'capabilities',
    description:
      'Can abap2UI5 express this UI5 feature? The verified capability map. Ask BEFORE deciding '
      + 'something cannot be built. No arguments: a summary. Paged: `more` names the `offset` to '
      + 'continue at.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'keywords, e.g. "tree binding"' },
        status: {
          type: 'string',
          enum: ['direct', 'workaround', 'needs-live-test', 'not-expressible'],
          description: 'filter on the status',
        },
        limit: { type: 'number', description: 'maximum entries' },
        offset: { type: 'number', description: 'paging cursor from `more`' },
      },
    },
  },
  {
    name: 'examples',
    description:
      'Find a WORKING sample app that already does what you are about to build, across abap2UI5/samples '
      + '(patterns), samples-controls (one UI5 control each) and samples-stack (OData, RAP, APC, launchpad). '
      + 'Then read_example the class. A query also matches the control types a view builds (`builds`). Paged '
      + 'by `limit` and `offset`.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'keywords or a control type, e.g. "value help" or "sap.m.Dialog"',
        },
        repo: {
          type: 'string',
          enum: ['samples', 'samples-controls', 'samples-stack'],
          description: 'one repository: samples-controls for a UI5 control, samples-stack for system-dependent apps',
        },
        area: {
          type: 'string',
          enum: ['samples', 'experimental-or-test'],
          description: 'within samples: the supported set (default) or experimental-or-test',
        },
        limit: { type: 'number', description: 'maximum entries (default 20, at most 200)' },
        offset: { type: 'number', description: 'paging cursor from `more`' },
      },
    },
  },
  {
    name: 'read_example',
    description:
      'Read the source of a sample an `examples` hit named: `class`, or `repo` + `path`. Long '
      + 'classes come in pages; `nextPage` names the `from_line` to continue with.',
    inputSchema: {
      type: 'object',
      properties: {
        class: { type: 'string', description: 'the sample class, e.g. Z2UI5_CL_SMP_APP_493' },
        repo: {
          type: 'string',
          enum: ['samples', 'samples-controls', 'samples-stack'],
          description: 'with path: the repository the hit named',
        },
        path: { type: 'string', description: 'with repo: the file path the hit carries' },
        from_line: { type: 'number', description: 'first line to return (1-based)' },
      },
    },
  },
  {
    name: 'app_guide',
    description:
      'READ BEFORE WRITING ABAP for your own app: the guide to building an abap2UI5 app (class '
      + 'template, lifecycle, view builder, binding, events, popups, navigation, portability). No '
      + 'arguments: the whole guide; `section` or `query` narrows it. Paged by chapter (`offset`). '
      + 'For porting a demo-kit sample into samples-controls use generation_rules instead.',
    inputSchema: {
      type: 'object',
      properties: {
        section: {
          type: 'string',
          description: 'a chapter number or a word from its heading, e.g. "events"',
        },
        query: { type: 'string', description: 'only chapters carrying every term' },
        offset: { type: 'number', description: 'paging cursor from `more`' },
        limit: { type: 'number', description: 'at most this many chapters' },
      },
    },
  },
  {
    name: 'api_reference',
    description:
      'Look up the client API (z2ui5_if_client) with its ABAP-Doc instead of guessing a signature. '
      + 'No arguments: every method, constant group and type in one line each; `query` returns '
      + 'matching entries whole (parameters, defaults, constant values). Paged by `limit` and '
      + '`offset`.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'keywords, e.g. "toast", "follow_up_action", "timer"' },
        kind: {
          type: 'string',
          enum: ['methods', 'constants', 'types', 'all'],
          description: 'what comes back (default all)',
        },
        limit: { type: 'number', description: 'maximum entries' },
        offset: { type: 'number', description: 'paging cursor from `more`' },
      },
    },
  },
  {
    name: 'generation_rules',
    description:
      'The rulebook for PORTING an official UI5 demo-kit sample into the samples-controls corpus '
      + '(z2ui5_cl_smpc_app_<n>). Not for your own app: that is app_guide.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'scaffold_app',
    description:
      'The files a NEW project starts from (abap2UI5/app-template): configs, CI, abapGit metadata, '
      + 'AGENTS.md, agent skills and one app class with its sidecar, renamed to `class` throughout. '
      + 'Returns paths and contents for you to write; writes nothing. Files past one answer are '
      + 'listed in `remaining`; fetch them with `files`. For an EXISTING project use add_agent_setup.',
    inputSchema: {
      type: 'object',
      properties: {
        class: {
          type: 'string',
          description: 'the app class, ^z(cl|cx)_ lower case, at most 30 characters, e.g. zcl_my_app (default zcl_app_001)',
        },
        package: { type: 'string', description: 'short text of the ABAP package' },
        repo: { type: 'string', description: 'abapGit repository name for .abapgit.xml' },
        files: {
          type: 'array',
          items: { type: 'string' },
          description: 'only these paths (from `remaining`)',
        },
      },
    },
  },
  {
    name: 'add_agent_setup',
    description:
      'Set up an EXISTING abap2UI5 project for AI work: writes AGENTS.md, CLAUDE.md, skills, '
      + '.mcp.json, the lint configs and CI from app-template. Never overwrites a file; package.json '
      + 'and .gitignore only gain entries. Answers what was written, merged and skipped. For a NEW '
      + 'project use scaffold_app.',
    inputSchema: {
      type: 'object',
      properties: {
        project_dir: { type: 'string', description: 'the project root (default the working directory)' },
        dry_run: { type: 'boolean', description: 'report only, write nothing' },
      },
    },
  },
  {
    name: 'docs_search',
    description:
      'Full-text search over the abap2UI5 documentation site (cookbook, setup, advanced guides). '
      + 'Each hit names page, heading, snippet and `url` / `markdown`. Terms are AND-ed; paged by '
      + '`offset`. For how to build an app ask app_guide first, for the exact client API '
      + 'api_reference.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'keywords; every term must match' },
        limit: { type: 'number', description: 'maximum pages (default 10, at most 50)' },
        offset: { type: 'number', description: 'paging cursor from `more`' },
      },
      required: ['query'],
    },
  },
  {
    name: 'addons',
    description:
      'Is there an installable ADDON for this (abap2UI5-addons: popups, layouts, range filters, '
      + 'custom controls, apps)? Ask BEFORE hand-building a dialog, selection screen or layout '
      + 'store. No arguments: every addon in one line; `query`: ranked matches (paged by `offset`); '
      + '`repo`: one addon in full with its install order. An addon must be installed on the system. '
      + 'A long overview drops entry points (`entryPointsCut`).',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'what you are about to build, e.g. "file upload"' },
        repo: { type: 'string', description: 'one addon by repository name, e.g. "popups"' },
        limit: { type: 'number', description: 'with query: maximum addons' },
        offset: { type: 'number', description: 'with query: paging cursor from `more`' },
      },
    },
  },
  {
    name: 'pitfalls',
    description:
      'Defects a green CI does NOT catch, read before finishing a change: `abap` (abapGit, '
      + 'activation, downport, runtime on a real system) and `view` (UI5 1.71 floor, layout, CSP). '
      + 'Paged by section (`offset`).',
    inputSchema: {
      type: 'object',
      properties: {
        area: {
          type: 'string',
          enum: ['abap', 'view', 'all'],
          description: 'which catalogue (default all)',
        },
        query: { type: 'string', description: 'only matching sections, e.g. "icon"' },
        offset: { type: 'number', description: 'paging cursor from `more`' },
      },
    },
  },
  {
    name: 'scope_of',
    description:
      'In/out-of-scope verdict for UI5 control entities (exists since UI5 1.71, not deprecated), '
      + 'from the OpenUI5 JSDoc. Needs an OpenUI5 checkout (OPENUI5_SRC).',
    inputSchema: {
      type: 'object',
      properties: {
        entities: { type: 'array', items: { type: 'string' }, description: 'e.g. ["sap.m.Wizard"]' },
      },
      required: ['entities'],
    },
  },
  {
    name: 'deploy_app',
    description:
      'Write an app class (+ abapGit sidecar, test include) into the dev sandbox and abaplint it - '
      + '`abap_source` or `file`. Any customer-namespace class implementing z2ui5_if_app. Then build_backend, '
      + 'then run_app.',
    inputSchema: {
      type: 'object',
      properties: {
        class_name: {
          type: 'string',
          description: 'lower case, z or y, at most 30 characters (default: the class the source defines)',
        },
        abap_source: { type: 'string', description: 'full class source' },
        file: {
          type: 'string',
          description:
            'instead of abap_source: the class file (absolute or relative path); its test include '
            + 'beside it comes along',
        },
        description: { type: 'string', description: 'abapGit short description (default unique per class)' },
        testclasses: {
          type: 'string',
          description: 'the .clas.testclasses.abap include, run by run_unit_tests; left out on a redeploy it is removed',
        },
        lint: { type: 'boolean', description: 'run abaplint (default true)' },
      },
    },
  },
  {
    name: 'lint_abap',
    description:
      'abaplint a class WITHOUT deploying it (the same lint deploy_app runs): syntax, unknown '
      + 'methods, types. Use while writing; a removed abap2UI5 API carries `removed.replacement`. '
      + '`file` instead of `abap_source` reads it from disk.',
    inputSchema: {
      type: 'object',
      properties: {
        abap_source: { type: 'string', description: 'full class source' },
        file: {
          type: 'string',
          description:
            'instead of abap_source: the class file (absolute or relative path); its test include '
            + 'beside it comes along',
        },
        class_name: { type: 'string', description: 'default: the class the source defines' },
        testclasses: { type: 'string', description: 'local test classes, linted with the class' },
      },
    },
  },
  {
    name: 'deploy_folder',
    description:
      'Deploy every ABAP object of a folder (classes, interfaces, tables, data elements) into the '
      + 'dev sandbox and lint them - for an app of more than one class. All or nothing. Then '
      + 'build_backend.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'the folder, e.g. src' },
        lint: { type: 'boolean', description: 'run abaplint (default true)' },
      },
      required: ['path'],
    },
  },
  {
    name: 'read_app',
    description:
      'Read a DEPLOYED dev app as it sits in the sandbox; `staleInBackend: true` means run_app '
      + 'still boots older code until build_backend. Long classes come in pages; `next` names the '
      + '`from_line`.',
    inputSchema: {
      type: 'object',
      properties: {
        class_name: { type: 'string', description: 'the deployed class' },
        from_line: { type: 'number', description: 'first line to return (1-based)' },
      },
      required: ['class_name'],
    },
  },
  {
    name: 'validate_view',
    description:
      'Check the view in seconds, before any build: rebuilds it from the view-builder calls (or raw XML, or '
      + '`file`), checks names against the UI5 floor and renders it headless. Findings by severity with line '
      + 'and column (`findingsCut`, `rulesCut` past the head); `ok` is false while an error or warning is '
      + 'left. Honours the project\'s abap2ui5lint.jsonc.',
    inputSchema: {
      type: 'object',
      properties: {
        abap_source: {
          type: 'string',
          description: 'ABAP class source building its view with z2ui5_cl_ui5_view_builder',
        },
        file: {
          type: 'string',
          description: 'instead of abap_source or xml: a .abap class file or a .xml view on disk',
        },
        xml: { type: 'string', description: 'raw view or fragment XML' },
        project_dir: {
          type: 'string',
          description: 'project whose abap2ui5lint.jsonc applies (default: workspace root, then working directory)',
        },
        min_ui5: { type: 'string', description: 'UI5 floor (default 1.71)' },
        allow: {
          type: 'array',
          items: { type: 'string' },
          description: 'accepted deviations, e.g. ["sap.m.GenericTile.systemInfo"]',
        },
        render: { type: 'boolean', description: 'run the render gate (default true)' },
        explain: { type: 'boolean', description: 'full explanation per rule that fired' },
      },
    },
  },
  {
    name: 'fix_view',
    description:
      'Apply the linter\'s mechanical fixes (the findings validate_view marks `fixable`) and return '
      + 'the corrected source with what was fixed and what remains (`fixedCut` / `remainingCut` past '
      + 'one answer). Writes nothing, unless `file` and `write: true`.',
    inputSchema: {
      type: 'object',
      properties: {
        abap_source: {
          type: 'string',
          description: 'ABAP class source building its view with z2ui5_cl_ui5_view_builder',
        },
        file: {
          type: 'string',
          description: 'instead of abap_source or xml: a .abap class file or a .xml view on disk',
        },
        xml: { type: 'string', description: 'raw view or fragment XML' },
        project_dir: { type: 'string', description: 'project whose abap2ui5lint.jsonc applies' },
        min_ui5: { type: 'string', description: 'UI5 floor (default 1.71)' },
        allow: { type: 'array', items: { type: 'string' }, description: 'accepted deviations' },
        write: { type: 'boolean', description: 'with file: write the fixed source back' },
      },
    },
  },
  {
    name: 'screenshot_view',
    description:
      'SEE the view your ABAP builds (`abap_source` or `file`), in seconds, without a build: rendered with '
      + 'a model derived from the class, as an image, for several `sizes` at once. No runtime data or events '
      + '(`model` for preview rows; run_app shows the running app).',
    inputSchema: {
      type: 'object',
      properties: {
        abap_source: {
          type: 'string',
          description: 'ABAP class source building its view with z2ui5_cl_ui5_view_builder',
        },
        file: {
          type: 'string',
          description: 'instead of abap_source or xml: a .abap class file or a .xml view on disk',
        },
        xml: { type: 'string', description: 'raw view or fragment XML' },
        sizes: {
          type: 'array',
          items: { type: 'string' },
          description: 'viewports, e.g. ["390x844", "1280x900"]',
        },
        theme: { type: 'string', description: 'UI5 theme (default sap_horizon)' },
        model: {
          type: 'object',
          description: 'preview data merged over the derived model, e.g. { "T_ITEMS": [{ "TEXT": "a" }] }',
        },
      },
    },
  },
  {
    name: 'build_backend',
    description:
      'Rebuild the local backend so run_app, the app tools and run_unit_tests see deployed ABAP. '
      + 'Mode auto picks npm (the default, seconds; a minute on first install) or an incremental '
      + 'build on a framework checkout. Answers `unchanged: true` when nothing changed, and the '
      + 'output tail (build_log has all of it). One build at a time.',
    inputSchema: {
      type: 'object',
      properties: {
        mode: {
          type: 'string',
          enum: ['auto', 'npm', 'incremental', 'prebuilt', 'transpile', 'full'],
          description: 'default auto; the others: tool_help',
        },
      },
    },
  },
  {
    name: 'build_log',
    description:
      'The full output of the last build_backend (its answer only carries a tail). Without '
      + '`offset` the last `tail` lines.',
    inputSchema: {
      type: 'object',
      properties: {
        tail: { type: 'number', description: 'how many lines (default 100, max 2000)' },
        offset: { type: 'number', description: 'first line (0-based)' },
      },
    },
  },
  {
    name: 'run_app',
    description:
      'Boot an app in headless Chromium against the local backend and LOOK at it: page errors '
      + '(`errorsCut`), failed calls, a full-page screenshot (`screenshotCut`). The only tool that shows the '
      + 'running ABAP; needs build_backend. `ui5`: another UI5 release; `a11y`: accessibility check.',
    inputSchema: {
      type: 'object',
      properties: {
        class_name: { type: 'string', description: 'the app class, e.g. zcl_my_app' },
        params: {
          type: 'object',
          description:
            'start parameters for client->get_start_param( ), e.g. { "source": "demo" }',
        },
        timeout_ms: { type: 'number', description: 'boot timeout in ms (default 60000)' },
        ui5: { type: 'string', description: 'oldest (1.71), newest, both (two pictures) or a release, e.g. "1.120.30"' },
        a11y: { type: 'boolean', description: 'also check labels, contrast and Tab reach on the rendered app (default false)' },
        size: {
          type: 'string',
          description: 'browser window WIDTHxHEIGHT, e.g. "390x844" (default 1280x800)',
        },
        save_to: {
          type: 'string',
          description: 'also write the pictures into this folder (listed under `saved`)',
        },
      },
      required: ['class_name'],
    },
  },
  {
    name: 'interact_app',
    description:
      'Boot an app like run_app, then DRIVE it with a script of `actions` (click, fill, press, wait, drag, '
      + 'screenshot, read, save) and photograph the result; downloads are saved under `files`. `keep_open` '
      + 'returns a `browser_session` for the next call. app_start / app_act are faster when the browser does '
      + 'not matter. Needs build_backend.',
    inputSchema: {
      type: 'object',
      properties: {
        class_name: { type: 'string', description: 'the app class (or pass browser_session)' },
        params: {
          type: 'object',
          description:
            'start parameters for client->get_start_param( ), e.g. { "source": "demo" }',
        },
        actions: {
          type: 'array',
          description: 'at most 30 steps; see tool_help for every field',
          items: {
            type: 'object',
            properties: {
              action: {
                type: 'string',
                enum: ['click', 'fill', 'press', 'wait', 'drag', 'screenshot', 'read', 'save'],
              },
              id: { type: 'string', description: 'the control id the builder wrote' },
              selector: { type: 'string', description: 'a CSS selector' },
              text: { type: 'string', description: 'exact visible text' },
              value: { type: 'string', description: 'fill: the text ("" clears)' },
              key: { type: 'string', description: 'press: e.g. Enter' },
              ms: { type: 'number', description: 'wait: milliseconds (max 10000)' },
              commit: { type: 'boolean', description: 'fill: Tab afterwards (default true)' },
              to_id: { type: 'string', description: 'drag: drop on this id' },
              to_selector: { type: 'string', description: 'drag: drop on this selector' },
              to_text: { type: 'string', description: 'drag: drop on this text' },
              dx: { type: 'number', description: 'drag: pixels right' },
              dy: { type: 'number', description: 'drag: pixels down' },
              x: { type: 'number', description: 'drag: start x in the element' },
              y: { type: 'number', description: 'drag: start y in the element' },
              steps: { type: 'number', description: 'drag: mouse moves (default 10)' },
              attribute: { type: 'string', description: 'read: attribute; save: the URL attribute' },
              property: { type: 'string', description: 'read: DOM property, e.g. "value"' },
              name: { type: 'string', description: 'save: file name' },
            },
            required: ['action'],
          },
        },
        keep_open: { type: 'boolean', description: 'keep the browser and answer `browser_session`' },
        browser_session: { type: 'string', description: 'continue in a kept browser instead of booting' },
        close: { type: 'boolean', description: 'with browser_session: close it afterwards' },
        timeout_ms: { type: 'number', description: 'boot timeout in ms (default 60000)' },
        action_timeout_ms: { type: 'number', description: 'per-action timeout in ms (default 10000)' },
        size: {
          type: 'string',
          description: 'browser window WIDTHxHEIGHT, e.g. "390x844" (default 1280x800)',
        },
        save_to: {
          type: 'string',
          description: 'also write the pictures into this folder (listed under `saved`)',
        },
      },
    },
  },
  {
    name: 'app_list',
    description:
      'The app classes the built backend can start (deployed dev apps and the framework\'s own). '
      + 'Needs build_backend.',
    inputSchema: {
      type: 'object',
      properties: { filter: { type: 'string', description: 'substring of the class name' } },
    },
  },
  {
    name: 'app_start',
    description:
      'Start an app on the local backend and get its screen as an agent SNAPSHOT: fields (id, path, value, '
      + 'editable), actions (events), tables, messages - from the abap2UI5 protocol, no browser. Continue '
      + 'with app_act on its `session`; needs build_backend.',
    inputSchema: {
      type: 'object',
      properties: {
        app: { type: 'string', description: 'the app class, e.g. zcl_my_app' },
        params: {
          type: 'object',
          description:
            'start parameters for client->get_start_param( ), e.g. { "source": "demo" }',
        },
        values: {
          type: 'object',
          description: 'pending edits { "<field id or path>": value }, sent with the next event',
        },
        max_rows: { type: 'number', description: 'rows per table (default 20, max 200)' },
        format: {
          type: 'string',
          enum: ['snapshot', 'adaptive-card'],
          description:
            '"adaptive-card" also returns the screen as an Adaptive Card 1.5 (Copilot, Teams); '
            + 'default "snapshot"',
        },
      },
      required: ['app'],
    },
  },
  {
    name: 'app_describe',
    description:
      'The current snapshot of an app session, free (no roundtrip). Also the resync after an '
      + 'app_act whose answer never arrived.',
    inputSchema: {
      type: 'object',
      properties: {
        session: { type: 'string', description: 'the snapshot\'s `session`' },
        max_rows: { type: 'number', description: 'rows per table' },
        format: {
          type: 'string',
          enum: ['snapshot', 'adaptive-card'],
          description:
            '"adaptive-card" also returns the screen as an Adaptive Card 1.5 (Copilot, Teams); '
            + 'default "snapshot"',
        },
      },
      required: ['session'],
    },
  },
  {
    name: 'app_act',
    description:
      'Operate an app session: fill `values` and fire an `event` (an action\'s event name or id), get the '
      + 'new snapshot. Cells as "<table>/<row>/<COLUMN>"; `row` for row actions and a selection dialog\'s '
      + 'confirm. Without event the values stay pending. Strict: anything not on the screen is refused.',
    inputSchema: {
      type: 'object',
      properties: {
        session: { type: 'string', description: 'the snapshot\'s `session`' },
        values: {
          type: 'object',
          description: '{ "<field id or path>": value, "<table>/<row>/<COLUMN>": value }',
        },
        event: { type: 'string', description: 'event name (e.g. "SAVE") or action id ("a3")' },
        args: {
          type: 'array',
          items: {},
          description: 'event arguments by position; null = the client fills it',
        },
        row: { type: 'number', description: 'row index (0-based) for a row action' },
        max_rows: { type: 'number', description: 'rows per table' },
        format: {
          type: 'string',
          enum: ['snapshot', 'adaptive-card'],
          description:
            '"adaptive-card" also returns the screen as an Adaptive Card 1.5 (Copilot, Teams); '
            + 'default "snapshot"',
        },
      },
      required: ['session'],
    },
  },
  {
    name: 'call_handler',
    description:
      'Send one HTTP request to a deployed HTTP handler (a class implementing if_http_extension: '
      + 'REST endpoint, webhook) and get status, content type and body. npm backend only; needs '
      + 'build_backend.',
    inputSchema: {
      type: 'object',
      properties: {
        class: { type: 'string', description: 'the handler class' },
        method: {
          type: 'string',
          enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'],
          description: 'default GET',
        },
        path: { type: 'string', description: 'path after the class, e.g. "orders/42"' },
        query: {
          description: 'query parameters: object or query string',
          anyOf: [
            { type: 'object', additionalProperties: { type: ['string', 'number', 'boolean'] } },
            { type: 'string' },
          ],
        },
        body: { description: 'request body: a string as is, anything else as JSON' },
        content_type: { type: 'string', description: 'default text/plain for a string, else application/json' },
      },
      required: ['class'],
    },
  },
  {
    name: 'run_unit_tests',
    description:
      'Run the ABAP Unit tests of deployed classes in the local backend: per method passed, failed '
      + 'or skipped, every failure with its error and line (`failuresCut` past one answer). Needs '
      + 'build_backend after the deploy that carried the tests.',
    inputSchema: {
      type: 'object',
      properties: {
        class_name: { type: 'string', description: 'the class whose tests run (left out: every deployed app)' },
        class_names: { type: 'array', items: { type: 'string' }, description: 'several classes in one run' },
        method: { type: 'string', description: 'with class_name: only this test method' },
      },
    },
  },
  {
    name: 'verify_app',
    description:
      'The whole loop in ONE call, stopping at the first failing stage: validate, deploy, build, unit, '
      + 'flows (the recorded *.flow.json above `file`), boot. Answers `stages`, `ok` and `stoppedAt`. Use at '
      + 'the end of an iteration.',
    inputSchema: {
      type: 'object',
      properties: {
        class_name: { type: 'string', description: 'default: the class the source defines' },
        abap_source: { type: 'string', description: 'full class source' },
        file: {
          type: 'string',
          description:
            'instead of abap_source: the class file (absolute or relative path); its test include '
            + 'beside it comes along',
        },
        testclasses: { type: 'string', description: 'local test classes' },
        description: { type: 'string', description: 'abapGit short description' },
        boot: { type: 'boolean', description: 'run the boot stage (default true)' },
        params: {
          type: 'object',
          description:
            'start parameters for client->get_start_param( ), e.g. { "source": "demo" }',
        },
        render: { type: 'boolean', description: 'validate with the render gate' },
        project_dir: { type: 'string', description: 'project whose abap2ui5lint.jsonc applies' },
        timeout_ms: { type: 'number', description: 'boot timeout in ms (default 60000)' },
        ui5: { type: 'string', description: 'boot on another UI5 release, as run_app takes it' },
        a11y: { type: 'boolean', description: 'check accessibility at boot, as run_app does' },
      },
    },
  },
  {
    name: 'verify_project',
    description:
      'verify_app for a FOLDER: deploy_folder, lint with the project\'s own abaplint.jsonc, build, '
      + 'every test class, the recorded flows (a `flows` folder at or above it), boot. Answers `stages`, '
      + '`ok` and `stoppedAt`.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'the folder, e.g. src' },
        class_name: { type: 'string', description: 'the app to boot (default: the folder\'s one app)' },
        boot: { type: 'boolean', description: 'run the boot stage (default true)' },
        lint: { type: 'boolean', description: 'run the lint stage (default true)' },
        project_dir: { type: 'string', description: 'where the abaplint.jsonc is (default: the folder and up)' },
        params: {
          type: 'object',
          description:
            'start parameters for client->get_start_param( ), e.g. { "source": "demo" }',
        },
        timeout_ms: { type: 'number', description: 'boot timeout in ms (default 60000)' },
      },
      required: ['path'],
    },
  },
  {
    name: 'build_static',
    description:
      'Build a project folder as a STATIC SITE that runs the app with no server (the backend transpiled '
      + 'into the browser tab), into `out`. `self_contained: true` ships UI5 inside the site (no CDN access, '
      + 'a Claude artifact), cached between builds. `changes` names the files that differ from the build '
      + 'before. Serve `out` over HTTP.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'the project folder, e.g. src' },
        class_name: { type: 'string', description: 'the app the page starts (default: the folder\'s one app)' },
        out: {
          type: 'string',
          description: 'the site folder (default `site` beside the project folder)',
        },
        ui5: { type: 'string', description: 'OpenUI5 release, e.g. "1.136.11" (default the newest)' },
        minify: { type: 'boolean', description: 'minify the bundle (default true)' },
        self_contained: { type: 'boolean', description: 'ship UI5 in the site (default false)' },
        libs: {
          type: 'array',
          items: { type: 'string' },
          description: 'with self_contained: extra UI5 libraries, e.g. ["sap.ui.table"]',
        },
        languages: {
          type: 'array',
          items: { type: 'string' },
          description: 'with self_contained: text languages, first is the fallback (default ["en"])',
        },
      },
      required: ['path'],
    },
  },
  {
    name: 'migrate_report',
    description:
      'Convert the UI of a CLASSIC REPORT (selection screen, WRITE list, ALV) into an app class of '
      + 'the abap-cloud-gui addon; its logic is copied unchecked. Answers the files, a migration '
      + 'report with TODOs and the refusals. `deploy: true` also deploys, builds and starts it. For '
      + 'a new app use app_guide.',
    inputSchema: {
      type: 'object',
      properties: {
        source: { type: 'string', description: 'the report source (.prog.abap)' },
        texts_xml: { type: 'string', description: 'the report\'s .prog.xml for the real texts' },
        class_name: { type: 'string', description: 'class to generate (default zcl_ + report name)' },
        partial: { type: 'boolean', description: 'on refusals still return the draft' },
        deploy: { type: 'boolean', description: 'deploy, build and app_start it' },
      },
      required: ['source'],
    },
  },
  {
    name: 'backend',
    description:
      'Status, start, stop or restart the local backend. run_app starts it on its own; this is for '
      + 'diagnostics or to free the port.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['status', 'start', 'stop', 'restart'],
          description: 'default status',
        },
      },
    },
  },
  {
    name: 'remove_app',
    description:
      'Remove a deployed dev app from the sandbox (effective after build_backend). Without '
      + 'class_name: lists them.',
    inputSchema: {
      type: 'object',
      properties: { class_name: { type: 'string', description: 'the class to remove' } },
    },
  },
  {
    name: 'playground_link',
    description:
      'A LINK that runs the app in the person\'s browser (abap2UI5 browser playground, no system, '
      + 'no server), source in the URL fragment: nothing is uploaded. Use it to SHOW the person an '
      + 'app or hand over a reproduction. Takes `file`, a folder `path` or `abap_source`. The link '
      + 'IS the source.',
    inputSchema: {
      type: 'object',
      properties: {
        file: { type: 'string', description: 'the class file; the includes beside it come along' },
        path: { type: 'string', description: 'instead of file: a folder of ABAP objects' },
        abap_source: { type: 'string', description: 'instead of file: one class source' },
        class_name: { type: 'string', description: 'the class to start when there are several apps' },
        view: {
          type: 'string',
          enum: ['editor', 'app', 'full'],
          description: 'editor (default), app or full',
        },
      },
    },
  },
  {
    name: 'test_data',
    description:
      'Plausible ROWS for the tables of a project folder, from its .tabl.xml: `<table>.tabu.json` beside '
      + 'each. The local backend inserts them at boot, playground_link and build_static carry them.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'the project folder, e.g. src' },
        table: { type: 'string', description: 'one table (default: all)' },
        rows: { type: 'number', description: 'rows per table (default 12, max 500)' },
        overwrite: { type: 'boolean', description: 'replace an existing .tabu.json' },
      },
      required: ['path'],
    },
  },
  {
    name: 'report_issue',
    description:
      'Draft a GitHub issue for a defect in abap2UI5 or its tools - not in your own app - for the '
      + 'USER to file: a prefilled link, the markdown, and open issues that look the same. Posts '
      + 'nothing. Only once a minimal app (verify_app) shows the defect.',
    inputSchema: {
      type: 'object',
      properties: {
        repo: {
          type: 'string',
          enum: [
            'abap2UI5',
            'mcp-server',
            'docs',
            'app-template',
            'samples',
            'samples-controls',
            'samples-stack',
          ],
          description: 'where the defect is',
        },
        title: { type: 'string', description: 'one line: what is wrong' },
        what_happened: { type: 'string', description: 'what happened and what you expected' },
        reproduction: { type: 'string', description: 'the smallest app class or tool call that shows it' },
        version: { type: 'string', description: 'abap2UI5 release or this server\'s' },
        environment: { type: 'string', description: 'system release, ABAP Cloud, npm backend, UI5 version' },
      },
      required: ['repo', 'title', 'what_happened'],
    },
  },
  {
    name: 'flow_record',
    description:
      'Keep a walk through an app you verified with app_start / app_act as a test: the `steps` are run '
      + 'three times and written to `file` with what each screen showed, facts that differ between runs left '
      + 'out. flow_run, verify_app and verify_project replay it. Needs build_backend.',
    inputSchema: {
      type: 'object',
      properties: {
        file: { type: 'string', description: 'where to write it, e.g. flows/search.flow.json at the project root' },
        app: { type: 'string', description: 'the app class' },
        steps: {
          type: 'array',
          description: 'in order, as sent to app_act: { values?, event?, row?, args? }; [] for the start screen alone',
          items: { type: 'object' },
        },
        params: { type: 'object', description: 'start parameters, as app_start takes them' },
        values: { type: 'object', description: 'pending edits at the start, as app_start takes them' },
        name: { type: 'string', description: 'what the flow shows, in a few words' },
        ignore: { type: 'array', description: 'facts never to assert, e.g. ["texts", "fields./S/CREATED"]', items: { type: 'string' } },
      },
      required: ['file', 'app', 'steps'],
    },
  },
  {
    name: 'flow_run',
    description:
      'Replay recorded flows (*.flow.json) on the local backend: per step whether the screen still shows '
      + 'what was recorded, and the differences. `file` for one, `path` for a folder. Needs build_backend '
      + 'after the deploy.',
    inputSchema: {
      type: 'object',
      properties: {
        file: { type: 'string', description: 'one flow file' },
        path: { type: 'string', description: 'a folder of flow files, e.g. flows' },
      },
    },
  },
  {
    name: 'tool_help',
    description:
      'The full description of one tool and of each of its arguments - edge cases, defaults, what an '
      + 'answer field means. Ask it when a tool\'s short description leaves a question open or a call failed.',
    inputSchema: {
      type: 'object',
      properties: { tool: { type: 'string', description: 'the tool name, e.g. interact_app' } },
      required: ['tool'],
    },
  },
];

/** Every tool name, sorted — what tools/list must answer, in test-comparable
 *  form. Derived, never written out: the count and the names follow the array. */
export const TOOL_NAMES = TOOLS.map((t) => t.name).sort();
