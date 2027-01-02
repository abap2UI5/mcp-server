# The app tools

> Part of the agent documentation of mcp-server. [AGENTS.md](../../AGENTS.md) is the
> entry and holds the rules that always apply; this page is read when the work
> touches its subject.

Operating a running app without a browser (lib/appclient.mjs, lib/snapshot.mjs), the screen in the chat, and the vendored renderer.

## app_start, app_act, app_describe, app_list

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

## The screen in the chat — `lib/mcp-app.mjs`, `lib/adaptive-card.mjs`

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

## Vendored code — `lib/vendor/`, `scripts/vendor-adaptive-cards.mjs`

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
