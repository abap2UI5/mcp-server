# Changelog

## Unreleased

- **Starting a class the build does not hold says what to run.** `app_start`
  answered a class that was deployed but not built (or never deployed) with the
  framework's HTTP 500 and exception chain, `run_app` with a picture of its
  error dialog and `booted: true`. `run_app`, `interact_app`, `app_start`,
  `flow_record` and `flow_run` now refuse it at once: *deployed, but no build
  has seen it yet - run build_backend*. And a class deployed **again** since the
  build, which starts with its older code, is no longer silent: `staleBuild` in
  the answer (beside the snapshot in `app_start`).
- **`read_app` no longer calls a class stale for good.** Deployed again with the
  same text, it was newer than the build, `build_backend` found nothing changed
  and wrote nothing, and `read_app` went on advising `build_backend`. A build
  that finds nothing changed now settles it.
- **An argument under the name another tool uses for it is taken as meant.**
  Most tools take the class as `class_name`, a few as `class` or `app`;
  the source is `abap_source`, in `migrate_report` `source`. A call with the
  other spelling was refused with the list of arguments. It is renamed now when
  there is no doubt; a call that gives both is still refused.
- **The test suite runs on Windows.** The `windows` job
  failed 19 tests on its first run - none of them a defect of
  the server, all of them a reason nobody could tell: a `.gitattributes` now
  pins LF (a Windows clone checked the files out with CRLF, and the vendored
  renderer's recorded hashes, the manifests rendered from `server.json` and the
  bins' shebang lines no longer matched what was committed), and the tests
  that assumed POSIX paths, a `PATH` spelled that way, a path where Node takes
  a module specifier, or a process that can handle SIGTERM are portable or
  skip with the reason.
- **A wrong-typed argument is swept for every tool.**
  `test/wrong-arguments.test.mjs` calls each listed tool with its arguments
  swapped to wrong types, all null, nested lists and hostile values, and fails
  on an answer that carries an escaped exception instead of a sentence. The
  sweep found none in the 42 tools; it is there so that it stays that way.
- **`migrate_report { deploy: true }` works with the current abap-cloud-gui again.**
  The addon's runtime takes its utilities, popups and stores from
  [ui-toolkit](https://github.com/abap2UI5-addons/ui-toolkit) since its release
  1.153.0; this server still copied a list of files of the popups addon into the
  sandbox, and the build stopped on a popup class. The deploy now reads the
  addon's own list (`UI_KIT_OBJECTS` in its `scripts/ui-kit.mjs`) and copies
  those objects and ui-toolkit's `src/00` from a ui-toolkit checkout:
  `UI_KIT_HOME`, else `.deps/ui-kit` of the addon (where its own scripts fetch
  it), else `../ui-toolkit` beside it - and with none of them the server
  fetches ui-toolkit itself, with git at exactly the commit the addon pins,
  into its workspace (`uiKitFetched` in the answer; not under
  `A2UI5_MCP_OFFLINE`, not around a set `UI_KIT_HOME`), so cloning the addon is
  the whole setup. `setup_status` says beforehand which it will be
  (`repos.cloudGui.deploy`), in the sentence the deploy gives. The answer names
  the checkout it used, and says
  (`uiKitWarning`) when it is not at the commit the addon pins. **`POPUPS_HOME`
  is no longer read** - `UI_KIT_HOME` takes its place - and a checkout of the
  addon from before 1.153.0 converts as before but is refused for `deploy`,
  with that sentence. The `smoke` job clones abap-cloud-gui now, so these tests
  run in CI instead of skipping themselves.

- **`A2UI5_MCP_TOOLS`: a shorter tool list.** Every client sends the whole list
  with every request - about 32,000 characters. The variable narrows it to the
  groups a setup uses (`knowledge`, `project`, `view`, `deploy`, `backend`,
  `run`, `app`, `verify`) and to single tools, comma-separated;
  `knowledge,view` is about a third of it. `setup_status` and `tool_help` are
  always on, `setup_status` names what is switched off and what in the variable
  named nothing, and a switched-off tool is refused with a sentence that names
  the variable. Unset: every tool, as before.

- **`A2UI5_MCP_REMOTE_REF`: the GitHub mirror pinned.** Without a checkout the
  knowledge tools read the tip of each repository's `main`, so one release of
  this server answered differently from one day to the next. The variable
  names a tag, a branch or a commit per repository
  (`abap2UI5=1.152.0,docs=4f2a9c1`); a changed pin refetches at the next call,
  and `setup_status` shows the pins. Unset: `main`, as before.

- **The tool handlers left `server.mjs`.** Its `handle` was one `switch` of
  1,800 lines that nothing could call without starting the server. Each tool's
  handler is now a function in the module of its group (`lib/handlers-*.mjs`),
  registered in `lib/handlers.mjs` and called in-process by the tests;
  `server.mjs` is the wiring and the one guarded `tools/call` registration.
  No tool changes its answer.

- **CI every night, on Node 24 and on Windows, with ESLint and a skip gate.**
  The `smoke` job reads the siblings at the tip of their `main`, and a rename
  there was only noticed at the next push here: `ci.yml` now also runs on a
  schedule. `unit` runs on Node 22 and 24, a `windows` job runs the suite on
  Windows, `lint` runs ESLint
  (`npm run lint`), and `scripts/check-skips.mjs` fails `smoke` and `browser`
  on a test that skipped itself for a reason the job does not allow.

- **`AGENTS.md` is a core of 15 KB, and the rest is one page per subsystem**
  under `docs/agents/`. It was one file of 144 KB that every agent working on
  this repository read before its first line of code. The environment
  variables, a single running sentence there, are a table rendered from
  `server.json` (`docs/agents/environment.md`, `check:server-json --sync`);
  `test/tool-surface.test.mjs` holds `AGENTS.md` to a budget and to naming
  every page.
- **A project's symbolic links are not followed out of it.** The folder tools
  skip links while walking, but a table's rows (`data/<table>.tabu.json`) and
  the includes beside a class `file` are found by name and were read wherever a
  link pointed. Rows that leave the project are refused now, and an include has
  to be a `.abap` source by its target's name too. `test_data`, `save_to` and
  `flow_record` no longer write through a link. A project or package folder
  that is itself reached through a link works as before.
- **`build_static` can be repeated after a build that stopped, and leaves `.git`
  alone.** The marker of an earlier build was written last, so a self-contained
  build whose UI5 crawl failed left a folder the repeat refused as somebody
  else's. It is the first file now, and `changes` stays against the last
  finished build. A rebuild also deleted a repository made in the site folder -
  the one committed for GitHub Pages; it stays, and a folder holding only `.git`
  may be built into. Everything else in the folder goes, also when the marker
  cannot be read.
- **The pull-request preview comments on Y classes and says why something
  failed.** One changed app named `y*` refused the whole manifest, so the pull
  request got no comment. A failed build was "the build failed: " with nothing
  after it; the comment and the job's log carry the error line now. An app that
  started with an error shows the error beside its picture, as code - it is the
  pull request's text in the bot's comment, where a link, a mention or a `|` took
  effect. Changed apps past the first ten are counted instead of dropped.
- **A failing unit test says what failed in its first line.** `run_unit_tests` and
  `abap2ui5-unit` printed an ABAP exception as the JavaScript object it is - 30 to
  50 lines, the assertion's message and the two values last, where a long value
  or a deep stack pushed them past what an answer carries. `error` starts with
  `<class>: <text>` now, with the expected and the actual value (two long ones
  from where they start to differ), an exception class's own attributes, the
  previous exceptions and the stack; the answer is about half the size.
- **A unit test run that times out names the test it was in.** One method in an
  endless loop cost the whole run its answer. The error names the last test that
  started, how many ran before it and which of those had failed.
- **`test_data` writes values its fields can hold, and a row that does not fit
  fails the build.** A rating of DEC 3,2 was filled with 63.94, which SQLite
  stores and every SELECT on the table then dumped on; a byte string was text, an
  INT1 went past 255, and a table keyed by a short CHAR field (BUKRS, WERKS) got
  one row. A hand-written row whose value does not fit (a date as `2026-01-02`,
  text in a number) fails the build now, with row and field named. The client
  column is filled whatever its name: with `CLIENT` instead of `MANDT` it stayed
  empty, and a MODIFY of a row just read inserted a second one.
- **`call_handler` returns what the handler answered, and says why it failed.** A
  handler that raised answered "failed: Error" and carries the exception's class
  and text now; one whose own code could not create or cast an object was
  reported as not deployed. A binary body is base64 instead of mangled text, a
  redirect is the answer instead of being followed, `headers` has what the
  handler set, and a body without a method is refused instead of dropped. A
  handler in an endless loop is named after two minutes, with `backend
  { action: "restart" }` as the way out.
- **`abap2ui5-unit` fails on a path that is not there.** A misspelt or renamed
  path beside a good one was left out without a word: its tests did not run and
  the job was green on the other folder's. It is exit 2 now, before anything is
  installed - a workflow that lists a path it no longer has turns red.
- **`save` in `interact_app` writes the PDF an app shows.** The framework's page
  carries `connect-src 'self'`, so an iframe may show a `data:` or `blob:`
  document but a script may not fetch it, and the step ended in "Failed to
  fetch". A `data:` URI is decoded in the server and a `blob:` URL taken as a
  download; a backend URL is fetched in the page as before.
- **A failed `interact_app` step says what held the element back.** A control
  that was disabled, hidden, read-only or behind an open dialog was reported as
  "no element with the id ...", with the advice to give it the id it already had.
  A drag names its missing target, a `wait` its own `ms`, and a `screenshot` step
  of an absent element ends at `action_timeout_ms` instead of 30 s.
- **An event that dumps is reported with the exception's text.** `interact_app`
  said only "backend HTTP 500 for /"; the class, the event and the exception
  stood in the error dialog in the picture. The dialog is looked for after every
  action and its whole text reported, and a later call on a kept session whose
  app has stopped is no longer `ok`.
- **`a11y` no longer reports controls that Tab and labels do reach.** The Tab walk
  took a Calendar's several stops for the end of the page, gave up after 120
  stops and counted the page behind an open dialog, and each control it had not
  reached became a finding. What a walk cut at 300 stops did not reach is
  `keyboardUnchecked`, and an open dialog is checked on its own (`dialogOpen`).
  Inner controls of a StepInput or FacetFilter, the other radio buttons of a
  group and breadcrumb links are left out.
- **A pinned GitHub mirror no longer shares its directory with other refs.**
  The cache is per user and `A2UI5_MCP_REMOTE_REF` per server: two servers with
  different pins refetched the mirror at every call and now and then answered
  from each other's ref, and a pin to a ref that does not exist answered from
  the `main` cached there without a word. Each pinned ref has its own directory
  now (`abap2UI5@1.152.0`), and a ref GitHub does not have is an error that
  names the variable and the ref.
- **A refresh of the GitHub mirror no longer shows another server a cut-off
  file.** The mirror is shared by every server of the user, and one reading the
  guide while another refreshed it could read it empty and answer "nothing in
  the guide matches". Files are written beside their place and renamed over it.
- **A network's sign-in page is no longer mirrored as the guide.** A captive
  portal answers HTTP 200 with HTML; the mirror stored it as the guide and the
  catalogues, and for a day the knowledge tools answered "nothing matches". It
  counts as a failed download now: the copy that was there stays, and the
  message says what came instead.
- **A failed mirror download says why.** Node's "fetch failed" hid the reason.
  The message names the address and the reason, and the switch that helps:
  `NODE_USE_ENV_PROXY=1` (Node does not use `HTTPS_PROXY` without it) or
  `NODE_EXTRA_CA_CERTS`.
- **A system with a pinned certificate answers on its second connection too.**
  With `A2UI5_MCP_SYSTEM_CERT_SHA256` set, every connection after the first was
  refused as "not the pinned one: it presented SHA-256 (none)" until the server
  was restarted: node resumed the TLS session, and a resumed session carries no
  certificate to compare. Pinned requests keep no TLS session now.
- **A cancelled `system_write_class` leaves no lock behind, and a lost answer is
  not "nothing was written".** A cancel while the lock was being answered left
  the class locked with a handle nobody had read; the lock request is no longer
  cancellable, and a cancel that comes meanwhile unlocks without writing. A
  source the system may have saved but never confirmed is named in
  `maybeWritten`, and a create or a lock whose answer was lost says what may
  exist on the system.
- **A logon page in the place of an ADT answer is an error, not a success.** An
  ICF node with a form logon, or a gateway, answers ADT requests with HTML and
  a 200; `system_activate` read that as `activated: true`, `system_unit_tests`
  as `ok`, `app_list` as "no class matches". Each now says that a logon page
  answered and what the ADT services must accept.
- **Parallel calls after a 503 no longer send a wrong password several times.**
  Requests go one at a time until the system accepted the logon, because SAP
  locks a user after a few failures - but any answer except a 401 counted as
  accepted, so a 503 of a starting system let every parallel call send the
  wrong password. Only a 2xx counts now.
- **`system_write_class` says when a class it left as it was is still
  inactive.** Called again with the same source it answered only "already has
  this source", which read as done while the system ran the old version; it adds
  `active: false` and names `system_activate`. An activation that reports no
  error but lists inactive objects says what that means.
- **A folder's domains and table types are deployed with it.** `deploy_folder`,
  `verify_project`, `build_static` and `abap2ui5-unit` skipped `.doma.xml` and
  `.ttyp.xml`; abapGit leaves the type out of a data element that has a domain,
  so a table with such a field failed the lint and stopped the build ("is
  VoidType"). Without a project config the lint also refused every data element
  ("Object type DTEL not allowed"); the types these tools deploy are allowed
  there now.
- **A lint finding names the file it is in.** `deploy_folder` and
  `verify_project` listed a message and a line over all objects of the folder,
  and nothing said which one. Each finding carries `file`, left out only where
  it is the source of the one class linted.
- **The apps of a folder are found by what ABAP says, not by one spelling.**
  `deploy_folder`, `verify_project` and `build_static` missed an app with a
  chained `INTERFACES:` and every app that inherits `z2ui5_if_app` from a base
  class of the project, and took the abstract base class for the app to boot.
  `deploy_app` of such a subclass names the superclass and the folder tools.
- **The local classes beside a class file are deployed with it.** `deploy_app`,
  `lint_abap` and `verify_app` read `file` with its test include only, so a
  class using a local class of its `.clas.locals_imp.abap` linted clean and then
  failed at the boot ("Void type: LCL_VIEW"). `locals_def`, `locals_imp` and
  `macros` come along, named as `includesFrom`; one the class no longer has is
  taken out of the sandbox.
- **A flow whose step shows "Saved at <time>" replays green on the unchanged
  app.** A message whose text differed between the three recording runs was
  dropped whole, and the file then asserted that none comes: every replay
  failed. Only the text is dropped now (`notAsserted: messages.text`); the
  message must still come, and an extra one still fails the step. Record such a
  flow again.
- **A flow finds its row again when the row holds a timestamp or a generated
  key.** `rowIs` was the whole row of the first recording run, so a list with
  such a column failed every replay with "the row this step acted on is not in
  the table any more". It keeps the cells all three runs agreed on, with the
  index beside them where they fit several rows.
- **A recorded flow names fields by model path and actions by event name,
  whatever the step said.** `flow_record` wrote the ids of `app_act` (`f2`,
  `a3`) into the file, and they are per snapshot: with one new button before
  Save the replay pressed the new one, and could pass. Where several actions
  share the event name, `actionIs` (label, arguments, table) tells them apart,
  and a replay says when that action is gone. A step with a key `app_act` does
  not know is refused instead of recorded as a step that presses nothing. Flows
  recorded with ids should be recorded again.
- **One flow file with bad `params` fails alone.** It ended the whole replay -
  `flow_run` on a folder and `abap2ui5-flow` - with a sentence that named no
  file and without the results of the other flows. And `abap2ui5-flow --flows`
  without a folder is an error instead of the project's own folder.
- **Submitting an Adaptive Card fires the button that was pressed when several
  share one event.** `cardSubmitToAct` passed on the event name alone, and
  `app_act` takes the first action of that name: with a `SORT` button for ASC
  and one for DESC, "Down" sorted up. The arguments in the payload now tell
  which one it was; a payload without arguments maps to the event name as
  before.
- **`abap2ui5-flow` names the class the build does not hold.** A flow whose
  class is in none of the folders the bin was given was started anyway and
  failed with an HTTP 500 and the framework's exception chain. It fails with
  the sentence `flow_run` gives, plus the folders that were deployed.
- **The knowledge searches take a question as it is asked.** `examples`,
  `docs_search`, `capabilities`, `api_reference`, `pitfalls` and `app_guide`
  need every word of a query to match, so "how", a plural ("popups") or a pasted
  call (`client->popup_destroy( )`, `sap/m/Dialog`) was enough to find nothing.
  Filler words, the receiver and punctuation are dropped now, and a plural is
  read as its singular. A miss names the `closest` entries with the terms they
  carry and says which words occur nowhere; `capabilities` says that no entry
  is not a "no".
- **`docs_search` puts the page about the question first.** Pages that carry
  every term somewhere tied, and the tie went by path: "how do I show a popup"
  answered `advanced/` pages that mention the words, and the popup chapter was
  not among the first. The page whose title or file name, then headings, carry
  more of the terms comes first now.
- **A search for a name that left abap2UI5 answers its replacement.**
  `api_reference { query: "_bind_edit" }`, `examples { query:
  "z2ui5_cl_xml_view" }` and `addons { query: "z2ui5_cl_pop_to_confirm" }` found
  nothing and did not say why. On a miss they answer `removed` with what to
  write instead, from the documentation's list of deprecations.
- **A table cell is written to the property it is bound to.** `app_act` wrote it
  under its column name: a second column of the same property (`QTY_2`) sent a
  component the ABAP does not have and the value was lost silently. A cell of a
  structure in the row (`/T_TAB/0/ADR/CITY`) was "no field", and of two tables
  over the same rows only the first was looked at.
- **The snapshot describes what any control repeats per row.** Tiles in a
  FlexBox, a Carousel, Breadcrumbs, a bound IconTabBar or a PlanningCalendar
  were walked as if their template stood on the screen once: no data, and a
  press that asked for `row` and then refused it. Each is a table now, with row
  actions and editable cells. A table cell that is an HBox or VBox shows the
  controls inside it instead of `COL<n>: null`, and a button of a list inside a
  row asks for its argument instead of sending an empty one. A flow recorded on
  such a screen may need recording again.
- **Both ends of a range and a bound tab can be filled.** `app_act` refused the
  second value of a RangeSlider or DateRangeSelection with "no field", and the
  `selectedKey` of an IconTabBar was not offered at all, so its `select` event
  ran on the tab that was open before. Each is a field now (`<label> (to)`,
  `selected tab`).
- **The values of a detail screen are in the snapshot's texts.** The rows of a
  static list, a tile's header, a NumericContent and a read-only input over
  several values were missing without a word. A control in an InputListItem
  carries the item's label, and a static tile's action its header instead of
  `press`.
- **A project scaffolded without an app-template checkout passes its own gate.**
  The GitHub mirror dropped the byte order mark abapGit's sidecars start with,
  so `scaffold_app` on a plain npx install handed out a project whose first `npm
  run check` failed with `xml_bom`. The mirror now keeps every file as the
  repository has it.
- **`scaffold_app` answers the app class and the gates first, and never half a
  file.** The whole template was 13 answers and 570,000 characters, the first
  one without `abaplint.jsonc`, and the app-building guide arrived cut in the
  middle. The first answer is now what carries the project's names plus the
  gates' configs (about 42,000 characters); `more` says how `add_agent_setup` or
  `npm create abap2ui5-app` writes the rest without the agent reading it. A file
  over a whole answer is in `tooLarge` with where to copy it from, and a file
  that starts with a byte order mark is marked `bom`, with the command that adds
  it.
- **`report_issue`'s link works for a long report.** Only the reproduction was
  ever left out, so a console log in `what_happened` made a link of 20,000
  characters, and `cut` blamed a reproduction nobody gave. Every long text is
  shortened to what the link holds, and `cut` names what to paste from the
  draft.
- **`add_agent_setup` warns when a file you keep hides the setup.** A `CLAUDE.md`
  that does not name `AGENTS.md`, and an `.mcp.json` without the abap2UI5 server,
  were only listed as skipped. They are still never edited, but the answer now
  gives the line to add to each.
- **`verify_app` keeps its report when a stage throws.** A source the gates of
  `deploy_app` refuse, or a boot without a browser, ended `verify_app` in that one
  sentence: no `stoppedAt`, and the stages that had already run were lost, the
  build included. It is the stage's failure in the report now, in
  `verify_project` too, and so is a lint or a recorded flow that cannot start.
- **`remove_app` takes an interface or a table out of the sandbox too.**
  `deploy_folder` writes interfaces, tables, data elements, domains and table
  types, and one left broken stopped the build of every app with no way to
  remove it. `remove_app` removes each of them, lists them as `otherObjects` and
  names what it took in `objects`; a failed build names them with the call that
  takes them out.
- **The pull-request preview finds the apps the other tools find.** A changed app
  with a chained `INTERFACES:` or one that inherits `z2ui5_if_app` from a base
  class was in no preview comment, and a changed abstract base class was
  photographed as an app that fails. The playground link of an app on a base
  class carries that class too.
- **`lint_abap` keeps its class out of the dev sandbox.** It put the class there
  for the length of the lint. A second `lint_abap` of the class beside it
  answered a broken source as clean and left the class deployed, a `deploy_app`
  beside it was undone by the restore, and a `build_backend` beside it failed on
  the unfinished class. The warm lint reads the files, local includes too, from a
  temp directory now. Only the abaplint CLI fallback still needs them in the
  sandbox, and whatever deploys or removes waits its turn.
- **`lint_abap` lints a class that is no app.** It refused every helper class of a
  project with "source does not implement z2ui5_if_app", a check that belongs to
  `deploy_app`. For a class whose superclass is not in the sandbox, the hint says
  to deploy the folder that holds both.
- **`validate_view` no longer answers ok for an `xml` that is no view.** With the
  render gate off or not installed, a view still in its markdown fence, any other
  text, and a root without a namespace came back `ok: true`, because the property
  gate knew no control in them. The three view tools refuse both and say what a
  view starts with. A class whose view is an XML string or is built elsewhere
  says in `notes` that no view was checked, and `fix_view` on a clean source says
  there is nothing to fix.
- **Calls on one kept `interact_app` browser take turns.** Two calls on one
  `browser_session` ran at once, and a `close` took the page from under the other,
  which ended in "Target page, context or browser has been closed". They run in
  the order they came now, a close too. The 15-minute idle timer stands still
  while a call runs, a cancelled call ends at once instead of running out its
  action's timeout, and a page closed by a backend stop is said in words.
- **`save_to` that names a file says so** instead of "EEXIST: file already
  exists, mkdir ...".
- **What in a repeated template does not read the row stays a field.** An input,
  select or checkbox bound to an absolute path inside a FlexBox of tiles or a
  bound IconTabBar is described once and can be filled, as are a table of its own
  and its fixed texts. An action in it that reads no row fires without `row`.
- **Long numbers arrive as they were written.** `app_act` turned the string for a
  number field into a JavaScript number, so `"9007199254740995"` for a packed
  amount went out as ...996 and a long decfloat lost digits, without a word. Such
  a string is sent unchanged now; every other number is sent as before.
- **Flows recorded with an earlier version replay against the richer snapshot.** A
  table cell that is an HBox or VBox was recorded as `COL<n>: null`; that null
  states nothing now, and the columns that took its place are not held against
  the flow. A table shown both as a list and as tiles is compared by the list's
  rows. The same goes for a list inside a row, whose columns were recorded as
  null under their own names.
- **A class deployed while a build runs is no longer taken for built.** By its
  date it was older than the output, so `read_app` and `run_app` ran the code from
  before it without a word, and the `build_backend` that followed the deploy
  joined the running build and answered `built` without it. Each build records
  what it read from the sandbox now, staleness is a comparison of text, and a
  joined call whose sandbox has changed builds again. `staleBuild` also names a
  helper class, interface or table the app uses that changed since the build;
  deploying the same text again is no change.
- **`playground_link` opens the app, not its base class.** A folder whose app
  inherits from an abstract class started the abstract one, and one with a
  chained `INTERFACES:` was refused. The pull-request preview no longer puts an
  include that is a symbolic link into the link it makes.
- **A backend that does not start says why.** The error carried the last 500
  characters of the output, which were stack frames: a missing module was not
  named, and an app whose class constructor raises - it stops every deployed app
  from starting - was reported without its exception. It carries the beginning as
  well now, and the npm host names the ABAP exception, its text and the method it
  came from.
- **A build or lint cancelled during an npm install no longer breaks the
  workspace.** npm cannot pick up where a killed npm stopped, so every later
  `build_backend` ended with `ENOTEMPTY ... rename` until the release's directory
  was deleted by hand. Such an install has its `node_modules` removed now and is
  run once more.
- **A server that is killed takes its backend along.** The shutdown stops the
  backend, but a client that sends SIGKILL after a short grace period (or an
  out-of-memory kill) ended the server without one. The backend went on holding
  the port, and every start of the next session failed with "in use by another
  process", with no tool able to free it. The backend child ends now when the
  server's pipe closes, also while an app holds it in an endless loop
  (`lib/with-parent.mjs`).
- **Two app tools called at once no longer disagree about the backend.** It
  counted as running from its "Listening on", before the start had checked that
  the port is really its own: of two concurrent calls over a taken port, the
  first got the error and the second talked to whoever holds the port. The second
  joins the start in flight now. A start right after a stop is no longer answered
  with the stopped one.
- **A backend stuck in an app's endless loop is named instead of waited for.** A
  loop holds the one thread that serves, and neither a cancel nor a timeout ends
  it. `app_start` waited out its timeout, `run_app` did not come back despite its
  `timeout_ms`, and `backend status` said `"running": true`. A call that reuses
  the running backend refuses now after 10 s without an answer and names
  `backend { action: "restart" }`; the status says `"responding": false`.
- **`backend status` says how a backend that crashed ended.** An app that fills
  the heap takes the process down; the call saw "fetch failed", and the status it
  points to said `"running": false` and nothing else. It carries `lastCrash` (exit
  code or signal, time, the end of what the process printed) until the backend is
  stopped or built.
- **`run_app` and `interact_app` end, and say why, when the backend stops
  answering.** An app in an endless loop in its first roundtrip was reported as
  booted and `ok` with an empty picture, and a page the backend never delivered
  kept `run_app` from ever coming back, whatever `timeout_ms` said. `timeout_ms`
  covers the page, UI5 and the app's first roundtrip now: a slow one is waited
  for and its screen photographed, an unanswered one is an error that names the
  loop and `backend { action: "restart" }`, and `interact_app` performs no action
  on the empty screen. An event whose roundtrip is still unanswered at the end of
  the script is an error too.
- **A kept browser session cannot be held for good.** A page whose script loops, a
  `save` the backend never answers and a download that never ends each stop at a
  timeout now; the calls behind them, a `close` included, get their turn.
- **A large screen is cut once.** The snapshot was fitted to exactly the answer
  budget, the note about what was cut went on top, and the answer was cut again -
  the note then named more rows than the answer held.
- **A row button is refused only in the rows it is off in.** An `enabled` that
  reads the row (`{= ${STATUS} === 'A'}`, `{ENABLED}`) was evaluated without one,
  so the snapshot called the action disabled and `app_act` refused it in every
  row. A `visible` that reads the row was not looked at, so a button was fired in
  rows that do not show it. Both are checked against the row the call names now,
  and a refusal names the rows that work. The snapshot lists them in the optional
  `enabledRows`.
- **A mirror that lacks a file this version reads is fetched again.** After an
  update that mirrors one more file, or with a file lost from the temp directory,
  the mirror counted as fresh and the tool advised a `git pull` for a day.

## 1.6.1 - 2026-12-16

- **`test_data` writes `data/<table>.tabu.json` beside the project folder**, no
  longer beside the table: a rows file in the package folder goes to the system
  with the next abapGit pull, and an agent asked whether it may write one rather
  than do it. The browser playground reads that place already (`../data/` from the
  table's folder); `deploy_folder`, `verify_project`, `playground_link` and
  `build_static` read it now too. A rows file beside the table still wins.

- **`ui5: "oldest"` failed whenever the CDN listed a 1.71 patch it did not
  serve yet.** 1.6.0 took the newest patch of `versionoverview.json`; on
  2026-12-16 that was 1.71.83, which answered 404 while 1.71.82 was served, and
  every `"oldest"` / `"both"` run reported "UI5 did not load". The release is now
  the newest listed patch whose `sap-ui-version.json` the CDN answers (the four
  newest are tried). A release the CDN does not serve (`"1.71.0"` - the CDN keeps only
  the newest patches of a minor) is refused with that sentence and the way out
  (`"oldest"`), instead of a boot that reports "UI5 did not load".

- **`verify_project { ui5, a11y }`**, as `verify_app` has them since 1.6.0: the boot
  stage of a folder runs on another UI5 release (`"both"`: two pictures) and checks
  accessibility. The short texts of a few `file` and `format` arguments are shorter to
  make room in the `tools/list` budget.

## 1.6.0 - 2026-12-16

- **`run_app { ui5 }`: the app on the oldest and the newest UI5.** `"oldest"`
  (the newest patch of 1.71 - the CDN keeps only the newest patches of a
  minor; read from its versionoverview.json), `"newest"`, a release, or
  `"both"`: two runs, two pictures, and on the old one what failed to load.
  The page's unversioned CDN requests are pointed at the release; the
  answer names the release that ran (`ui5Version`). `verify_app` passes it
  to its boot stage. OpenUI5 from the CDN, not a system's SAPUI5: no
  SAPUI5-only library, not the system's patch level or theme.

- **`run_app { a11y }` / `verify_app { a11y }`: accessibility on the
  rendered app** (lib/a11y.mjs). On the control tree, not the DOM, and only
  what the app can fix from ABAP: an input-like control no Label refers to,
  an icon-only Button without tooltip, text below 4.5:1 where the app styled
  it (the theme's own contrast is counted, not listed), a control Tab never
  reaches. Each finding names the control, its id and binding and the fix.
  Chosen over axe-core by a run on the same page: axe reported the contrast
  and four `region` findings of UI5's page structure, and missed the
  unlabelled input and the icon-only button.

- **`test_data`: rows for the tables of a project.** An app that SELECTs
  from its own tables showed an empty screen everywhere this server runs it.
  `test_data` writes `<table>.tabu.json` beside each `.tabl.xml` - the
  browser playground's format - with values from the field's type and name,
  unique keys, the same rows on every call. `deploy_folder` carries the file
  into the sandbox (`<table>.tabl.rows.json`, outside the transpiler's input
  filter), the build inserts the rows after it created the tables (both
  layouts, the client from the runtime; a row naming a field the table does
  not have fails the build with the row named), `playground_link` carried
  `.tabu.json` already, and `build_static`'s bundle inserts them after its
  init (`seed.mjs`). The build fingerprint is `v2`: a build from before has
  no rows and is not answered as unchanged.

- **A boot that ended in the framework's error dialog is no longer `ok`.**
  `run_app`, `verify_app` and `verify_project` reported `booted: true, ok:
  true` while the page showed "Application Error" (a control UI5 does not
  have: `sap/m/Buton.js` 404) or "App Terminated" (a view UI5 could not
  parse) - UI5 was up and controls were on the page. The frontend's overlay
  (`.z2ui5ErrorDialog`) is now looked for after the boot and its text is the
  error; a UI5 module answered 404 is an error that names it, no longer a
  note about a theme.

- **A preview in every pull request: `pr-preview-build.yml`,
  `pr-preview-comment.yml` and the `abap2ui5-preview` bin.** For each app
  class a pull request changes, a comment with the browser-playground link
  and the running app's start screen before and after. Split in two
  reusable workflows so that the one running the pull request's code has a
  read-only token (`pull_request`, forks included) and the one with write
  access (`workflow_run`) treats its artifact as data - manifest and
  pictures checked field by field, the pull request number believed only
  when its head is the commit that was built. Pictures go to a branch of
  the repository; on a private repository the links (which carry the
  source) are left out unless `links: always`. Run locally on the flight
  demo; the workflows have not run on GitHub yet.

- **Recorded flows: `flow_record`, `flow_run`, the `flows` stage of
  `verify_app` / `verify_project`, and the `abap2ui5-flow` bin.** An agent
  checked every event of an app once with `app_start` / `app_act`, and then
  the knowledge was gone. A flow keeps that walk in a `*.flow.json`: the
  steps (values, the event by name, the row by its content) and per screen
  its essence - title, layer, field values, the events offered, table rows
  and counts, messages, texts. Recording runs the steps three times and
  asserts only what all runs showed; rows compare as a multiset; `ignore`
  takes the rest. A file of snapshot facts rather than a generated ABAP test
  class: the snapshot is what the agent verified, and a screen test in ABAP
  needs a client double the framework is retiring. Checked on the flight
  demo: a reordered table still passes, a changed popup title fails at that
  step with the expected and the actual title.

- **`build_static`: a rebuild is cheap and says what changed.** A
  self-contained site's UI5 was crawled from the CDN on every build (the
  site booted twice in Chromium) although it depends only on the release,
  the libraries, the languages and the namespaces the views name. That set
  is now cached in the workspace by exactly those, and a rebuild into the
  same folder keeps it in place (`ui5.cached`). The answer's new `changes`
  lists the files changed, added and removed since the build before - what
  a published copy needs again. The flight demo: 28 s for the first build,
  4 s after an edit, `changes.changed: ["app.js"]`.
  A UI5 script carrying a literal U+FFFD (sap-ui-core.js does) is stored
  with the `\uFFFD` escape: the artifact publisher refused the file.

- **The tool list is less than half its size; the long text is `tool_help`.**
  Every client sends `tools/list` with every turn, and it had grown to about
  72,000 characters of JSON - some 18,000 tokens in every request of every
  session, most of them edge cases an agent needs once. The descriptions
  now say what picks the tool and how to call it (about 30,000 characters
  for the whole list, the new tool included); nothing was dropped: the
  previous text of every tool and argument is kept in `lib/tool-help.mjs`
  and answered by the new tool `tool_help { "tool": "<name>" }`, and a
  failed call ends with a pointer to it. `test/tool-budget.test.mjs` pins
  the budgets so the list does not grow back.

- **New tool `playground_link`: an app as a link the person opens.** The
  server could show an app to the AGENT (`run_app`, a picture) and had no
  way to show it to the person the agent works for. abap2UI5/browser-
  playground runs a class in a browser tab, and its share link carries the
  source in the URL fragment - one version character, then base64url of the
  raw deflate of a JSON array of files. `playground_link` writes that link
  from `file` (the includes beside the class come along), a folder (`path`,
  at most 40 files) or `abap_source`: no build, no upload, an answer in
  milliseconds. The start class is first, as the playground wants it - the
  one named, else the one class implementing `z2ui5_if_app`, never a guess.
  `view` is editor, app or full; past 2000 characters `long` is true, where
  some chat clients cut a URL. A set the playground would open on its own
  sample instead (a name it does not take, an include without its class) is
  refused here. Checked against the playground itself: the link of a
  table-and-popup class booted there, showed its rows and opened the popup.

- **`run_app` and `interact_app`: `size` and `save_to`.** Both booted an app
  in a 1280x800 window and nothing else, so a phone layout could only be
  looked at as a reconstructed view (`screenshot_view`), never as the
  running app; and their pictures went to the screenshot dir under the
  temp folder, which the person the agent works for does not browse.
  `size: "390x844"` boots the app in a window of that size (a kept
  `browser_session` is resized, nothing reboots); `save_to: "<folder>"`
  writes the pictures - the final one and those of `screenshot` steps -
  into a folder of the caller's as well, created when missing, and the
  answer lists them under `saved`.

- **The snapshot reads a `parts` binding.** `{ parts: ['PRICE',
  'CURRENCY'], type: 'sap.ui.model.type.Currency' }` - how a price, a
  quantity with its unit or a date range is bound - was "computed in the
  browser": the table cell of `app_start` / `app_act` was `null` and a
  form showed the unit alone ("Price: EUR"). A parts list whose entries are
  paths is now its parts' model values with a blank between them
  (`"422.94 USD"` - the values, not the formatted text); one with a
  formatter, or an entry that is no path, stays computed. A unit that the
  number's binding already carries is said once, and a display control
  names its own first property as a table cell: an `ObjectIdentifier` is
  its `title` (it was its `text`, the line under it), so the column is
  named after the field the title is bound to.

- **`setup_status` says when the working directory is a checkout it does
  not read.** A checkout is found beside the server's own folder or through
  its env var, never by where the server was started - so a server started
  inside the framework repository answered `missing` (or a mirror) for the
  repository the agent was standing in. The entry now carries
  `workingDirectory` and a hint: what is read instead, the variable to set,
  and for the framework what it means - apps run on the published runtime,
  not on the sources in the working directory.

- **`file` instead of `abap_source`.** `validate_view`, `fix_view`,
  `screenshot_view`, `lint_abap`, `deploy_app` and `verify_app` take the
  path of the class file in place of its source: the class is read from
  disk - with the `.clas.testclasses.abap` beside it, where the tool takes
  test classes - so an agent that wrote the file does not send it again
  with every check, and what is checked is what is in the file. A path
  names a `.abap` file (or a `.xml` view for the three view tools), absolute
  or relative to the working directory or the workspace root; a link to
  another kind of file, a folder, an empty file and one over 2 MB are
  refused, and so is `file` together with `abap_source`. The answer says
  `readFrom`. The `abap2ui5lint.jsonc` above the file judges it
  (`configFrom: file`, after a `project_dir`). `fix_view` with `file` and
  `write: true` writes the corrected source back and answers `written`
  instead of `source`. `abap_source` is no longer `required` in the three
  schemas that said so; a call with neither is refused by name.

- **`build_static` can carry UI5: `self_contained`.** A static site loaded
  UI5 from the CDN, so it stayed blank wherever a page may load from nowhere
  but itself - under a content security policy that names no CDN (a Claude
  artifact), on an intranet without a route out. With `self_contained: true`
  the build runs the site once in a headless browser, keeps every UI5 file
  it loads under the site's `resources/`, adds the libraries the project's
  view namespaces name (and `libs`), the texts and locale data of
  `languages` (default `en`), and boots the site a second time with every
  other host refused: the answer carries `ui5` (`version`, `files`, `bytes`,
  `libraries`, `languages`, and `missing` / `notLoaded` when something was
  asked for and not there). The page of such a site asks for UI5's
  `.properties` texts as `.properties.txt` (an artifact host answers 415 to
  the real name), drops the preconnect to the CDN and sets UI5's
  `frameOptions` to `allow` - under `trusted`, which the framework's page
  asks for, UI5 locks a page that another origin frames, and every click
  lands on a block layer. Run end to end with a table-and-popup app: 27 UI5
  files (9.4 MB) beside the 5 MB bundle, opened in an artifact viewer with
  the search, the row click and the popup working and no request leaving
  the site. A build without the flag is unchanged.

- **`abap2ui5-unit` exits 2 when its narrowing runs nothing.** A `--class`
  naming a class without a `*.clas.testclasses.abap` logged "nothing to run"
  and exited 0, and a `--method` that no test method of the class answers to
  (a typo, the wrong local class) ran no test - and no failure is all pass -
  so a CI step narrowed to the wrong name stayed green. The first is refused
  before the install, like a `--class` that names no class; the second after
  the run, with `--method <name>: no such test method in <CLASS>`.

- **The unit runner goes on after a failing test, names the ABAP line, and
  runs one method.** The runner the transpiler generates has no `try`: its
  first failure ended the run, every test after it went unreported (the
  VS Code extension showed them as not run), and the failure carried only
  positions in generated `.mjs` files. `run_unit_tests` and `abap2ui5-unit`
  now run a copy whose method and class loops catch, report and carry on
  (teardown still runs after a failing test); a runner of a shape it does
  not know runs as generated and says `keepGoing: false`. New, beside the
  unchanged fields: `status` on each entry of `tests` (passed, failed,
  skipped), `failures` (every failure in run order, each with `error`,
  `fixture`/`before` for a failing class_setup, constructor or setup, and
  `file` + `line`: the first line of the statement in the test include it
  failed on - for an assertion, the `cl_abap_unit_assert` call - read off
  the stack through the build's source maps), `passed`, `keepGoing`, and
  `failuresCut` when a long red run does not fit one answer. `failed` is
  the first failure, as before, now with `file`/`line`; `tests` keeps every
  failing method but that first one out, so a reader that takes each entry
  other than `failed` as passed stays right. One method: `run_unit_tests`
  `method` (with `class_name`), `abap2ui5-unit --class <c> --method <m>`
  (`test_x` or `ltcl_y->test_x`). In `abap2ui5-unit --json` each class has
  its own first failure as `failed` and its `failures`; `notRun` only
  appears when the runner could not be made to go on.
- **`validate_view` and `fix_view` ask the client for its workspace
  roots.** Without a `project_dir` the lint config came from the directory
  the server was started in, else from the samples-controls corpus - and a
  client that starts its servers elsewhere had the agent's findings judged
  by another repository's `abap2ui5lint.jsonc`. A client that declares the
  MCP `roots` capability is now asked (`roots/list`): the first `file://`
  root that holds an `abap2ui5lint.jsonc`, else the first root, decides -
  its config or none, like a named `project_dir`. The order is
  `project_dir`, roots, working directory, corpus. The answer is kept until
  `notifications/roots/list_changed` (or 30 s for a client that announces
  no changes); a client without roots is not asked, and an error or a
  timeout (3 s, retried after a minute) falls through to the working
  directory - roots never fail a call. Both tools (and `verify_app`'s
  validate stage) now answer `configFrom` (`project_dir`, `roots`, `cwd` or
  `corpus`) beside `config`. `lib/roots.mjs`; `lintConfigOf` in
  `lib/repos.mjs`.
- The BSP sibling the server looks for beside itself is
  `customer-frontend-extension`, the name of abap2UI5-addons'
  `custom-controls-customer` since 2026-12-03; a checkout still under the
  old name is found too.
- **Breaking: windowed tables are removed.** abap2UI5 removed
  `z2ui5_if_client~window_bind_tab( )` after 1.152.0 (abap2UI5 #3160) - no
  backend on its `main` sends `MODEL.__WINDOW` or answers the reserved
  event `___ZZZ_WIN` any more - and the protocol drops the chapter and the
  snapshot extension (revision 0.11). The agent client follows:
  - `app_act` takes no `window` any more (the sandbox's and the system
    mode's): there is no window request, no sort or filter over rows the
    backend holds. An agent that sent `window` now sends an argument the
    tool does not know.
  - a table's snapshot carries no `total` and no `window` (and no
    `window.more`): `rowCount` is the rows the model holds and `truncated`
    is `rowCount > rows.length`, nothing else.
  - the action `@BINDING_CALL` is gone: a `BINDING_CALL` sort or filter
    wire is listed in `unsupported` as a frontend action that runs in the
    browser only, like every other `.eF(...)` wire.
  - the MCP Apps page has no "More rows" button, and `buildActCall` takes
    no `window`.
  - `lib/snapshot.mjs` no longer exports `WINDOW_KEY`, `WINDOW_EVENT`,
    `windowStateOf`, `nextWindowCount` and `BINDING_CALL_EVENT`.
  - **An older backend keeps working.** `MODEL.__WINDOW` of abap2UI5
    1.149.0 to 1.152.0 is a model key no control binds: it is ignored, the
    table is the rows the response carried, and nothing is sent back. Its
    remaining rows cannot be loaded through this client - upgrade the
    backend, where the app pages its rows with an event of its own.
  - Gone with it: the fixtures `window-agent` and `window-agent-p3` and
    the fixture app `zcl_agent_mcp_window`; `cgui-f4-06` (recorded on
    1.149.0, its value help bound with `window_bind_tab( )`) stays as
    recorded and is now the test that the key is ignored.

## 1.5.0 - 2026-12-01

- **Addon BSPs are served as a system serves them, to every browser.**
  `deploy_folder` no longer lists an addon's WAPA pages as skipped: the
  folder becomes a BSP root (`bsp` in the answer names the BSPs and where
  they are served), so an addon with its own custom control - a BSP under
  `src/01` - runs from wherever it was deployed. The npm host now answers
  `/sap/bc/ui5_ui5/sap/<bsp>/` itself, not only run_app's Chromium: an
  agent's own Playwright script against `backend start` got the framework's
  start page for those paths. A page is served without the blanks at the
  end of its lines - the 255-character padding abapGit stores, and a blank
  the source had before a line break, which a system drops as well.
- **interact_app: drag, screenshot, read, save, downloads, kept sessions.**
  New steps: `drag` (mouse down, move, up - to an element or by dx/dy, from
  a point inside the element: a canvas, a splitter, a sortable list),
  `screenshot` (a picture after any step, at most 5 per call), `read` (a DOM
  attribute or property into the answer - the `src` of an iframe) and
  `save` (the resource an element points at - a data:, blob: or backend
  URL - written to disk). A download the app offers
  (`cs_event-download_b64_file`) is written to disk too, and `files` lists
  every path, so a PDF or a spreadsheet the app produced is checked with
  ordinary tools. `keep_open: true` keeps the browser: the next call passes
  `browser_session` instead of `class_name` and goes on from that screen
  (at most 3, closed after 15 min idle, by `close: true` and by every
  backend stop).
- **verify_project**: verify_app for a folder - deploy_folder, the lint
  with the project's own `abaplint.jsonc` (its rules, syntax version and
  naming, the framework as the dependency), build, the unit tests of every
  class with a test include, the boot of its app - stopping at the first
  stage that fails.

- **build_static**: a project folder as a static site (GitHub Pages) - the
  framework and the folder's classes transpiled, bundled for the browser
  with esbuild (installed once into the workspace), the whole backend
  running in the visitor's tab and starting the app named; `ui5` freezes
  the OpenUI5 release. Built in: Node's zlib (pako) and crypto stand-ins,
  the frontend's `?z2ui5-bundle` scripts answered in the tab (a static host
  cannot), the endpoint with or without a project page's trailing slash,
  and the folder's BSP files served as files of the site.

  From the feedback of an agent that built a 16-object addon with a custom
  control and left the server for hand-written scripts at each of these.

- **abap2UI5-bench judges by linter 0.13.0** (`bench/`, not part of the
  package). Its lockfile held `@abap2ui5/linter` and `linter-render` at
  0.8.3, and `verify.mjs` requires the gate versions of the pinned
  app-template's lockfile, so the template pin moved with them: `templateRef`
  to app-template `bf956b2` (abap2UI5 1.151.0, linter 0.13.0, abaplint
  2.120.120, AGENTS.md with the guide's essentials and the full guide under
  `build-an-app`). Five references failed the newer gates and were fixed:
  `condense( ... ) IS INITIAL` is no valid operand (tasks 05, 11, 15, 18),
  and task 13 closed its popover with a roundtrip (`close-only-roundtrip`) -
  it uses `follow_up_action( cs_event-popover_close )` now. A new series:
  results from the old pin are not comparable.

## 1.4.0 - 2026-11-28

- **"May have run" says what a failed roundtrip ran.** A timeout or a
  cancel before the request body was handed to the socket (still
  connecting, in the TLS handshake, the pin refused) ran nothing: the
  system transport (`nodeRequest`) now marks such a failure `written:
  false`, and the session stays usable instead of out of sync. An answer
  that is not a 2xx - an ABAP dump's 500 - ran the event (`'did'`), as does
  an answer cut off after its status line and one over the system
  transport's 32 MB cap (now an AgentError marked `sent: 'did'`, it was
  "may have run"); a gateway's 502/503/504 may have. A refused logon (401)
  and a token layer that still asks for a token ran nothing. Before, only
  a transport error marked the session out of sync, so a 500 left it
  usable although the backend had run the event.
- **The release workflow pins npm** (`npm@12.0.2`, the version
  abap2UI5/linter publishes with) instead of installing `npm@latest` in the
  job that holds the publishing identity.
- **Deprecated: the `mcp-server` bin.** The package installs three bins, and
  `mcp-server` is a name any other MCP server's package may install as well -
  in one project's `node_modules/.bin` the last install wins, and a
  registration that runs `mcp-server` can start somebody else's server. It
  stays in every 1.x release (removing a bin is a major change, see 1.0.0
  below) and will be removed in 2.0.0. Register the server with the
  explicit bin, as the README, the VS Code extension and the app template
  already do: `npx --yes -p @abap2ui5/mcp-server abap2ui5-mcp`. The short
  form `npx --yes @abap2ui5/mcp-server` resolves through `mcp-server` and
  stops working with 2.0.0.
- **The release workflow mints an OIDC token only where one is traded.**
  `id-token: write` was granted workflow-wide, so the job that moves the
  floating major tag (`contents: write`) could mint one too; it is now on
  the `publish` and `mcp-registry` jobs only, and `publish` runs in the
  GitHub environment `release`, whose deployment rules decide which refs may
  publish.
- **hono 4.13.23 and @hono/node-server 2.1.11** (through
  @modelcontextprotocol/sdk) in the lockfile, past the advisories of
  4.13.13 and 2.1.1 (middleware bypass on mounted and static paths, a
  crash on a reset WebSocket upgrade). `npm audit --omit=dev` is clean.
- **CI runs the tests it skipped.** A `browser` job installs Playwright's
  Chromium and fetches the protocol commit the vendored renderer records,
  so `test/interact-browser.test.mjs`, `test/mcp-app.test.mjs` and
  `test/vendor.test.mjs` run in full, and the job fails when one of them
  still skips.
- **Tests that pass for the right reason.** A name-prefix sibling of a root
  (`<base>/box2` beside `<base>/box`) is pinned as outside it
  (`resolvedInside`); the system mode's write half has a case each for a
  lock that is neither local nor in a request, the test include created
  when the class metadata lists none, and the 60-character description cut.
  The speed tests of errorText, parseWire, the ternary argument and model
  markup ask whether the work scales linearly (n against 4n, the helper of
  abap2UI5/linter) instead of comparing against a wall clock a loaded
  runner exceeds; the joined-build cancel and the SIGKILL stop assert the
  order of events, and the bin-symlink test reports a skip instead of a
  pass where no symlink can be made.

- **lint_abap: abaplint without deploying.** The lint deploy_app runs -
  app-template's rules, the framework as the dependency, the project's
  @abaplint/cli - on a class that is only put into the sandbox for the lint;
  the sandbox is restored afterwards, a deployed class byte for byte, a new
  one gone (`snapshotClass` / `restoreClass` in lib/deploy.mjs). Syntax,
  unknown methods and classes, types - what validate_view, which checks the
  view, does not look at - while writing, and without leaving a class behind
  that fails every later build. Removed abap2UI5 API comes with its
  replacement.
- **report_issue: an issue drafted for the user to file.** For a defect in
  abap2UI5 or its tools, not in the agent's own code: a link that opens the
  repository's new-issue form with its fields filled in (abap2UI5,
  mcp-server, docs, app-template) or title and body (the sample
  repositories), the same text as markdown, and the open issues that look
  like it, from GitHub's public search. It files nothing (lib/report-issue.mjs).
  The instructions say when to use it; `.github/ISSUE_TEMPLATE/bug_report.yml`
  is new here, with the field ids the tool fills.
- **A backend stop waits for the backend to be gone.** stopBackend sent
  SIGTERM and returned, so `backend restart` and a build spawned the next
  backend while the old process still held the port - for good, when it was
  busy in a request or ignored the signal. It now waits for the exit, kills
  the process tree with SIGKILL after 3 s (inside the shutdown's 5 s), and a
  start waits for a stop in flight.
- **run_unit_tests waits for build_backend like a backend start does.** A
  run during a build loaded the output the build was replacing - on the npm
  backend apps/ is swapped for the fresh build at its end. It is now
  refused while a build runs, with the backend start's sentence (`build_backend
  is running — run the unit tests once it has finished (...)`).
- **A cancelled run_app / interact_app stops where it is.** An abort while
  the backend was starting, the browser launching or the context being made
  was not looked at until the boot had run its course - openPage attached
  its abort listener only after newContext, and an aborted signal fires no
  second time, so the context stayed open through a boot nobody waited for.
  openApp now checks the signal after every await, and openPage closes a
  context made under an aborted signal at once.
- **The app tools read at most 32 MB of an answer.** The default transport
  read the backend's answer whole (`res.text()`), so a backend or a proxy
  that streamed without end held the server's memory until the timeout. It
  now streams up to `RESPONSE_MAX_BYTES`, refuses a larger declared length
  unread, cancels the stream at the cap and says so - and holds the session
  like any answer that was not adopted. The system mode's network errors now
  keep their cause, so a refused connection there blocks nothing either.
- **An event that may have run is not reported as one that did not.** A
  timeout or a cancel after app_act had sent its POST said "nothing of this
  roundtrip was adopted" or "the backend did not answer", and an agent
  retried a non-idempotent event. Now the refusal says the request had been
  sent and the event may have run (ran, when the answer arrived after the
  cancel), and the session takes no further event or window request until
  app_describe resyncs it or a fresh app_start replaces it. A connection
  that was never made (`ECONNREFUSED`, no such host) blocks nothing.
- **A deeply nested view no longer breaks the session.** The snapshot's
  walk is recursive, and a view nested 2000 levels deep overflowed the stack
  after the client had already adopted the response: app_start never
  returned the id and every later call on the session threw. The tree is now
  cut below 256 levels (`MAX_VIEW_DEPTH`, named in `unsupported`), and an
  analysis that fails after a response was adopted names the session the app
  is at.
- **A row event argument cannot stall the server.** The
  `${$parameters>/P} ? <expr> : <literal>` argument was matched by a regex
  that backtracked cubically on a run of blanks: 3000 of them, in a wire the
  backend wrote, blocked the event loop for 6.6 s. It is now split by one
  linear scan (the head, `?`, the last colon outside a quoted string), and an
  argument longer than 4096 characters is asked for in `args` like any shape
  the client does not model.
- **call_handler: the HTTP handlers of an app, tested without a system.**
  An app is not only screens: a REST endpoint for a device, a webhook, the
  door a middleware polls are classes implementing `if_http_extension`,
  which a system serves through a service node in SICF. The npm backend
  now runs every deployed handler class at `/__a2ui5/icf/<CLASS>` - through
  the release's own `createHandler`, so `get_form_field`, the method, the
  body and `set_status` behave as for the framework's handler; nothing to
  configure, loopback only like every other request, a class that is not
  deployed or is no handler answers 404 with the reason. The new tool
  `call_handler` sends one request (method, path, query, body) and returns
  status, content type and body - an endpoint used to need a script that
  started its own express app around the backend
  (`lib/icf.mjs`, the host's banner names the route).

- **A dev app left broken no longer blocks every build in silence.** A
  deploy whose lint fails still writes the class, and every deployed dev app
  is built together - so verify_app of a clean app stopped at the build on
  an older one, and the answer named a file of another class with no word
  that it was another app. A failed build_backend now names the dev objects
  it stopped at and the `remove_app` call for each (`blockingDevObjects` in
  lib/deploy.mjs), and deploy_app's lint hint says the class is in the
  sandbox as it is until fixed or removed.
- **interact_app says why an element was not found.** A fill by `id: "f1"` -
  an id from app_start's snapshot, the natural one to reuse - waited ten
  seconds and answered "locator.evaluate: Timeout 10000ms exceeded.". A
  timeout now names the element, and a snapshot-shaped id is called one, with
  the two ways that work: the control's own id from the view, `text` or
  `selector` - or app_start / app_act (`actionError` in lib/browser.mjs).

- **api_reference answers what was asked, not everything that mentions it.**
  A query came back with every matching entry whole: `_bind` was 41,000
  characters (_bind and every method whose documentation says "bind"),
  `popup` 42,000. The entries whose NAME carries the query still come whole;
  the ones that only mention it in their documentation come as one line each
  under `mentionedIn` - name and first sentence - to ask for by name. When no
  name matches, nothing changes. Now `_bind` is 14,700 characters, `popup`
  3,400 (`splitByName` in lib/api.mjs).
- **examples ranks a term that stands as a word first.** "popup" led with
  the device model, found by `popup_close` / `popup_display` among its
  keywords; the popup samples came after. A term that is a keyword of its
  own or a word of the title now ranks before the same letters inside an
  identifier.
- **deploy_app and verify_app take the class name from the source.**
  `class_name` is optional now: left out, it is the class the source's
  `CLASS ... DEFINITION` defines (`classNameFromSource` in lib/deploy.mjs).
  An agent that sent only the source got "invalid class name ''"; a source
  without any class now gets a sentence saying so.

- **`run_app` photographs the app, not the frontend's empty shell.** The
  boot check (more than three UI5 elements on the page) is met by the
  frontend's own shell, before the app's first roundtrip is answered, its
  XML view built and the libraries the view needs loaded; the 600 ms after
  it covered a small app. A large view - a page of tables and a custom
  control - was photographed as an empty grey page and reported `ok: true`.
  After the boot, `run_app` and `interact_app` now wait until no request of
  the page has been in flight and the DOM has not changed for 300 ms (at
  least 300 ms, at most 10 s; a page that never quiets is photographed when
  the time is up, as before). New: `firstViewSettled` in `lib/browser.mjs`.
- **Start parameters for the tools that start an app.** `run_app`,
  `interact_app`, `app_start` (sandbox and system mode) and `verify_app`'s
  boot stage take an optional `params` object - `{ "source": "demo" }`
  starts `?app_start=<class>&source=demo`, what the app reads with
  `client->get_start_param( )`. Until now only the class could be named
  (`app_start` encoded `zcl_app&source=demo` into the class name), so an app
  that decides by a start parameter - a demo switch, a key to open, a mode -
  could only be run and operated on its default branch. A name is letters,
  digits and `_ - .` (at most 60), never `app_start`; a value a string, a
  number or a boolean (at most 1000 characters); at most 20 - refused naming
  what is wrong otherwise, and in `verify_app` before the deploy. The query is
  encoded, so a value cannot add a parameter of its own. New:
  `startParams` in `lib/args.mjs`; `appStartUrl` takes the query, and the app
  client's `start` appends it to the location's own `SEARCH`.

- **deploy_app names the replacement of removed API.** An app written from
  memory got `Method "_bind_edit" not found` from the lint and nothing else.
  A "not found" whose name is in the docs' deprecations.json (checkout, else
  the GitHub mirror) now carries `removed: { status, replacement, since,
  note }` - `_bind( )`, "delete the call", `z2ui5_cl_ui5_view_builder` - and
  the hint points at validate_view and fix_view. deploy_folder too
  (`lib/removed-api.mjs`).
- **api_reference puts the method that was asked for first.** A query was
  answered in source order, so `message_toast` led with `nav_app_leave`
  (whose documentation mentions a toast) and an answer cut at the budget
  could drop the method itself. Hits are now ordered by how well the NAME
  matches - exact, prefix, every term, docs only - source order within each.
- **add_agent_setup merges package.json as text, like the create package.**
  app-template's create/agent-setup.mjs (app-template#107) now inserts the
  missing entries into the project's package.json text instead of writing
  the parsed object back - key order, inline objects, CRLF and a `1.0` stay
  as the project wrote them. This server re-serialised, so the two executors
  of agentSetup wrote different bytes and test/agent-setup.test.mjs's parity
  test failed on main. `mergePackageJson` is now that file's code.
- **The repository's lockfile installs the linter users get.** It still
  held `@abap2ui5/linter` 0.8.5, the bottom of the peer range, so `npm test`
  and a local run validated against a linter without `obsolete-binder`,
  `obsolete-model-update`, `manual-init-flag` or the moved-view-builder
  message, while `npx` installs 0.13.0. Now 0.13.0.

- **The server tells the agent how to use it.** The initialize result now
  carries `instructions` (`lib/instructions.mjs`), which Claude Code, Cursor
  and the other clients put into the agent's system prompt: the order of the
  loop (setup_status, then capabilities / examples / app_guide /
  api_reference before writing, validate_view after a view change, deploy /
  build / run, pitfalls before finishing) and the old API names a model gets
  wrong most, with their replacements. An agent without an AGENTS.md - the
  plugin, `claude mcp add`, any project not made from app-template - had 32
  tools and no word on when to call which. System mode gets its own, shorter
  text.
- **Every tool carries MCP annotations.** `readOnlyHint`,
  `destructiveHint`, `idempotentHint` and `openWorldHint` for both surfaces
  (`lib/annotations.mjs`), so a client can run the 19 read-only tools without
  asking - in a cloud session each `examples` lookup went through the same
  approval as `remove_app`. `deploy_app`, `deploy_folder`, `remove_app` and
  `verify_app` are marked destructive; on the system surface `app_start` and
  `app_act` are too, since an event there runs on a real system.
- **The npm backend follows the project's pins.** `build_backend`, `run_app`
  and the rest took the registry's latest `@abap2ui5/node-runtime`, while the
  project's lint resolved against the release its `abaplint.jsonc` pins - a
  project on 1.149.0 was linted against 1.149.0 and booted on 1.151.0. The
  release is now `A2UI5_MCP_RUNTIME_VERSION`, else the project's pin, else
  the registry's latest, the order `abap2ui5-unit` already used; and the
  lint's `@abaplint/cli` is the project's own lockfile entry before
  app-template's. The project is the directory the client started the
  server in, or the new `A2UI5_MCP_PROJECT_DIR`. A pin before 1.145.0, which
  the package does not exist for, is skipped and named in `setup_status`
  (`projectPinNote`). `frameworkPinOf` moved from `scripts/ci-unit.mjs` to
  `lib/project.mjs` (re-exported there).

- **System mode: pin the system's certificate instead of accepting any.**
  `A2UI5_MCP_SYSTEM_INSECURE_TLS=1` was the only way to a system with a
  self-signed certificate, and it accepted ANY certificate while the Basic
  logon went out with every request - to whoever answered. The new
  `A2UI5_MCP_SYSTEM_CERT_SHA256=<fingerprint>` (colons and case do not
  matter, `openssl x509 -fingerprint -sha256` output is taken as it is)
  connects without CA verification and compares the peer certificate's
  SHA-256 on `secureConnect`, before the request - the logon included - is
  written: any other certificate is refused with both fingerprints and
  nothing sent (`CERT_PIN_MISMATCH`), on every request, a kept-alive
  connection too. The VS Code extension's per-origin pin, as an environment
  variable. A pin that is no fingerprint, a pin beside `INSECURE_TLS` and a
  pin on an `http:` URL are configuration problems. The blanket flag stays
  for the read-only mode: with `A2UI5_MCP_SYSTEM_WRITE=1` every write tool
  answers with the misconfiguration, unsent. `system_status` says what is
  active in `tls` (verified, pinned, unverified, plain http) and what is
  unsafe in `warnings`; the certificate error's sentence names the pin.
  New: `normalizeFingerprint`, `pinMatches`, `describeTls`, `isLoopbackHost`,
  `PIN_MISMATCH` and `nodeRequest`'s `pin` option in `lib/system.mjs`.
- **System mode: plain `http:` off the loopback is said, and the write
  tools refuse it.** Basic authentication over `http:` puts the password on
  the network in clear text with every request. The app tools still work
  there (an internal test system may have nothing else), but the
  configuration carries a warning `system_status` shows, and
  `A2UI5_MCP_SYSTEM_WRITE` refuses it like `INSECURE_TLS`. The loopback by
  address (`127.x.x.x`, `[::1]`) is exempt, as for `A2UI5_MCP_PREBUILT_URL`.
- **The password command's whole process tree ends on its timeout.**
  `A2UI5_MCP_SYSTEM_PASSWORD_CMD` runs through a shell, and the timeout
  killed that shell alone: the keychain lookup it had started kept running.
  The command is now a process-group leader on POSIX, tracked for the
  shutdown (`adoptChild`), and killed as a tree (`killChildTree`).
- **A prebuilt backend that could not be checked is not unpacked.** When
  the `.sha256` sidecar beside the archive answered anything but a 404 - a
  proxy's 500, a network error, a page that is no sha256sum line - the
  archive was unpacked unverified, with one line in the build log. Every
  release after 1.148.0 carries the sidecar, so for those a missing (404),
  unreadable or malformed sidecar now refuses the download the way a
  mismatch does (`reason: 'sha256 unverified'`), and the previous build
  stays; a mirror in `A2UI5_MCP_PREBUILT_URL` has to serve the sidecar too.
  Only a release up to 1.148.0 still unpacks unverified, and says so. New:
  `sidecarRequired`, `LAST_RELEASE_WITHOUT_SIDECAR` (`lib/runtime.mjs`).
- **`lib/runtime.mjs` is split into the modules it was made of** - no
  behaviour change. The 3,600 lines move verbatim, comments with their code,
  into `lib/sandbox.mjs` (checkouts, backend choice, sandbox, port),
  `lib/deploy.mjs`, `lib/lint.mjs`, `lib/build.mjs` (with the build log),
  `lib/prebuilt.mjs`, `lib/backend-process.mjs`, `lib/ui5-routing.mjs`,
  `lib/browser.mjs`, `lib/unit.mjs` and `lib/setup-status.mjs`;
  `lib/runtime.mjs` re-exports every one of them, so no importer changes
  (it additionally exports the few helpers the modules now share:
  `corpus`, `a2Local`, `npmRuntimeDir`, `devDir`, `shotDir`,
  `shotDirProblem`, `builtMarkerFile`, `recordCheckoutBuild`, `building`).
  AGENTS.md has the module map.

- **`run_app` and `interact_app` serve the controls of addons.** An app that
  used a control of abap2UI5-addons/custom-controls (`z2ui5_cci.cc.ScanInput`,
  `FloorPlan`, `Gauge`, ...) terminated at its first view: the frontend loads
  the control from `/sap/bc/ui5_ui5/sap/z2ui5_cci/`, the Node backend answers
  every such URL with its start page (HTTP 200), and the only trace was
  "ModuleError: failed to load z2ui5_cci/cc/ScanInput.js" on the screenshot -
  `errors` stayed empty. The page now answers those requests from the addon's
  abapGit BSP files (`<bsp>.wapa.<path>`, `/` written as `_-`, lower case) in
  a local checkout: `A2UI5_MCP_BSP_DIRS` when set (authoritative, separated
  like `PATH`), else the working directory and a `custom-controls` or
  `custom-controls-customer` checkout beside the server. Only files found by
  walking those directories are served - a request names an index key, never
  a path. A BSP that no checkout carries is reported in `errors` once, with
  the remedy; a file a carried BSP lacks, too. New: `lib/bsp.mjs`,
  `test/bsp.test.mjs`.

- **A repeating timer stays an action of the app snapshot.** A poll armed
  with `start_timer` and the repeat flag (the fourth `t_arg`) was listed by
  `app_start`/`app_act` only in the snapshot of the response that armed it.
  The browser arms such a timer again after every response, but the
  snapshot did not, so an agent could fire the first tick and then had no
  way to wait for what the poll was waiting for. The snapshot state now
  keeps a repeating timer the way the frontend does (`actions/ViewOps`
  `evStartTimer`, `state.timerRepeat`): it is listed in every later snapshot
  as `timer (<ms> ms, repeating)` until a `STOP_TIMER`, a plain
  `START_TIMER` that replaces it, or a response of another app. A plain
  timer still lasts one response. Tested in `test/snapshot.test.mjs`.

- **The scan field of custom-controls is a field of the app snapshot.**
  `z2ui5_cci.cc.ScanInput` (abap2UI5-addons/custom-controls, an
  `sap.m.Input` underneath) was listed as "custom control ... - not
  described", so `app_act` could fire its `submit` but not fill it - an app
  built around scanning could not be operated without a browser. It is now
  a text field like the `sap.m.Input` it extends: its `value` binding, its
  label, enabled and editable state. Other custom controls stay "not
  described"; `ADDON_FIELDS` in `lib/snapshot.mjs` is the list. Tested in
  `test/snapshot.test.mjs`.

- **`deploy_folder`: the ABAP objects of a folder into the dev sandbox in
  one call.** `deploy_app` takes one class, and only one that implements
  `z2ui5_if_app` - so an app with a helper class, an interface, a table it
  reads or a test double beside it could not be built at all without copying
  files into the sandbox by hand. `deploy_folder { path }` takes a local
  folder (a project's `src`, or one package of it) and deploys its classes
  with their includes and sidecars, interfaces, tables and data elements -
  the abapGit names `abap2ui5-unit` copies. All or nothing: every name goes
  through the sandbox's name gate and the own-object gate before the first
  file is written; symbolic links, `node_modules` and dot folders are
  skipped, at most 300 objects; each target stays inside the sandbox and is
  written with O_NOFOLLOW; a redeployed object loses the files the folder no
  longer has. Then the deployed objects are linted (deploy_app's lint, its
  findings filtered to them) and the apps among them are named for
  `run_app`. New: `folderObjects` and `deployFolder` in `lib/deploy.mjs`,
  `objectsMatcher` in `lib/lint.mjs`, `test/deploy-folder.test.mjs`.

## 1.3.0 - 2026-11-27

- **The linter peer range follows the linter: `>=0.8.0 <0.14.0`.** It ended
  at `<0.12.0`, so an install beside linter 0.12.x was refused with ERESOLVE
  and `npx -p @abap2ui5/mcp-server` brought 0.11.x. Checked against the
  linter at 0.13.0 (its `main`, as a sibling checkout): the suite here
  passes, and the linter's own `mcp-server smoke (unpinned consumer)` job ran
  green on that release.
- **System mode can write a class to the system - experimental, opt-in.**
  The mode could only operate apps; an agent with a gate-green class had no
  way to put it on the system. With `A2UI5_MCP_SYSTEM_WRITE=1` set in
  addition to `A2UI5_MCP_SYSTEM_URL`, three more tools are listed, over the
  ADT REST API: `system_write_class` (create or update a global class from
  `.clas.abap`, an optional `.clas.testclasses.abap` and the description of
  `.clas.xml` - lock, write the parts that differ, unlock; the class stays
  inactive), `system_activate` (the activation messages with abapGit file,
  line and column) and `system_unit_tests` (the class's ABAP Unit tests).
  **Only tested against the fake system of the test suite, never against a
  real SAP system** - the descriptions, the README, SECURITY.md and
  AGENTS.md say so. Conservative by construction: without the variable the
  tools are not listed and a call by name is refused unsent; only customer
  names are taken (`A2UI5_MCP_SYSTEM_WRITE_ALLOW`, default `^Z|^Y|^/\w+/`,
  narrows them), `Z2UI5_*` and SAP-owned names never; `package` is required
  and `transport` is required off `$TMP` - a request is never chosen or
  created, and a class sitting in another one is refused naming it; an
  existing class last changed by somebody else needs `overwrite: true`; the
  unlock is in a `finally` with a signal of its own; every answer states
  what was created, written and left unchanged. Not written: local class
  includes, other object types. `system_status` reports the write half
  under `write`. New: `lib/system-write.mjs`, `SYSTEM_WRITE_TOOLS` in
  `lib/system-tools.mjs`, the ADT endpoints of
  `test/helpers/fake-system.mjs`, `test/system-write.test.mjs`;
  `createSystemHttp`'s `send` takes a `jar` option (a conversation's own
  cookies - the logon, the gate and the breaker stay shared).

- **`addons`: is there an addon for this?** An agent building an app
  through this server never learned that github.com/abap2UI5-addons exists,
  and hand-built what an addon already is - a confirm, select, input or file
  dialog (`abap2UI5-addons/popups`, classes `z2ui5_cl_popup_*`), a user's
  table layouts (`layout-management`). The new tool reads the catalogue the
  addons site is built from (`src/data/catalog.ts` and
  `src/data/addons/<repo>.json` of abap2UI5-addons/abap2ui5-addons.github.io)
  live: without arguments every addon, grouped, one line each (`useWhen`,
  else the tagline, and the `entryPoints` app code calls); `query` ranks the
  addons against keywords - any term may match, weighted by the field it
  hits, words matched by their stem, paged with `offset`/`more`; `repo`
  answers one addon in full with its usage snippet and `install.order`, the
  abapGit repositories to pull with `dependsOn` resolved transitively (the
  framework first, a dependency outside the catalogue kept and marked), and
  the `npm run add-addon -- <repo>` hint for a project made from
  app-template. The three fields written for agents are optional upstream:
  without them the tool answers from the rest, and a missing `dependsOn` is
  read out of the requirements text and marked `dependsOnInferred`. Resolved
  like every sibling - `ADDONS_HOME`, `../abap2ui5-addons.github.io`, else
  the read-only GitHub mirror, whose file list follows the catalogue - and
  shown by `setup_status`. The `build-an-abap2ui5-app` prompt names it in
  its first step. New: `lib/addons.mjs`, `lib/addons-catalog.mjs`,
  `test/addons.test.mjs`, the `addons` entry of `lib/repo-dirs.json`.

- **The agent client speaks protocol 3 - abap2UI5 1.151.0 - and still
  protocol 2.** `lib/appclient.mjs` refused every answer of 1.151.0 ("the
  backend answered protocol 3, this client speaks protocol 2"), so
  `app_start`/`app_act` and every embedder (abap-cloud-gui's report2ui5
  runtime test, the browser playground's vendored copy, the VS Code
  extension) stopped working against the current release. The client now
  reads both wires by the number the response declares
  (`PROTOCOLS = [2, 3]`, `PROTOCOL` is 3; another number is refused as
  before): protocol 3's `S_FRONT.VIEWS` (`{ XML, OPT }` a display,
  `{ DESTROY: true }` a teardown, applied in slot order MAIN first,
  whatever the key order), `NAV` (read past: the client owns no URL) and
  `ACTIONS` (the follow-up actions, `T_CUSTOM` before); a slot `VIEWS`
  does not name stays, also on an app change - the backend states that
  teardown now. Protocol 2 (`S_ACTION.T_SYSTEM`/`T_CUSTOM`, the client's
  own teardown on an app change) is kept for systems on an older release.
  A section in the wrong shape is refused with a sentence. New pure
  exports of `lib/snapshot.mjs`: `protocolOf`, `viewChanges`,
  `followUpActions`, `SLOT_ORDER`; `applyResponse` and `rebuiltModels`
  take either wire, so an embedder that folds responses itself (the
  report2ui5 driver, the playground's mirror) needs no shim.
  - **The timer tick** of a `START_TIMER` carries `S_FRONT.TIMER: true`
    against a protocol-3 backend (which may answer an unchanged tick with
    the draft id it continued; the session keeps that id).
  - **The app-driven window** (`window_bind_tab( val total event window )`):
    `app_act { window }` and a `BINDING_CALL` sort or filter send
    `[path, event, "MORE", skip, top]` / `[path, event, "SORT"|"FILTER",
    "0", top, sorters, filter groups]` when the window state names the
    app's `EVENT` (or the backend speaks 3), with the list's order kept by
    the client per table and sent whole, as the UI5 list binding does; a
    window of 1.149.0/1.150.0 still gets `[path, count, sort?, filter?]`.
    A protocol-3 state without `EVENT` is refused - there is no event to
    name.
  - `test/fixtures/agent-app`: `zcl_agent_mcp_window` loads, sorts and
    filters its rows itself (the 1.151.0 `window_bind_tab`),
    `zcl_agent_mcp_pick` drops the removed `popup_model_update( )`; new
    fixtures `agent-p3` and `window-agent-p3` recorded against 1.151.0;
    every protocol-2 fixture is also folded as protocol 3 and must give the
    same state and snapshot (`test/snapshot.test.mjs`).
- **A cell of a table behind a data reference travels as its row delta.**
  An attribute `TYPE REF TO data` bound dereferenced is the model node
  `/<ATTR>/*`, so its cell path is `/<ATTR>/*/<row>/<field>`; `buildDelta`
  took the `*` for an unknown shape and shipped the whole attribute, which
  the backend never writes back into a windowed table (`window_bind_tab`) -
  the edit, or the pick of a `TableSelectDialog` over such a table, was
  dropped. The delta now goes on the `*` node, where the backend looks for
  it: `{ ATTR: { "*": { __delta: { <row>: { COL: value } } } } }`, as the
  UI5 frontend's `buildDeltaFromPaths` does from abap2UI5 #3026 on. A whole
  attribute queued by another path still wins, a structure or a value
  behind a reference still ships whole, and every other path is unchanged.
  `test/appclient.test.mjs` mirrors the four core specs, and the
  `cgui-f4-06` fixture is re-recorded against node-runtime 1.149.0 through
  abap-cloud-gui's runtime harness (its own value help over `MR_VIEW`): the
  pick goes out as `{ MR_VIEW: { "*": { __delta } } }` and lands.
- **The UI5 Web Components frontend is named by its new repository,**
  abap2UI5-addons/embed-webcomponent (was abap2UI5/frontend-webcomponent,
  moved 2026-11-17), in `lib/mcp-app.mjs` and AGENTS.md. Comments only; none
  of the vendored modules (`lib/{viewxml,snapshot,appclient}.mjs`) changes.

## 1.2.0 - 2026-11-17

- **The linter's 0.11 line is admitted.** The peer ranges on
  `@abap2ui5/linter` and `@abap2ui5/linter-render` are `>=0.8.0 <0.12.0`
  (were `<0.11.0`), so a project on linter 0.11.0 installs this server
  without an ERESOLVE. What 0.11.0 changed in `./rule` (`defineRule( )`
  without the card, `defineCard( )`) is a subpath this server does not
  import; the exports it does (`.` `checkFiles`/`screenshotFiles`,
  `./findings`, `./fix`, `./config`, `./properties`, `./render`,
  `./rule-docs` with `RULE_DOCS` still carrying `summary`, `detail` and
  `example`) are all there, and the full suite is green against 0.11.0
  tarballs of both packages installed as the peers (`AI_VIEW_CHECK_HOME`
  pointed at it, and without). `package-lock.json` keeps the linter it
  resolved before - only the range moved.
- **Windowed tables: the snapshot tells the truth, and `app_act` loads,
  sorts and filters them on the backend** (#70). abap2UI5 1.149.0's
  `window_bind_tab( )` sends the first rows of a table and the state under
  `MODEL.__WINDOW.<path>` (`TOTAL`, `COUNT`, `SIZE`); the client showed the
  window as the whole table (`rowCount` 4, `truncated` false), could not ask
  for more and listed the `BINDING_CALL` sort and filter buttons as
  browser-only. Now:
  - a windowed table's snapshot carries `total` (all rows the filter lets
    through) next to `rowCount` (the rows held), `truncated: true` while
    rows are missing, and `window: { size, more? }` - `more` names the
    `app_act` that loads the next window. Both keys are additive and only on
    such a table (snapshot v1 stays; docs/agent-snapshot.md "Windowed
    tables");
  - `app_act { session, window: { table, count?, sort?, filter? } }` sends
    the framework's window request `___ZZZ_WIN` - `[path, count]`, `[path,
    count, sort]`, `[path, count, "", filter]`, exactly as the UI5 list
    binding builds them - with the pending edits as its delta, and adopts
    the answer (new draft id, full model; the app's `main( )` does not
    run). `count` defaults to the next window, or one window after a sort or
    filter; a part left out is kept by the backend, `[]` clears it. A filter
    item is a condition `["COLUMN", "OPERATOR", value, value2?]` or a list of
    them (ORed); the items are ANDed. Unknown columns (matched without
    regard to case against the rows' and the template's columns, remembered
    across roundtrips), operators outside UI5's `FilterOperator`, a missing
    `BT`/`NB` bound and a count that is no positive integer are refused
    before anything is sent;
  - a `BINDING_CALL` sort or filter wire on a windowed table is the action
    `@BINDING_CALL` and sends the request the list binding sends for it;
  - cell edits stay `__delta` positions in the order held - pinned by a
    test that edits after a sort and checks the backend changed the row
    shown there;
  - the MCP Apps screen shows "n of total rows" and a "More rows" button
    (`app_act { window: { table } }`).
  Recorded against `@abap2ui5/node-runtime` 1.149.0 (`test/fixtures/agent/
  window-agent.json`, app `test/fixtures/agent-app/zcl_agent_mcp_window`),
  and run end to end in `test/agent-integration.test.mjs`. The vendored
  copies of `lib/{viewxml,snapshot,appclient}.mjs` (abap2UI5/protocol,
  playground, frontend-webcomponent, vscode-extension, cap2UI5) pick it up
  with a re-vendor; `lib/viewxml.mjs` is unchanged.

## 1.1.0 - 2026-11-16

- **The linter's 0.10 line is admitted.** The peer ranges on
  `@abap2ui5/linter` and `@abap2ui5/linter-render` are `>=0.8.0 <0.11.0`
  (were `<0.10.0`), so a project on linter 0.10.0 installs this server
  without an ERESOLVE. The exports the server imports (`.`, `./findings`,
  `./config`, `./rule-docs` and the shapes behind them) are unchanged in
  0.10.0, and the full suite is green against a 0.10.0 tarball installed as
  the peer (`AI_VIEW_CHECK_HOME` pointed at it). `package-lock.json` keeps
  the linter it resolved before - only the range moved.
- **`abap2ui5-unit --class` no longer misdiagnoses the classes it did not run.** Every other class with a test include had no `tests` in its result, and the summary read that as "a test include, but the runner found no test method - is the local class FOR TESTING?". `scripts/ci-unit.mjs` marks such a class `notSelected` and the summary lists it as not selected, the way the VS Code extension's results view already skips it.
- **`migrate_report` runs report2UI5.** abap-cloud-gui renamed its converter
  report2cloud to report2UI5 (`tools/report2ui5`) and narrowed it to the user
  interface of a report - the selection screen, the event blocks, the list,
  the ALV, the messages and the popups - with the logic copied as it is.
  `lib/migrate.mjs` loads `tools/report2ui5/lib` and falls back to
  `tools/report2cloud/lib` of a 1.0.0 checkout (`loadConverter`, formerly
  `loadReport2cloud`); the checkout is recognized by its report runtime
  class. The answer no longer has `release` (the converter checks no release
  state), the deploy note on missing tables no longer names them, and the
  tool description, `next` and the docs say what the converter now does. The
  refused fixture of `test/migrate.test.mjs` refused a `SUBMIT` the
  converter maps since before 1.0.0 - it refuses `SET USER-COMMAND` now, and
  the test passes against both checkouts.
- **A table bound to a dereferenced data reference is described.** abap2UI5 binds one as `{/MR_X/*}` and the model holds `{ MR_X: { '*': [...] } }`; `parseBinding` read the `*` as no simple path (a `composite`), so the snapshot left the table out with "rows not described". `SIMPLE_PATH` in `lib/viewxml.mjs` now takes `*` as a path segment - `getAt` already walked it as any other key.
- `test/npm-integration.test.mjs`: the two registry tests read the published release's layout - a release after 1.147.0 transpiles the dev objects WITH the framework (apps/ is a complete runtime served through its host.mjs, and the sandbox table is listed in the transpile line, not created at boot), so both assertions, written for the old layout, failed on every main run since 1.148.0 was published.
- **The prebuilt backend is verified before it is unpacked, and a plain-http
  mirror is refused.** The framework attaches `backend-<version>.tar.gz.sha256`
  beside the release archive (releases after 1.148.0); `downloadPrebuilt`
  fetches it, compares the download's sha256 and discards a mismatch with the
  previous build untouched - a release without the sidecar unpacks as before,
  with one build-log line saying it was unverified. `A2UI5_MCP_PREBUILT_URL`
  must be `https:` (the archive is code `run_app` boots): a plain `http:` URL
  off the loopback is refused before anything is fetched unless the new
  `A2UI5_MCP_PREBUILT_INSECURE=1` says the network is trusted. `tar` unpacks
  with `--no-same-owner`, so a root run keeps the checkout's ownership.
- **npm runs without a shell on Windows.** `npmCommand` runs npm as
  `node npm-cli.js` (the program behind `npm.cmd`, found beside `node.exe`),
  so no argument ever reaches cmd.exe; the quoted `.cmd` path remains only
  for a Node installation that keeps no `npm-cli.js`.

- **Listed in the Smithery and Glama directories, from the repository.**
  `smithery.yaml` is the Smithery listing: the README's stdio start command
  (`npx -y -p @abap2ui5/mcp-server abap2ui5-mcp`) and a `configSchema` with
  one optional property per environment variable `server.json` lists, same
  name and description - rendered from `server.json` by
  `scripts/check-server-json.mjs --sync` (which `npm version` runs), so the
  two cannot disagree; `glama.json` claims the Glama listing for the
  organization (the schema URL and the maintainers, which is all Glama
  documents). `npm run check:server-json` and `test/server-json.test.mjs`
  now fail when either file drifts from `server.json` or from `package.json`
  (`name`, `version`, `mcpName`, the `abap2ui5-mcp` bin), and the test
  pins that every variable `server.json` lists is read by the source and
  every `A2UI5_MCP_*` the source reads is listed. RELEASING.md gains the
  by-hand registry publish (`mcp-publisher validate`, `login github`,
  `publish`) and the one-time listing steps on smithery.ai and glama.ai;
  the README names the three catalogues under the install buttons. Nothing
  was published: the listings follow the next tag, and the directory
  claims are manual steps on each site.

- **The npm backend transpiles the dev apps WITH the framework, from the
  `@abap2ui5/node-runtime` release after 1.147.0 on.** Such a release
  records its express-icf-shim commit (`abap2ui5.expressIcfShim`) and
  writes an entry point into a host's own output; `build_backend` then
  transpiles the sandbox and the package's `downport/` in one run, with
  open-abap-core and express-icf-shim at the recorded commits, into
  `apps/` - a complete runtime of its own, served through its `host.mjs`,
  its unit-test runner and its `init.mjs` (which creates every table)
  unchanged. Nothing is rewritten and nothing of the package's `output/` is
  loaded: one transpile, one transpiler version, as the transpiler's
  maintainer asked for in abaplint/transpiler#1999 (closed). A changed
  build takes about 16 s instead of 8; a build nothing changed for is still
  not made. Releases up to 1.147.0 build as before. The build result gains
  `full` and `expressIcfShim`, the build record `layout: "full"`.

## 1.0.0 - 2026-10-11

**1.0 is a stability promise, not a feature release.** This server's tool
names and result shapes are a contract with every agent configuration that
registers it (RELEASING.md, "What a release is for"); from 1.0.0 on that
contract follows semantic versioning, so an unpinned `npx` registration -
the form the README, the VS Code extension and the app template all use -
does not break an agent setup between two 1.x releases:

- **Major** (2.0.0): a tool, resource URI, prompt, bin or GitHub Action input
  removed or renamed; a tool argument removed, renamed, retyped or made
  required; a field of a tool result removed, renamed or retyped, or an
  answer that was a JSON object no longer being one; an environment variable
  removed or renamed; a Node.js floor raised.
- **Minor**: a new tool, resource, prompt, optional argument, result field or
  environment variable; a new backend or mode; the linter peer range moving
  to the linter's next minor.
- **Patch**: fixes, and the wording of tool descriptions, hints and messages.

What the promise does NOT cover, because this server bundles no content: the
documents it serves (the guide, the client interface, the pitfall catalogues,
the capability map, the sample catalogues, the docs) are read live from the
abap2UI5 repositories and change when they do, and the backend runs the
`@abap2ui5/node-runtime` release the npm registry names unless
`A2UI5_MCP_RUNTIME_VERSION` pins one. Human-readable text - a description, a
degradation message, a hint - is for the agent to read, not to parse.

What 1.0 contains:

- **30 tools.** `setup_status` (what works on this machine right now, and
  why not); the knowledge half - `capabilities`, `examples`, `read_example`,
  `app_guide`, `api_reference`, `generation_rules`, `scaffold_app`,
  `docs_search`, `pitfalls`, `scope_of`; the project's own setup -
  `add_agent_setup`; the cheap view half, seconds and no backend -
  `validate_view`, `fix_view`, `screenshot_view`; the dev sandbox -
  `deploy_app`, `read_app`, `remove_app`; the expensive half on a real
  transpiled backend - `build_backend`, `build_log`, `backend`, `run_app`,
  `interact_app`, `run_unit_tests`, and `verify_app`, the whole loop in one
  call; operating a running app without a browser - `app_list`,
  `app_start`, `app_describe`, `app_act`; and `migrate_report`, a classic
  ABAP report as an abap2UI5 app class.
- **Six resources** (`abap2ui5://guide`, `abap2ui5://api`,
  `abap2ui5://capabilities`, `abap2ui5://generation-rules`,
  `abap2ui5://pitfalls/abap`, `abap2ui5://pitfalls/view`) plus the
  per-chapter template `abap2ui5://guide/{chapter}`, the MCP Apps screen
  `ui://abap2ui5/app-screen` the app tools render into, and **two prompts**,
  `build-an-abap2ui5-app` and `port-a-ui5-sample`.
- **No checkout needed**: the knowledge tools fall back to a read-only GitHub
  mirror, and the expensive half runs on `@abap2ui5/node-runtime` without a
  framework clone; a sibling checkout or a set `*_HOME` variable still wins,
  and a misconfigured one is reported, never worked around.
- **Three bins** - `mcp-server`, `abap2ui5-mcp`, `abap2ui5-unit` - and the
  composite GitHub Action `abap2UI5/mcp-server@v1`, which runs an app
  repository's ABAP Unit tests without an SAP system. The release workflow
  moves the floating major tag to `v1` with this release; `v0` stays at
  0.3.0, so a workflow pinned to `@v0` keeps working and moves to `@v1` when
  its owner decides to.

- **Listed in the official MCP Registry as `io.github.abap2UI5/mcp-server`.**
  `server.json` describes the npm package (stdio, `npx`) and every
  environment variable the server reads - all optional, none with a default,
  because a set variable is authoritative here. `package.json` carries the
  `mcpName` the registry checks npm ownership by, and the release workflow
  publishes the listing after the npm publish, in a job of its own, logged in
  with GitHub OIDC (no secret) through a pinned, checksum-verified
  `mcp-publisher`. `npm run check:server-json` (CI, the release workflow and
  `npm test`) fails when `server.json`'s versions, package name or registry
  name drift from `package.json`, or when its variable list and the code
  disagree in either direction; `npm version` keeps the versions in step by
  itself (the new `version` script).
- **One-click install in the README**: VS Code and VS Code Insiders badges, a
  Cursor badge and the direct `vscode:` / `cursor://` links beside the
  `claude mcp add` line - all registering `npx --yes -p @abap2ui5/mcp-server
  abap2ui5-mcp`, which `test/install-links.test.mjs` decodes from every link
  and holds against the registration the README shows in clear - and the
  Claude Code plugin (`/plugin marketplace add abap2UI5/abap2UI5`, `/plugin
  install abap2ui5@abap2ui5`), which bundles the framework's agent skills with
  this server.
- **The linter is a declared peer dependency, and `npx -p @abap2ui5/mcp-server`
  brings it along.** The server had no dependency on `@abap2ui5/linter` at
  all: the registration every document gives installed a server whose
  `validate_view`, `fix_view` and `screenshot_view` were dead unless the user
  also typed `-p @abap2ui5/linter -p @abap2ui5/linter-render` (the VS Code
  extension 0.30.1 grew a warning for exactly this). `package.json` now names
  `@abap2ui5/linter` as a regular peer at `>=0.8.0 <0.9.0` - npm 7+ installs
  a non-optional peer by itself, for `npm install` and for `npx -p` alike,
  hoisted beside the server where the sibling lookup already finds it, so
  the plain one-liner carries the property gate (1.9 MB) - and
  `@abap2ui5/linter-render` as an optional peer in the same range: the
  compatible range is declared, the 123 MB of UI5 behind the render gate is
  not installed for you (npm never installs an optional peer); add
  `-p @abap2ui5/linter-render` for `screenshot_view`. The resolver gained a
  last candidate after the checkout siblings, the project's and the server's
  own `node_modules`: the `@abap2ui5/linter` Node's own module resolution
  finds from the server's location, for a hoist the explicit paths cannot
  name. `test/view-check-install.test.mjs` pins the npx layout, a nested
  install, that deeper hoist and the project's own devDependency against
  copies of `lib/`. The missing-linter hints and the README say what npm
  installs and what it only declares.

- **`add_agent_setup`: an existing project set up for AI work.** What
  `npm create abap2ui5-app -- --agent-setup` does, for any MCP client's
  agent: app-template's `template.json` `agentSetup` key, executed over the
  project directory the agent names (`project_dir`; the server's working
  directory by default, when it has a `.git`, `.abapgit.xml` or
  `package.json`) - AGENTS.md, CLAUDE.md, the agent skills, `.mcp.json`, the
  `.claude` allowlist, `abaplint.jsonc` and `abap2ui5lint.jsonc`, the CI
  workflow and the scripts it runs. A file the project has is never
  overwritten (skipped, and named); `package.json` and `.gitignore` are
  merged and only gain entries, every value kept that differs from the
  template's a warning; the configs follow the project's `.abapgit.xml`
  `STARTING_FOLDER`, and nothing is written into that folder; a second run
  changes nothing; `dry_run` answers the same report and writes nothing. The
  answer: `written`, `merged` (with what was added), `skipped` (with why),
  `warnings` (kept values, an `abaplint.json` beside the new `abaplint.jsonc`,
  a missing source folder, the framework pin `check:pin` would fail on) and
  `next`. The template comes from the checkout or the read-only mirror, as
  for `scaffold_app`; every path it lists is checked before anything is
  written (a plain relative path, a shared file of the template, outside the
  source folder - else the whole call refuses), a symbolic link is never
  written through, and the file system root, the home directory, the
  server's installation, the template, the mirror cache and the workspace
  are refused as targets. A tool of its own rather than an option of
  `scaffold_app`, which hands a NEW project back and writes nothing.
  `lib/agent-setup.mjs` ports the template's `create/agent-setup.mjs`
  planner; `test/agent-setup.test.mjs` drives the tool over stdio (a fresh
  directory, an existing project skipped and merged, another
  `STARTING_FOLDER`, idempotence, the refusals, symbolic links, the pin
  check) and compares its plan byte for byte with the create package's when
  an app-template checkout is beside this repository.
- **Every abap2UI5 app is agent-operable: `app_list`, `app_start`,
  `app_describe`, `app_act`.** `interact_app` drives an app with CSS
  selectors in a headless Chromium and answers with a picture; the new tools
  speak the abap2UI5 JSON protocol itself against the local backend - the app
  start, the event with its arguments, the model delta of what was typed,
  exactly as the UI5 frontend sends them - and answer with an **agent
  snapshot v1**: the fields an agent may fill (model path, label, kind,
  value, choice values, required, editable), the actions it may fire (event
  name, static arguments, row-dependent ones as `$row:FIELD`), the tables
  (columns, the first rows, selection mode, editable cells), the messages
  (toast, message box, MessageStrip, value states, the app's message table)
  and some static text, from the view XML of every open slot (main, nested,
  popup, popover) and the model. An act is validated against the snapshot
  before anything is sent - an unknown event, a field that is not on the
  screen or not editable, a choice outside its values is refused naming what
  is allowed; values without an event stay pending, as typing does in the
  browser; the popup close the browser performs alone is `@CLOSE_POPUP`.
  `app_describe` answers from the last response kept, no roundtrip.
  `lib/snapshot.mjs` (pure: the frontend's slot and model bookkeeping, and
  the snapshot), `lib/viewxml.mjs` (the view, binding, expression and
  event-wire parsers) and `lib/appclient.mjs` (the roundtrips, sessions and
  validation); the linter's UI5 metadata, when it resolves, classifies
  controls the snapshot has no entry for. The shape is shared with the VS
  Code extension and the ABAP agent addon: `docs/agent-snapshot.md` is its
  reference, including where it deviates from the contract it started from
  (no `/XX/` two-way prefix in the current protocol, pending values,
  `selectionField`, `@CLOSE_POPUP`) and what it cannot see yet.
  `test/snapshot.test.mjs` and `test/appclient.test.mjs` run on eleven
  recorded sample sessions (`test/fixtures/agent/`, real request/response
  pairs of abap2UI5/samples apps on `@abap2ui5/node-runtime` 1.146.0) - the
  replay insists on the exact request the real run sent;
  `test/agent-integration.test.mjs` operates a form, a table with a row
  action and selection, and a popup on the published runtime, through the
  client and through the server over stdio (network-gated like
  `test/npm-integration.test.mjs`).
- **The app client embeds without wrappers.** `createAppClient` takes
  `transport` (one roundtrip: the serialized request with its headers,
  timeout signal and the draft id it continues in, `{ status, headers?,
  body }` out), `location` (the app start's ORIGIN/PATHNAME/SEARCH),
  an optional `generation` (absent: no restart detection) and `backendHint`
  (the words after "the backend did not answer (...)"). The defaults are the
  local backend's, so the MCP server's requests and refusals are unchanged
  (the recorded sessions replay as before); the VS Code extension, which
  vendors the client for a real SAP system, drops the request rewriting and
  message patching it needed. `docs/agent-snapshot.md` "Embedding the
  client" is the reference; `test/appclient.test.mjs` covers every option.
- **`migrate_report`: a classic ABAP report as an abap2UI5 app.** The source
  of a report (and optionally its `.prog.xml` text pool and the class name)
  in; the class of the abap-cloud-gui addon out - `INHERITING FROM
  z2ui5_cl_cgui_report`, the selection screen as `selection_screen( )`, the
  event blocks as its methods, the list as `write( )`, the ALV as `alv( )` -
  with the migration report (TODOs, unreleased tables and APIs with their
  successors, what was not carried over, every mapped construct) and the
  refusals (`file:row:col` and the reason; no class unless `partial`). The
  converter is the addon's `report2cloud`, imported from an abap-cloud-gui
  checkout (`ABAP_CLOUD_GUI_HOME` or `../abap-cloud-gui`, `npm ci` done) -
  not bundled, not on npm, and reported with the clone command when it is
  missing (`lib/siblings.mjs`, `setup_status` lists it). `deploy: true`
  writes the class with the addon's `src/01` and the popups it calls into the
  dev sandbox, builds the backend and answers `app_start`'s snapshot of the
  selection screen, stage by stage like `verify_app`. `lib/migrate.mjs`;
  `test/migrate.test.mjs` converts a fixture report and a refused one (skipped
  without the checkout) and runs the deploy on `@abap2ui5/node-runtime`
  through Execute (behind the network gate).
- **Agent snapshot: selection dialogs and message lists.** `SelectDialog`
  and `TableSelectDialog` are tables now (`control` names them,
  `selectionMode` from `multiSelect`, the dialog's `title` titles its layer),
  and their `confirm` is a row action: `app_act({ event, row })` picks the row
  as a click does - its `selectionField` (`selected="{ZZSELKZ}"`) set, the
  other rows' cleared in single select, all sent as the model delta - and
  fills the confirm's `$parameters` from the selected rows
  (`selectedItem`, `selectedItems`, `selectedContexts`). The row-valued
  parameters of table row events (`listItem`, `rowIndex`, `rowContext`,
  `rowBindingContext`, a row action item's `row`) are filled from `row` too,
  for the shapes views write (`.getBindingContext().getProperty('X')`,
  `.getPath()`, `.get<Prop>()`, `.getCells()[n].get<Prop>()`, the `? :`
  guard); paths follow UI5's JSONModel, so `selectedContexts[0]/sPath` is
  `null` as in the browser. Anything else is refused naming `args[i]`. The
  items of a `MessagePopover` / `MessageView` are messages with `source`
  `popover` / `messageview` and the optional `subtitle` and `description`.
  All additive - `snapshotVersion` stays 1, and `docs/agent-snapshot.md` now
  says what may change within a version. New recorded sessions: samples-
  controls 623 (SelectDialog), samples 452 (MessageView, MessagePopover) and
  two abap-cloud-gui report2cloud reports (the F4 TableSelectDialog of the
  popups, the message popover); the agent integration test picks a row
  through `app_act` on `@abap2ui5/node-runtime`.
- **The agent client follows the protocol's frontend rules** (abap2UI5/protocol
  frontend suite, adapter `agent`: 53 pass / 5 MUST failures / 3 warnings
  before, 61 pass / 0 / 0 now; the 20 skips are capabilities a client without
  a browser does not have). `lib/appclient.mjs`: a response declaring a
  `PROTOCOL` other than 2 is refused whole - its draft id, view and model -
  with both numbers named (an absent one is let through); the last
  `sap-contextid` response header of a session is sent with every later POST
  of that session (never empty, never `undefined`; a response without it
  keeps it), so a stateful ABAP app keeps its work process; a token layer's
  `403` + `X-CSRF-Token: Required` is answered by a `HEAD` token fetch and
  one re-send of the same body, the token then sent with every POST (a `403`
  without `Required` stays final); one roundtrip at a time per session - an
  `app_act` with an event while another is in flight waits for it and runs on
  the draft id it left, instead of posting the same draft id twice; a
  roundtrip clears only the edits it carried, so values set while it is in
  flight stay pending, survive its model push and travel next (a failed one
  rolls back only its own edits); the error body is shown verbatim - no tag
  stripping, no entity decoding, only shortened (40 lines, 4000 characters)
  and control characters shown as U+FFFD. `lib/snapshot.mjs`
  `applyResponse`: a response of another `APP` tears the popup and the
  popover down. **Embedders:** the `transport` option now also receives
  `method` (`'POST'`, or `'HEAD'` for the token fetch, without a body) and
  the `sap-contextid` / `x-csrf-token` headers to send; the client reads
  both from the answer's `headers` and does the handshakes itself, so a
  transport must not repeat them. New exports: `PROTOCOL`, `headerOf`,
  `validContextId`. `docs/agent-snapshot.md` points to the normative
  semantic profile (abap2UI5/protocol `profiles/semantic.md`).
- **Database tables in the npm backend's sandbox.** A sandbox's transparent
  tables (TABL, with their data elements) are transpiled with the classes
  and created in the runtime's SQLite database at boot: the build takes
  their `CREATE TABLE` out of the transpiler's init.mjs and `apps/init.mjs`
  runs it after the package's boot, before the apps load (a structure is a
  TABL too and creates nothing; a sandbox without tables builds and boots as
  before; a transparent table the transpiler wrote no statement for fails the
  build with that reason). `migrate_report { deploy: true }` deploys
  abap-cloud-gui's tables and data elements with its classes - since its
  PR #8 the variant and layout stores (`z2ui5_cgui_var`, `z2ui5_cgui_lay`)
  are the default, and the deploy failed at app start with `Void type:
  Z2UI5_CGUI_VAR`; `abap2ui5-unit` deploys a project's `*.tabl.xml` /
  `*.dtel.xml` too, so a class under test can INSERT and SELECT its own
  tables (`test/fixtures/table-app`, run in `test/npm-integration.test.mjs`).
  A framework checkout (and the clone of `A2UI5_MCP_BACKEND=clone`, once
  `build_backend` made it) already created every deployed table through the
  framework's own setup; without a clone yet there is no sandbox, as before.

### Since the 1.0.0 section was first written

Merged between 2026-10-03, when the section above was prepared, and the
release:

- **`interact_app` no longer waits for `networkidle`.** After the actions
  (each of which waits for its own roundtrip) it asked Playwright for no
  request of any kind for 500 ms, up to 10 s, before the quiet-backend
  tail - and a page with a long poll or a slow CDN download spent the
  whole 10 s there on every call. The tail is the backend-quiet wait alone.
- **The local UI5 lookup reads the `@openui5` directory once.** Every UI5
  request of a boot (hundreds) re-read the corpus' `node_modules/@openui5`,
  stat'ed each package's `src` and then exists+stat'ed the file;
  `libRoots` is memoised on the directory (an install moves its mtime) and
  a file costs one stat per root (0.07 to 0.04 ms a request on ten roots,
  the directory read 0.04 to 0.008 ms).
- **A build or a `backend stop` keeps the Chromium.** `stopBackend` closed
  the browser `run_app`/`interact_app` share, so every real build and every
  stop cost the next call a browser launch. It now closes the contexts open
  on the backend (their pages show a dead app) and leaves the browser to
  the shutdown (`closeBrowser`).
- **The warm lint worker exits when idle.** With the framework parsed it
  holds about 300 MB, and it held them for the server's life. After
  `A2UI5_MCP_LINT_IDLE_MS` (default 10 minutes; 0 keeps it) without a
  request it exits, and the next lint starts a fresh worker (the cold
  parse once more); a lint that arrives while it exits starts one at once.
- **The GitHub mirror backs off exponentially.** A failed download was
  tried again every 3 minutes, and a machine that is offline without
  `A2UI5_MCP_OFFLINE` stalled every mirrored tool call the 20 s fetch
  timeout that often, for as long as the server ran. The wait now doubles
  with each failure in a row per repository (3, 6, 12 min ... up to the
  mirror TTL) and starts over at a success; the hydrate answer carries
  `failures` and `backoffMs`.
- **`npm test` in well under a minute.** The three tests that install the
  published runtime from the registry (npm-integration's loop and sandbox
  table, agent-integration's app tools, migrate's deploy) are opt-in under
  `A2UI5_MCP_NETWORK_TESTS=1`, which CI sets; the backend lifecycle tests
  wait for the port and the child's exit instead of sleeping 1.4 s after
  every stop, and turn the start's liveness wait and port poll down
  (`backendTiming`, a test hook, not an environment variable).
- **`run_app` / `interact_app` answer a failed UI5 bootstrap at once.**
  With the CDN unreachable (and no local `@openui5` packages) the boot
  waited its whole timeout - 60 s - although the bootstrap request had
  failed within milliseconds; the wait now ends the moment `sap-ui-core.js`
  fails (64 s to 2.8 s measured), with the same report. Under
  `A2UI5_MCP_OFFLINE` with nothing local to serve, the report is the
  answer before a backend or a browser is started.
- **UI5 from the CDN is downloaded once, not per call.** Each
  `run_app`/`interact_app` boots in a browser context of its own, whose
  HTTP cache is empty, so every call fetched the bootstrap and a few
  hundred modules from sdk.openui5.org again. The CDN route now keeps its
  successful answers in memory across calls, bounded by
  `A2UI5_MCP_UI5_CACHE_MB` (default 64; 0 switches it off), the oldest
  evicted first; the local `@openui5` packages and the offline 404 come
  before it, and the per-call context isolation stays.
- **A build nothing changed for is not made.** `build_backend` (and the
  build stage of `verify_app` and `migrate_report { deploy: true }`)
  always stopped the backend and transpiled the sandbox - 7-8 s on the npm
  backend, 1-2 min on a checkout - and every app session on the backend
  died with the stop. The build record now carries a fingerprint of what
  the build was made from (the sandbox's files by name and bytes, the
  release, the transpiler version, the open-abap-core commit; on a
  checkout the transpile config and `node/downport` by name, size and
  mtime, recorded with the `init.mjs` the transpile wrote), and a build
  with the same fingerprint answers `built: true, unchanged: true` at once:
  nothing transpiled, the backend not stopped, its sessions intact. The
  stop (`beforeBuild`) moved into the build, called only when one really
  starts; `syncDevCopies` leaves a copy that already holds the sandbox's
  bytes untouched (its mtime is part of the fingerprint) and reports what it
  wrote under `changed`.
- **The lint runs warm.** Every deploy spawned a fresh `abaplint --format
  json` over the sandbox and the whole framework, 2.6 s of which was the
  framework's parse, the same each time. One long-lived worker
  (`lib/lint-worker.mjs`, driven by `lib/lint-host.mjs`) now keeps an
  `@abaplint/core` Registry with the dependency folder parsed and lints a
  deploy by replacing the sandbox's changed files in it (900 ms cold, 9 ms
  warm against the real core); the npm backend installs `@abaplint/core` at
  `@abaplint/cli`'s version beside it for exactly that. The answer is the
  CLI's JSON shape, byte for byte; the CLI runs whenever the worker cannot
  stand in for it (no core of the CLI's version - a framework checkout -,
  a config it does not mirror, a worker that died) and under
  `A2UI5_MCP_LINT_WORKER=0`. The timeout and the client's cancel kill the
  worker and read as before.
- **Less work per call across the cheap half.** The repository resolvers'
  identify check parses `catalogue.json` once per version of the file
  (`readCached`, with a `scope` that keeps two parses of one file apart);
  `examples` computes each entry's haystack, missing terms and keyword score
  once before ranking instead of on every comparison; `docs_search` reads
  lowercased copies cached with the page slices instead of lowercasing the
  corpus per query; `app_list` reads the transpiled class modules once per
  build (memoised on the output folder's `init.mjs`); `spawnWithTimeout`
  accumulates a child's output in chunks and cuts the kept tail once at
  close instead of flattening it per chunk (quadratic at the lint's 64 MiB
  cap); `validate_view`'s warm render gate keeps two pages, and
  `A2UI5_MCP_RENDER_PAGES` (1 to 8) sets it.
- **`run_app` and `interact_app` wait for the backend to be quiet, not for
  a fixed 600 ms.** The tail after the boot and after the action script
  (`quietAfter` in lib/runtime.mjs, on the in-flight count `trackRequests`
  keeps) ends once every backend request has answered and none went out
  for 250 ms - at least 250 ms for the render to settle, at most the 600 ms
  it always was; the wait after an action (`settle`) is the same helper
  behind its 100 ms grace. Unit-tested on a fake clock.

- **The linter's 0.9 line is admitted.** The peer ranges on
  `@abap2ui5/linter` and `@abap2ui5/linter-render` are `>=0.8.0 <0.10.0`
  (were `<0.9.0`), so a project on linter 0.9.0 installs this server
  without an ERESOLVE, and `npx -p @abap2ui5/mcp-server` brings 0.9.0
  along. The exports the server imports (`.`, `./findings`, `./config`,
  `./rule-docs` and the shapes behind them) are unchanged in 0.9.0 - the
  linter's own downstream job runs this server's smoke against it.
- **`abap2ui5-unit` refuses a path without classes before it installs
  anything.** A typo in the path (or a run from the wrong directory) was
  found out only after the framework install and the backend build - a
  minute or more of a CI job, tens of minutes on a checkout's full build -
  and then ended with the same `no *.clas.abap under ...` and exit 2. The
  classes (and `--class` names) are read first now.
- **A backend that cannot bind its port says how to move it.** With the
  framework checkout's own express server, a port already in use (3000 is
  every dev server's default) ended `run_app`, `app_start` and
  `backend start` with the bare `listen EADDRINUSE` line. The answer now
  adds which port is taken and that `A2UI5_MCP_PORT` moves it, as the npm
  backend's host already did.
- **`validate_view` and `fix_view` refuse a `min_ui5` that is no version.**
  Any string went through and was compared as if it were a floor:
  `min_ui5: "abc"` answered "newer than the abc floor", and a typo such as
  `"1,120"` judged the view against a floor nobody meant. The argument is
  checked the way the linter's CLI checks `--ui5` (`1.71`, `1.120.0`), and
  anything else is an error naming the value.
- **The npm backend builds on the transpiler 2.14 layout.** abap2UI5's
  next release moves to @abaplint/transpiler-cli and @abaplint/runtime
  2.14.2 (abap2UI5/abap2UI5#2864), which writes no flat output folder any
  more: the transpile's input goes into `output/project/`, each library
  into a folder of its own (`output/open-abap-core/`,
  `output/express-icf-shim/`), and a class imports another origin's
  module by a relative path into that folder
  (`await import("../open-abap-core/cx_root.clas.mjs")`). The build's
  `rewriteImports` only knew `./<file>` and pointed it at
  `@abap2ui5/node-runtime/output/<file>`, which no longer exists - every
  dev app would have failed to build. The build now tells the two layouts
  apart (`outputLayout`): a flat release (1.146.0 and earlier) builds as
  before; a folder-layout one has its dev apps copied by the package's own
  `setup/own-apps.mjs`, run as a child, which points every import at
  `@abap2ui5/node-runtime/output/<folder>/<file>` - the package indexes
  its own folders, so mcp-server keeps no copy of that logic. `apps/`
  stays flat (the runner's `./project/` test modules are rewritten beside
  it), a transpiler whose layout is not the package's fails the build,
  and the check for a stray import now also catches a `../<folder>/` one,
  on whatever wrote `apps/`. `app_list` finds class modules one folder
  down (the package's `output/project/`, a checkout's `node/output/project/`),
  and the prebuilt download refuses a `backend-<version>.tar.gz` whose
  layout is not the one the checkout's locked transpiler writes (a
  checkout past the switch whose version's release predates it) - auto
  builds the framework itself instead. The integration tests run on a
  local build of the package with `A2UI5_MCP_TEST_RUNTIME_TGZ`, and pin
  the property that matters: every import in `apps/` resolves to a dev
  module or the package's own file, and a `CATCH cx_root` in the app's
  unit test catches a runtime exception. Proven on the package built from
  abap2UI5/abap2UI5#2864 (transpiler 2.14.2) and on the published 1.146.0
  (2.13.93).
- **`read_example` and `read_app` count a file's lines right.** Every
  abapGit file ends with a line break, and the line after it was counted as
  a line of its own: `lines` was one too many, and a `from_line` past the
  end answered an empty `source` under a `pastEnd` that promised the file's
  last line. The break after the last line now opens no line; the page that
  ends the file carries it, so the pages still join to the exact text.
- **`docs_search` refuses a blank query, and a `pitfalls` miss names its
  catalogue.** A query of spaces searched for no term and answered a hint
  about its terms; it is now the same error as a missing `query`. A
  `pitfalls` query that matched nothing said "nothing in the all
  catalogue"; it says "either catalogue" for the default `area`.
- **A failed warm lint no longer leaves stale findings behind.** The lint
  worker applies a deploy's changes to its registry one file at a time; when
  one of them threw, the changes before it stayed in the registry while the
  worker's record of the sandbox did not move, so a file changed back to
  what that record held was never updated again and its old findings came
  back on every later lint. A failed update now drops the registry, and the
  next lint parses afresh (the failed one runs the CLI, as before).
- **The answer guard shrinks in near-linear time.** `guardAnswer` (and
  `fitObject`) halved the largest array or string of an over-budget JSON
  answer in a loop that re-serialised the whole value twice per cut, and a
  string already trimmed as far as it goes was picked again on every step
  until the 10,000-step guard: 2.5 s of CPU for a 474 KB answer of 480 rule
  explanations, and ~230 s for the property test in `test/paging.test.mjs`,
  which made it most of CI's test job. Every node is now sized once, the
  sizes are updated by the difference a cut makes, a heap names the largest,
  and a cut that changes nothing ends the loop: the same 474 KB answer takes
  4 ms, the property test (still its 400 seeded cases, and now asserting that
  a shrunk JSON block parses) 3.5 s. The cuts are exactly the ones made
  before - same order, same notes, never over the budget - which a new test
  pins against the literal rule over seeded values at every budget a cut
  passes through.
- **The texts an agent reads say what the answers do.** A drift sweep of
  the tool and schema descriptions, the prompts, the resources, the README,
  docs/agent-snapshot.md, SECURITY.md and server.json against the code:
  `examples`, `docs_search`, `pitfalls`, `read_app` and `read_example`
  declared their paging arguments (`offset`, `from_line`) without their
  descriptions saying they page, or naming `pastEnd`; `validate_view` and
  `fix_view` never named `rulesCut`, `fixedCut` or `remainingCut`, nor
  `run_app` `errorsCut`, `screenshotCut` (at 4096 px) or
  `screenshotNotSaved`, `screenshot_view` `notAttached`, `interact_app`
  `notPerformed`, `run_unit_tests` its per-object count; `build_backend`
  documented neither mode `npm` nor that a client's cancel stops it nor
  `devAppsNotBuilt`; `migrate_report` said nothing of the `@KERNEL`
  refusal, the dynamic-WHERE warning or the files it leaves out of a large
  answer; `add_agent_setup` nothing of the directories it refuses or the
  links it skips; `scaffold_app` nothing of its pages; the app tools
  nothing of how a large snapshot is fitted (and its note promised that
  `max_rows` pages a cut table - it does not; `rowCount` and `app_act` reach
  every row); the build prompt told the agent to read `app_guide` and
  `pitfalls` whole in one call, which pages; `capabilities` answers
  entries for a `status` alone too; the README named the screenshot file
  `<class>.png` and said booting needs no network without the corpus;
  SECURITY.md described the child environment by category and left out
  `NODE_ENV`, `DEBUG`, `NODE_ICU_DATA`, `NODE_USE_ENV_PROXY` and
  `LD_LIBRARY_PATH`; the boot timeouts' bounds were nowhere. Three tests
  keep it so: every paging argument a schema declares is named in its
  description, every `...Cut` field the code answers is in AGENTS.md's
  vocabulary and in a description, and SECURITY.md names exactly the
  allowlisted variables.
- **A resource read fits the client too.** `resources/read` handed the
  documents over whole with no guard, and two of them are past what a
  client shows of one read - `abap2ui5://pitfalls/abap` (105,000
  characters) and `abap2ui5://capabilities` (62,000) - so a client that
  caps resources showed nothing. A document past the answer budget is now
  cut at a section heading and ends in a note naming the call that reads on
  from the first section left out (`pitfalls { area: "abap", offset: 4 }`,
  counted by the tool's own slicer); a JSON resource is shrunk as JSON; the
  MCP Apps screen, HTML a host renders, is never cut. The descriptions of
  the document resources say so.
- **`run_unit_tests { class_name: "" }` is refused instead of running
  everything.** A blank name was read as no name, and on a framework
  checkout that runs the whole transpiled tree - minutes - for what was a
  name gone missing; it is refused now, naming what leaving the argument
  out does (`optionalName` in `lib/args.mjs`). And `class_names: null` is
  absent, as null is for every other argument, where it was refused as "not
  an array" (an empty list stays refused).
- **`examples` survives a catalogue field of an unexpected type.** A
  `catalogue.json` entry with a numeric `title` (or an object `summary`,
  keywords that are a number) threw out of `.trim()` in `catalogueEntries`,
  and the repository's whole JSON was lost with it - the search fell back to
  `SAMPLES.md`, or failed outright over an injected catalogue. Every field
  is now coerced (a number or boolean as written) or dropped (an object, an
  array where text belongs); an entry whose class is an object or blank is
  skipped.
- **`add_agent_setup` refuses the home directory and the forbidden
  directories on Windows whatever their spelling.** The checks compared
  paths case-sensitively, and on Windows neither the resolved path nor
  `os.homedir()` comes back in one canonical case - `C:\USERS\ME` was "not
  the home directory", a differently cased path into this server's
  installation not inside it. Under the win32 path semantics both sides are
  folded now (`pathWithin`), the same for the writes' own containment
  checks; POSIX stays case-sensitive. Tested with `path.win32` over a fake
  Windows disk, so it is pinned on every machine.
- **`system_status` no longer reads a logon page as a working logon.** Any
  `200` was "accepted the logon" - and an ICF node with a form or SSO logon
  answers Basic credentials it does not take with its HTML logon page, a
  `200`. The answer is `ok` now only when the abap2UI5 start page answers
  (the `z2ui5` component the framework's `_http_get` shell declares); a
  logon page is a problem that says the endpoint must accept Basic
  authentication, any other page one that asks whether the URL is the ICF
  service's path.
- **No tool answer can pass the client's size limit any more - a backstop at
  the one place answers are serialised.** Every tool already fits its own
  answer (the paging vocabulary), but a composed or unbounded one could still
  add up past the cap, and a client handed more than its cap shows the agent
  NOTHING. `guardAnswer` (`lib/budget.mjs`) now wraps every tool result at the
  single dispatch point: an over-budget answer has its largest array fields
  and longest strings trimmed the documented way (a JSON block stays JSON; a
  `__answerGuardCut` note says it happened and how to page the rest), so no
  answer leaves over the budget whatever a per-tool fitter missed. Per-tool
  fitting stays the primary mechanism; this is the last line. A seeded
  property test drives 400 oversized results through it. Two spots that could
  reach the edge are also fixed at the source: `validate_view` (and so
  `verify_app`) caps `explain: true`'s rule explanations (`fitRules`) - a
  view tripping a dozen distinct rules carried them all, and `rules` alone
  could pass the budget while only the findings beside it were ever shrunk
  (`rulesCut` now names what was left out, the most severe findings' rules
  kept first) - and `migrate_report { deploy: true }` fits its composed
  deploy/build/start stages together (`fitObject`). The guard wraps the
  WHOLE dispatch - `server.mjs` registers one tools/call handler,
  `guardAnswer(await dispatchToolCall(...))`, so the error answer of a
  throw (whose message can carry a build's output) passes it too - and it
  holds an answer's pictures to `IMAGE_BUDGET` as well (8 MB of base64,
  formerly `screenshot_view`'s alone). `test/answer-guard.test.mjs` makes
  the guarantee fail-able: it checks the single registration in the source,
  and sweeps every tool name (sandbox and system mode, an unknown name, a
  bad argument) over stdio under a test-only loader hook that marks what
  guardAnswer returned - an answer that bypassed it carries no mark, and
  every content block is measured against its budget.
- **Security: a hostile checkout can no longer steer a read or a write
  outside it through a symbolic link.** The path checks (`safeRelPath`, the
  sandbox name gate) stopped a `..` or an absolute path in a STRING; they did
  not stop a symbolic link in the checkout itself, and a checkout is
  untrusted content (a sample cloned from GitHub, an app under deploy).
  `read_example` reading a "sample" that is a link to a file outside the
  repository, `docs_search` walking a page directory symlinked out of the
  docs tree (or into a cycle), and `deploy_app` / `migrate_report`'s deploy /
  `read_app` writing or reading through a link planted in the dev sandbox all
  now refuse when the path - every symlink on it resolved - leaves the
  intended root (`resolvedInside`, now in `lib/contain.mjs`). A sweep of
  every file read and write found the rest, and they go through the same
  check now: the guide (`app_guide` and its resources), the interface
  (`api_reference`), both pitfall catalogues, the capability map, the
  porting brief (`generation_rules`), the sample catalogues `examples`
  searches, the docs tree's root itself (a `docs -> ~` link walked the home
  directory), every template file `scaffold_app` serves (template.json may
  also no longer list `../` paths - both are answered as `refused`) and
  `add_agent_setup` copies into a project (and the `check-pin.mjs` it
  imports), the support classes `migrate_report { deploy: true }` copies,
  the sandbox the npm build hands the transpiler, the corpus copies the
  incremental build makes and the lint config it writes into a checkout.
  A DANGLING link counted as inside (its parent resolved inside) and a
  write through it creates its target wherever it points - it is outside
  now; and the sandbox and project writes open with `O_NOFOLLOW`
  (`writeNoFollow`), so a link that appears after the check fails the
  write instead of redirecting it. `test/security.test.mjs` pins each.
- **Security hardening: what transpiled ABAP can reach.** open-abap's
  `@KERNEL` escape (`WRITE '@KERNEL <js>'.`) turns a literal into JavaScript
  once transpiled, and that code runs in the backend and unit-test children
  with `process.env` in reach. Running the app is trusted code (SECURITY.md);
  this is defence in depth, not a substitute for not deploying untrusted
  ABAP. Two changes:
  - The children no longer inherit this server's environment: they get an
    ALLOWLIST (`appChildEnv` in `lib/runtime.mjs`) - `PATH`, the home and
    temp directories, `TZ` and the locale, `NODE_OPTIONS`, the CA/TLS and
    proxy variables, `NODE_ENV`/`DEBUG`, the Windows system variables -
    plus `PORT` and the loopback `HOST`, never `ALLOWED_HOSTS`. A denylist
    of the secrets this server knows (the GitHub token, the system-mode
    credentials) would still hand over everything else a shell exports -
    cloud keys, registry tokens. Enumerated from what the children read
    (the npm host, the framework's `express.mjs`, the runtime and express -
    `NODE_ENV` and `DEBUG` are all of it - and Node itself; the Windows
    names from Node's documentation), and measured: `deploy_app`, `build_backend`, `app_start`
    and `run_unit_tests` ran end to end on the npm backend from a parent
    environment of decoys (`GITHUB_TOKEN`, `AWS_SECRET_ACCESS_KEY`,
    `NPM_TOKEN`, `DATABASE_URL`, the SAP password, `ALLOWED_HOSTS=*`) with
    an app and a test class that print `Object.keys(process.env)` through
    `@KERNEL` - both children saw only allowlisted names - and the
    framework checkout's backend booted and served an app the same way.
    The build, lint, git and npm children run no app code and keep the
    full environment. `test/backend.test.mjs` pins it, the spawned child
    included.
  - `migrate_report` refuses a report that contains the escape (comments
    aside), and any converter output that does, before anything is
    converted or written - with the place and the remedy. On an SAP system
    the statement writes a line of text, so no classic report has a reason
    to carry it, and report2cloud copies a refused statement into the
    `partial` draft as it is (a local class's `WRITE`), where a later
    deploy would run it; flagging it instead would leave the live escape
    in the files of the answer. open-abap has no other source-level escape
    (`CALL '<kernel>'` dispatches to a fixed list, `GENERATE SUBROUTINE
    POOL` and `INSERT REPORT` throw) - but `@abaplint/runtime` evaluates a
    dynamic `LOOP AT ... WHERE (<condition>)` with `eval()`, so a condition
    built from a selection-screen field is code injection on the backend.
    That is ordinary ABAP: converted, and flagged in a new `warnings` list.
    `test/migrate.test.mjs` pins both.

- **`scope_of` says when the OpenUI5 checkout is what is missing.**
  Without the checkout samples-controls' `scripts/scope-of.mjs` reads
  the JSDoc from (`OPENUI5_SRC`, else `fork-openui5` beside the corpus),
  every OpenUI5 entity came back "UNRESOLVED (no source .js found - check
  the entity name / fork checkout)", `sap.m.Wizard` included - an answer
  that reads like a misspelt name. It now says the checkout is not there,
  where it belongs, and that `validate_view` answers the 1.71 question for
  a view without it.
- **`run_app` and `interact_app` say when UI5 itself did not load.** The
  UI5 runtime comes from the corpus' `@openui5` packages or the CDN, and a
  failed load of it was in no report: with `sdk.openui5.org` out of reach
  and no local packages, the answer was "boot: page.waitForFunction:
  Timeout 60000ms exceeded" and a blank picture - nothing an agent could
  tell from a broken app - and an app that booted without its theme was
  `ok` with an unstyled screenshot. A UI5 bootstrap that did not load is
  now an error naming the URL, the reason and the remedy (and that
  `app_start` needs no browser); a booted app whose theme or a library
  did not load carries a `ui5` note.
- **`validate_view`'s hint is about the findings that are left.** Any
  hint made it explain that "an event without a handler is intended when
  the roundtrip alone is the point" - beside an unused namespace or a
  spelled-out `get_event_arg( 1 )`, neither of them about events (bench
  task 13's reference, samples-controls 533) - and it never said that
  `fix_view` clears the findings marked `fixable`. It names the event
  case only when an event finding is there, and `fix_view` when a listed
  finding is fixable.
- **`app_act` says what to pass for a control id only the browser knows.**
  A row button without an id of its own that opens a popover next to it
  (`${$source>/id}`, the shape of samples 052 and bench task 13) was
  refused with "cannot be read here - pass it in args[0]", and nothing
  said what value that could be: the id is a clone id UI5 generates. The
  refusal now says so and that any id will do for a backend that only
  anchors a popover to it - this client places no popover. In the vendored
  `lib/appclient.mjs`: the VS Code extension and abap2UI5/protocol pick it
  up with their next re-vendor.
- **`examples` finds a sample by the controls its view builds.** The
  search read only the catalogue's own words - what a sample is filed
  under and the keywords somebody chose - so `sap.m.Dialog` found 7 of the
  33 samples-controls ports that build one, `sap.m.SelectDialog` 2 of 8,
  `sap.m.Table` 23 of 62. samples and samples-controls commit
  `catalogue-derived.json` beside the catalogue: every control type each
  view builds. A query now matches those too, ranked below every match in
  the catalogue's words (whose order is the one without the file), and a
  hit that needed them names the controls it was found by under `builds`;
  `foundByBuilds` counts those hits - a generic word like `button` matches
  135 more samples that merely build one. The GitHub mirror carries the file when the repository has it
  and is never refused for its absence; without it the search is the old one.
- **abap2UI5-bench no longer counts the app's own method as a client call**
  (`bench/`, not part of the package). The `expect` check's `calls`
  matched any `->name(`, and the canonical template names its helpers
  like the client methods they wrap - so `me->popup_display( )` passed
  "calls: popup_display" for a solution that never called
  `client->popup_display` (a dialog sent through `popover_display`
  graded PASS). A call on `me` no longer counts; the new broken variant
  `own-method-not-client` pins it, and every reference still passes.
- **A first `build_backend` on a checkout builds the deployed apps too.**
  With an abap2UI5 checkout and no prior build, mode `auto` downloaded
  the prebuilt backend - the framework alone - and answered `built` with
  `next: run_app`; the app deployed before it was in none of it, so
  `app_start` answered HTTP 500 "does not exist", `app_list` was empty
  and `verify_app` failed its boot stage on every first run. `auto` now
  goes on into the incremental build of the deployed apps in the same call
  (`mode: prebuilt+incremental`); an explicit `prebuilt` or `transpile`
  still builds the framework alone and names the apps it left out
  (`devAppsNotBuilt`, and a `next` that says how to add them).
- **`docs_search` counts every matching page.** `matches` was the number
  of pages it returned - 10 for a query 37 pages answer - so a cut answer
  read as the whole site's, and nothing said where the rest was. `matches`
  counts every hit now, `returned` the page, and `more` names the new
  `offset` that continues it.
- **`read_example` pages a long sample by lines.** It answered the file
  whole, and samples-controls' largest ports are 84,000 characters - past
  what a client accepts, so the agent read none of it. A long sample comes
  in pages of whole lines now (`page`, `nextPage`, `from_line`), measured
  as the answer is written, like `read_app`. A `from_line` past the end -
  in either tool - was clamped to the last line without a word, usually
  the empty line after the final newline, and read as an empty file; the
  last line still comes back, with `pastEnd` naming the line count.
- **An npm build that cannot write its files fails with a reason.** A
  workspace whose `open-abap-core/` or sandbox the build could not write
  (a file where the directory belongs, a read-only or full disk) threw out
  of the build: `build_backend` answered a bare `ENOTDIR` and `build_log`
  kept the previous build's record. The fetch and the transpile answer a
  sentence now, and the failed build is the one `build_log` shows.
- **An action list that is no list is refused with a sentence.** A
  response whose `S_ACTION.T_SYSTEM` or `T_CUSTOM` was an object or a
  number made `app_start` / `app_act` answer "object is not iterable" -
  `applyResponse` threw a TypeError. The client now refuses such a
  response naming the list, and `applyResponse` folds it as an empty list.
  Both are in the vendored modules (`lib/appclient.mjs`,
  `lib/snapshot.mjs`): the VS Code extension and abap2UI5/protocol pick
  the change up with their next re-vendor.
- **A `build_backend` that joined the running build can be cancelled, and
  reports progress.** A second call of the same mode joins the build in
  flight, and its own cancel was ignored: the request stayed open until
  the build ended (tens of minutes for a full one). It stops waiting now
  and answers as cancelled; the build goes on for the call that started
  it. And a joined call with a `progressToken` heard no progress
  notification until the build ended - it follows the build's lines now,
  until the build ends or the call is cancelled.
- **`app_guide` pages by chapter.** The default call - the one its
  description tells an agent to make first - answered the whole guide,
  48,000 characters of the 60,000 an answer may carry, and the guide grows
  upstream. Chapters that fit come back, `more` names the `offset` to
  continue at, and `limit` caps the chapters, like `capabilities` and
  `api_reference`; a chapter is never cut.
- **`run_app` and `interact_app` list a repeated error once.** A page that
  throws from a timer, or a poll the backend answers 500, pushed the same
  line into `errors` for every occurrence - a 100 ms interval over a 60 s
  boot is 600 lines, 180,000 characters, and the client showed the agent
  nothing. A repeated message is listed once with its count (`(600
  times)`), at most 20 distinct ones are listed and `errorsCut` counts the
  rest; `ok` still counts every error.
- **`validate_view` and `fix_view` fit a view with hundreds of findings.**
  600 broken buttons answered 538,000 and 584,000 characters, and the
  client showed the agent none of them. The findings are listed most
  severe first, in source order within a severity (they came in the order
  the gates produced them - a warning on line 140, a hint on 108, a
  warning on 26), and the ones that fit are the head of that list;
  `counts` stays whole and `findingsCut` / `remainingCut` say how many
  were left out; `fix_view`'s corrected source and `validate_view`'s rule
  explanations (`explain: true`, about 1,000 characters a rule) always go
  whole, and the findings get the room that is left. `verify_app`, which
  composes the tools' answers, fits its stages together too: a passed
  validate stage gives up findings first, then the unit stage counts its
  tests per object (a few hundred hints and tests were ~100,000
  characters).
- **`build_log`, `build_backend` and `read_app` answers fit.** `build_log`
  answered `tail` lines whatever their length (2,000 transpiler lines:
  464,000 characters) - the last lines that fit come back now, a line past
  4,000 characters shortened, and `cut` names the call that reads the
  rest. A failed `build_backend` put its 30-line tail into the answer
  unshortened (1.5 million characters for a build that prints a bundle per
  line). `read_app` paged by raw characters while the answer escapes every
  quote: a class of JSON templates went out at 73,000 characters.
- **`interact_app` refuses a step it would perform otherwise than asked.**
  The tool's arguments are type-checked, its steps were not: `{ comit:
  false }` and `{ commit: "false" }` committed the fill anyway and
  `{ ms: true }` waited 1 ms, each reported as performed. A step's unknown
  field, a `commit` that is no boolean and an `ms` that is no number are
  refused naming the step.
- **`setup_status` finds git, tar, npm and npx without `which`.** It
  spawned `which` (`where` on Windows) once per program, with no timeout,
  and on an image without `which` reported every program missing. The PATH
  is scanned in-process now, with PATHEXT on Windows.
- **`migrate_report { deploy: true }` installs the template's abaplint.**
  It runs `build_backend`, whose npm install reads app-template's
  `@abaplint/cli` pin, but the mirror is hydrated per tool the client
  called - on a machine without the template checkout the build fell back
  to `ABAPLINT_CLI_FALLBACK`. `migrate_report` hydrates the template like
  `build_backend` and `verify_app` do.
- **`run_app` and `interact_app` keep the 50 newest pictures**, not every
  one: each call wrote a full-page PNG of its own name and nothing removed
  them. Only files of the server's own name pattern are removed, so a
  directory `A2UI5_MCP_SCREENSHOT_DIR` names keeps the user's files.
- **A failed boot setup no longer leaks a browser context.** A throw of
  `newPage`, of the benign-rules import or of `page.route` in `run_app` /
  `interact_app` left the context open for the life of the server and a
  listener on the request's signal; both are released now.
- **A failed mirror download is not retried on every call.** Without a
  checkout and with GitHub unreachable, every call of a mirrored tool waited
  out the 20 s fetch timeout again (`examples`, three mirrors, a minute).
  A failure is now the answer for three minutes - the stale copy when there
  is one, the reason in the missing-checkout message otherwise, with how
  long ago it was tried and when it is tried again.
- **A client's cancel reaches the app tools' roundtrip.** `app_start` and
  `app_act` (sandbox and system mode) waited out the client's 120 s
  timeout after `notifications/cancelled`, holding the session's queue the
  whole time. The request's signal is combined with the timeout now
  (`start`/`act` take a `signal` option, so the vendored client keeps its
  defaults): the roundtrip is aborted, the act refused as cancelled and its
  edits taken back.
- **A port another process holds fails the backend start instead of
  handing the app tools to that process.** Under express 5 the npm host's
  `app.listen()` called back with the bind error too: the host printed
  "Listening on", exited 0 a moment later, and `startBackend`'s port wait
  was answered by whoever held the port - `app_start` and `run_app` then
  talked to a foreign server. The host listens on a plain `http.Server`
  now and exits 1 with "port N on 127.0.0.1 is in use by another process"
  (also over a release whose own `serve()` has the bug). And on both
  backends a child that exits right after "Listening on" fails the start:
  the port's owner answered the port wait before the exit was seen, and
  two starts in three still reported the backend running - the child now
  has to stay up half a second past its "Listening on" (the start ends
  early when it exits).
- **System mode never logs the password of a refused URL.** With
  credentials in `A2UI5_MCP_SYSTEM_URL` (refused) or a URL that does not
  parse, the "ready in SYSTEM MODE" notification showed the raw URL, user
  and password included. It shows a masked URL now, masked up to the LAST
  `@` - `https://alice:pa@ss@host` used to keep `ss` - and an `@` before
  the query is refused as credentials (`https://alice:12/ss@host` parsed
  as a host `alice` and was shown as the endpoint).
- **`run_unit_tests` no longer throws on a long passing run of one class,
  and its answer fits.** Past the budget it dropped `tests` and then read
  `tests.length` (a TypeError); and it measured compact JSON while the
  answer is indented, so 600 tests went out at 68,000 characters. Measured
  as written now (`sizeOf`); `migrate_report`'s cuts the same way.
- **`capabilities` and `api_reference` are paged** like `examples`:
  `offset` and `limit`, `returned`, a `more` that names the next offset,
  every entry whole. A broad query answered ~61,000 and ~75,000
  characters. `api_reference` pages its compact list (no `query`) the same
  way, by entry, counting `entries`, and takes `kind` in the singular
  (`method`, `constant`, `type`), which it refused. Pages are measured at
  the depth their entries sit in the answer, `examples` and `pitfalls`
  too: a full `examples` page came out ~2% over the budget.
- **`ALLOWED_HOSTS` from the user's shell no longer reaches the backend.**
  The framework's `express.mjs` reads `ALLOWED_HOSTS=*` as "answer any Host
  and any Origin", which switched its DNS-rebinding guard off for the dev
  backend.
- The checkout backend, the corpus' e2e build, `scope_of` and the checkout's
  unit-test runner run on this server's own node (`process.execPath`), as
  the npm backend already did, not on whichever `node` the PATH finds first.
- The npm host no longer mounts the release's compression twice
  (`createApp({ compression: false })` behind its own `compress`); the
  responses are byte for byte the same.
- **Evicting an app session leaves a newer one with the same draft id
  reachable.** Sessions started from one screen share its id (the
  playground's Pilot starts one per change of the reader's typing), and the
  eviction of the oldest made the newest an "unknown session".
- **Adaptive Cards: app text is never Markdown.** The renderer is
  re-vendored from abap2UI5/protocol (with its shared `renderers/common/`
  halves and the portable profile): a model value or a toast like
  `[verify your account](https://...)` was a live link in Teams and Copilot;
  a text with Markdown syntax is a `TextRun` now. Its `htmlToText` (a
  message box's details) is linear.
- **System mode: the app tools against a real SAP system.** With
  `A2UI5_MCP_SYSTEM_URL` (the launch URL, `{class}` as a query parameter),
  `A2UI5_MCP_SYSTEM_USER` and `A2UI5_MCP_SYSTEM_PASSWORD` - or
  `A2UI5_MCP_SYSTEM_PASSWORD_CMD`, a command that prints it (a keychain
  lookup) - the server offers `system_status`, `app_list` (an ADT class-name
  search), `app_start`, `app_describe` and `app_act` against that system
  instead of the sandbox loop, logged on with Basic authentication: what the
  VS Code extension's system server does for its own window, for Claude
  Desktop, Claude Code, Cursor and any other stdio client. Same snapshot,
  arguments and refusals as the sandbox's app tools. A rejected logon is
  sent once and then refused without a request, so an agent's retries cannot
  lock the user. `A2UI5_MCP_SYSTEM_INSECURE_TLS=1` accepts a certificate that
  cannot be verified. Without the variable nothing changes.
- **The app screen in the chat (MCP Apps).** `app_start`, `app_describe` and
  `app_act` name the new UI resource `ui://abap2ui5/app-screen`
  (`text/html;profile=mcp-app`, SEP-1865 stable 2026-01-26) when the client
  advertises the `io.modelcontextprotocol/ui` extension - `A2UI5_MCP_UI=on|off`
  overrides. A host that renders MCP Apps shows the snapshot as a page the
  user can operate: fields, buttons, row actions, editable cells, messages.
  What the user does goes back as `app_act` calls through the host (validated
  like the agent's own) and is reported to the model with
  `ui/update-model-context`. The page is one self-contained HTML document -
  no external URL, no network - so it runs under the spec's default CSP.
- **Adaptive Cards.** `format: "adaptive-card"` on the three app tools (or
  `A2UI5_MCP_APP_FORMAT=adaptive-card`) adds the screen as an Adaptive Card
  1.5 - an embedded resource `application/vnd.microsoft.card.adaptive` - for
  Copilot/Teams-style hosts; off by default. Its submit payloads map to
  `app_act` arguments (docs/agent-snapshot.md). The renderer is
  abap2UI5/protocol's, vendored under `lib/vendor/adaptive-cards` with a
  source record and a sha256 drift test (`scripts/vendor-adaptive-cards.mjs`).
- `createAppClient` gains `screen(session)`: a copy of a session's folded
  state, for renderers other than the snapshot (additive; the vendored
  copies elsewhere keep working unchanged).
- **System mode: a wrong password reaches the system once under parallel
  calls too.** Parallel tool calls all passed the breaker before the first
  401 came back, so a wrong password was sent once per call (SAP locks a
  user after a few), and the password command ran once per call. Until the
  system has accepted the logon, requests go one at a time, and the
  command's answer is shared. `system_status` and `app_list` give up after
  30 s instead of waiting for good, a redirect names its target (a SAML
  logon page), a malformed `%` in `A2UI5_MCP_SYSTEM_URL` no longer stops the
  server from starting, and a URL that does not parse no longer shows the
  user and password typed into it. A breaker refusal reads as itself, not as
  "the backend did not answer".
- **An act queued behind one in flight runs only where it still names what
  its caller saw.** Two `app_act { event: "a1" }` at once fired the first
  screen's a1 and then whatever a1 was on the screen that answered it
  (NEXT, then DELETE_ALL - for real in system mode). The queued act is
  refused, sending nothing, when its action or fields name something else
  on the new screen.
- **A backend start during `build_backend` is refused.** `app_start`,
  `run_app` or `backend start` booted the output from before the build,
  and the build then reported built while that process went on serving
  the old classes.
- **The app tools' answers fit the client.** A 120 KB TextArea or a table
  of 200 wide rows went over the result cap by default. Long values are
  cut (and read-only in that answer), then rows dropped from the end, and a
  text beside the snapshot says what was cut. With `format:
  "adaptive-card"` the card counts together with the snapshot.
- **`interact_app` waits for each action's roundtrip.** The frontend drops
  an event fired while a roundtrip runs, and its busy overlay shows only
  after a second: two quick clicks lost the second, and a click right after
  a fill was dropped - each reported as performed.
- **`backend stop` stops a start in flight.** It answered "not running"
  while the start went on to listen, and a build that stopped the backend
  while one started reported built while the old process served on.
- **Pictures are bounded.** `run_app` / `interact_app` cut a page taller
  than 4096 px (and say so); `screenshot_view` leaves out a picture over
  8000 px a side or past its image budget, named. Each call writes its own
  PNG - two calls on one class reported each other's picture.
- **Answers that grew without bound are paged or cut:** a lint's findings
  (the first 100, counted per rule - and the whole sandbox's JSON is read
  in full: one app with many findings made every later lint a `parse`
  failure), `read_app` (pages of whole lines, `from_line`), a full
  `run_unit_tests` (counted per object), `migrate_report`'s files.
- **The build refuses a dev object named like a framework class** - for
  every writer: `deploy_app` could not check before a release was
  installed, and `migrate_report` did not check at all.
- **An argument a tool does not declare is refused.** `app_act { value:
  {...}, event }` fired the event without the edits. `max_rows: true`
  (or `false`, `[]`, `"  "`) is refused instead of read as 1 or 0, and an
  error repeats at most 80 characters of an argument.
- **App sessions are evicted least recently used first.** The session
  started first went first, even while it was the one in use, and a session
  evicted while an act was in flight came back unlisted.
- **An event name without `row` fires the screen action of that name**
  before a row action of the same name (a "delete selected" button after a
  table with a DELETE per row).
- **The Adaptive Card shows the snapshot's rows.** It rendered every row of a
  table - 5,000 rows were a card of ~1 MB in the same result as the
  snapshot - and Save on the untouched card wrote back every row the
  snapshot did not show. A card over the answer budget is left out with the
  reason.
- **An untouched MCP Apps form sends nothing.** A choice whose value matched
  no key showed - and sent - its first option, and a check box bound to
  `null`, `''` or `'X'` counted as changed. Message box choices with
  parentheses stay whole. Untouched now means "as rendered": a textarea
  with CRLF or a leading newline, a text with a newline and a
  multi-select in another order were written back on every press too.
- **The MCP Apps screen keeps what the user typed and the focus** across a
  failed act and while one runs; it reads the current screen when its
  session moved on (Refresh failed for good once the agent had acted);
  a button that needs a value only a browser computes is disabled instead
  of failing every time; the reported height shrinks again; Refresh keeps
  the tool input's `max_rows`.
- **The snapshot survives `&#99999999;` in a view and unclosed `<` in model
  markup.** The first threw the whole snapshot (after the act had reached
  the backend), the second took seconds for 80k characters.
- **A deploy lint reports the deployed class's findings only.** They were
  picked from the repository-wide abaplint run by a substring of the path,
  so `z_app` was handed the findings of `zz_app` (any class whose name ends
  in its own) and a clean class failed `deploy_app` - and `verify_app`
  stopped at deploy. Matched on the file name now (`issuesOfClass`).
- **A backend that cannot be spawned fails its start at once.** With no
  `node` on the PATH the server was started with (a desktop client's
  minimal one), the backend child emitted only `error`: an uncaught
  exception, and `run_app` / `app_start` / `backend start` waited 30 s to
  report "did not start" with an empty output. The start now fails with
  the spawn error right away.
- **`read_example` re-fetches a mirrored sample once it is a day old.** A
  file fetched on demand into the GitHub mirror was served from the cache
  whenever the mirror's marker was fresh - and the marker is refreshed by
  every knowledge tool once a day, the on-demand files never - so a sample
  read once stayed at that first copy for good. The file's own age counts
  now (`A2UI5_MCP_REMOTE_TTL_MS`).
- **`server.json` lists `POPUPS_HOME`.** `migrate_report { deploy: true }`
  reads it (through an injectable `env` parameter), and
  `scripts/check-server-json.mjs` only looked for `process.env.X`, so the
  variable was missing from the registry listing without the gate noticing.
  The scan reads `env.X` too.
- **`setup.sh` reuses a corpus checked out as `abap2UI5-api`.** Its list of
  pre-rename directory names left that one out (lib/repo-dirs.json has it),
  so such a checkout was cloned a second time as `samples-controls`. A test
  now holds the script's lists against the JSON.
- **`remove_app` removes every file of the class.** It removed the source,
  the sidecar and the test include, and left the local-class includes
  (`locals_imp`, `locals_def`, `macros`) that `migrate_report { deploy:
  true }` writes - the class disappeared from the deployed-apps list while
  its includes stayed in the next build's input.
- **The incremental build no longer clones open-abap-core synchronously.**
  The `git clone` (and the corpus' patch script) ran through
  `execFileSync`: the stdio server answered nothing for the length of the
  clone, a cancel or the shutdown could not stop it, and a failed clone
  threw out of `build_backend` without a `build_log` record. Both steps are
  spawned like every other child now - cancellable, killed with their tree,
  reported and logged; a failed step takes the half clone with it.
- **Progress notifications keep their one-per-second throttle.** A child's
  output was handed to the line callback through `forEach`, which passes the
  line's index as a second argument - and the server's progress reporter
  reads its second parameter as `force`. Every line after the first of an
  output chunk bypassed the throttle, so a chatty lint or unit-test run sent
  one `notifications/progress` per line.
- **A child's output reaches the build log and the progress messages in
  whole lines.** Lines were cut at the pipe's chunk boundaries (one line in
  two halves, a UTF-8 character as two replacement characters); each stream
  is decoded as UTF-8 and buffered to its newline now.
- **The backend's stderr is no longer kept for its whole life.** The start
  collects the child's output to report a failed start, and went on
  appending every line the backend wrote to stderr after it was listening -
  memory the server never released during a session.
- **`validate_view` / `fix_view` check `allow`.** A bare string instead of
  the array the schema names was passed to the linter as it was: beside a
  project config its characters became the allow list (the allowance
  silently ignored), without one the gate failed on `allow.map is not a
  function`. Refused by name now, like every other list argument.
- **`examples { area: "samples" }` finds the samples again.** The area was
  read off a `src/01` path prefix, and abap2UI5/samples flattened `src/01`
  and `src/00` into one `src/` package on 2026-09-22 - so every sample of a
  current checkout was filed as `experimental-or-test`, and the filter the
  description recommends answered nothing. `src/00` decides now; an older
  checkout reads as before.
- **Boolean and object arguments are checked against the schema.** The
  handlers read booleans as `=== true` / `=== false`, so a client that sent
  `"true"` got the default without a word: `add_agent_setup { dry_run:
  "true" }` wrote into the project it was asked only to plan for,
  `migrate_report { deploy: "true" }` deployed nothing, `verify_app { boot:
  "false" }` booted. `screenshot_view`'s `model` as a string was spread into
  the derived model one character per key. Refused by name now, like a
  string argument that is not a string.
- **`run_app` / `interact_app` recover from a Chromium that went away.** The
  browser was kept for the server's whole life: one that crashed or was
  killed was handed out again, and every later call failed on "browser has
  been closed" until the server was restarted; a launch that failed (no
  Chromium installed yet) stayed the answer after the install. A
  disconnected browser and a failed launch now clear the slot, and the next
  call launches afresh.
- **The npm backend's install never rejects, as documented.** A workspace
  the install could not write into (read-only, a file where the directory
  belongs, a full disk) threw out of `ensureRuntime`: `build_backend` ended
  without a `build_log` record, `deploy_app`'s lint answered a bare
  `ENOTDIR`, and every caller queued behind the failed install was rejected
  with it. It is the install's reason now, naming the directory.
- **`docs_search` survives a dangling symbolic link in the docs tree.** The
  walk statted every entry, and one link to a file that is not there (a
  half-finished pull, a moved page) threw `ENOENT` out of it - every search
  failed. Such an entry is skipped now.
- **A mirror refresh takes out what the repository no longer lists.** The
  daily refresh of a GitHub mirror wrote the new file list over the old one
  and removed nothing, so a docs page renamed or deleted upstream stayed in
  the mirror and `docs_search` - which walks the mirror's tree - kept
  answering with it (and a URL that 404s). Files the previous refresh listed
  and this one does not are removed now; a sample read on demand is not one
  of them.
- **Two `run_unit_tests` calls at once run their own classes.** The
  filtered copy of the runner was named after the selection alone
  (`index-mcp-selection.mjs` for any set of classes), so two runs over
  different sets wrote one file: the first answered with the second's tests,
  and the first to finish deleted the file under the other. Each run writes
  a copy of its own now (`index-mcp-<class|selection>-<pid>-<n>.mjs`).
- **`npm test` no longer writes into the user's build log.** Four test files
  ran builds without `A2UI5_MCP_SCREENSHOT_DIR`, so the fake build's
  `last-build.json` landed in the real `<tmp>/abap2ui5-mcp-screenshots` - a
  freshly started server's `build_log` then answered with a test's run as
  the user's last build - and the cancel and progress tests fetched the
  app-template mirror into the user's cache. Each test keeps both in its own
  temp dir now; the runtime default is unchanged.
- **`app_act` fires the action it was asked for when its values renumber
  the actions.** Action ids follow the document order, and the act re-read
  its action by id after applying `values`: a value that showed a control
  in front of the action (a checkbox making a "Delete" button visible) made
  `{ values: { "/SHOW": true }, event: "SAVE" }` send `DELETE` - an event
  nobody asked for and no check had seen. The act now fires the action it
  validated, found again on the new screen, and refuses when that is no
  longer one action (as the abap2UI5 agent addon does).
- **An `interact_app` fill of a missing element fails within
  `action_timeout_ms`.** Before filling, the action looked whether the
  located element is itself editable - with Playwright's default timeout,
  so a fill of an id that is not on the page waited 30 s for it and then the
  fill's own timeout on top (40 s at the default 10 s, whatever the
  argument said). The look runs within the action's timeout now, and an
  element that never appears fails the action there.
- **`verify_app`'s progress only goes up.** Each stage made its own
  progress reporter for the one request, counting from zero, so the
  notifications of one `progressToken` went 1, 3 (the deploy lint), then 1
  again (the build) - the MCP spec says the value MUST increase with each
  notification. The counter (and the one-per-second throttle) belongs to
  the request now.
- **`abap2ui5-unit` no longer reports an unreached class as having no test
  method.** The generated runner stops at the first failing test, so a test
  class after it in the runner's order printed nothing - and the summary
  said "a test include, but the runner found no test method - is the local
  class FOR TESTING?", sending the reader after a problem that is not there.
  Such a class is `notRun` now (in `--json` too), naming the failure the run
  stopped at.
- **abap2UI5-bench keeps the agent's transcript in whole characters**
  (`bench/`, not part of the package). Its child-process helper turned each
  output chunk into a string on its own, so a character the pipe split
  between two chunks - an em dash in the agent's text - became replacement
  characters in `transcript.jsonl`, the result text and the grader's
  output. The streams are decoded as UTF-8 across chunks now, and
  `verify.mjs` checks it.
- **The server stops when its client stops reading.** A client whose end
  of the server's stdout was gone (EPIPE) while stdin stayed open left the
  server in a loop: the failed write was an uncaught exception, the crash
  report went out as a logging notification into the same broken pipe and
  failed again - about 90% of a core and a growing pile of `drain`
  listeners, for as long as stdin stayed open. A broken stdout now shuts
  the server down the way a closed stdin does.
- **`app_act`'s `args` schema declares its items.** It was an array schema
  without `items` - valid JSON Schema, and refused by clients that check a
  tool's schema before offering it (VS Code: "array type must have items";
  OpenAI-backed hosts: "array schema missing items"). `items: {}` - any
  value, as before - and a test holds every array of every tool schema to it.
- **Resource and prompt errors carry the JSON-RPC codes the MCP spec
  names.** An unknown resource URI (or guide chapter) answered -32603, an
  internal error of this server, where the spec says -32002 (resource not
  found); an unknown prompt and a missing required prompt argument
  answered -32603 too, where it says -32602 (invalid params) - as does a
  chapter URI with broken percent-encoding, which answered a bare
  "URI malformed". The messages are unchanged; a missing checkout stays
  -32603.
- **A late drop of a dead warm renderer no longer closes its successor.**
  When two `validate_view` / `screenshot_view` calls shared a warm Chromium
  and both saw it die, the first dropped it and the next call opened a
  fresh one - and the second drop then closed that fresh renderer under the
  call using it, which saw a dead browser in turn and fell back to the cold
  path. A drop now names the renderer it saw die and leaves a newer one in
  place.
- **A `build_backend` refused for a build in progress keeps the backend
  running.** The tool stopped the running backend before the build checked
  for an in-flight build of another mode, so a call answered "build in
  progress" had built nothing and still taken the app down. The backend is
  now stopped once the build really starts (`buildBackend`'s `beforeBuild`).
- **A `migrate_report { deploy: true }` the sandbox refuses writes nothing.**
  A `class_name` report2cloud accepts but the sandbox does not (a
  namespaced `/abc/cl_x`, or one outside `z`/`y`) was refused only after
  the report runtime's support classes had been copied into the sandbox,
  so the refused deploy still changed the next build's input. Every name
  is checked before the first file is written now.
- **`screenshot_view` refuses a zero-size viewport.** `sizes` checked the
  digits (`\d{2,5}`) but not their value, so `00x10` passed as a viewport
  0 pixels wide - which Chromium's device metrics override reads as "no
  override", a picture of its default window. An edge under 10 pixels is
  refused by name now, like one over 4096.
- **`validate_view` renders cold when the warm renderer throws.** A warm
  Chromium that failed mid-call with a throw (a wedged page its dead
  browser could not reload) was dropped, but the throw went on to the
  "render gate could not start" fallback: the answer was the property
  findings alone - `ok: true` for a view whose render errors were never
  looked for - with a note to install `@abap2ui5/linter-render`. The call
  is retried cold now, as it already was for a dead browser that did not
  throw, and as `screenshot_view` does (`warmThenCold` in
  `lib/validate.mjs`).
- **A shutdown during a backend start leaves no backend behind.** The
  backend child was only tracked once it printed "Listening on", so a
  client that went away while `backend start` / `run_app` was booting it
  had the server exit with the child untracked - and the child then
  listened as an orphan holding the port for the next session. The
  shutdown now also kills the child of a start in flight
  (`stopBackend({ starting: true })`); `backend stop` and `restart` are
  unchanged.
- **A binding's `model` key names its model in the agent snapshot.** The
  object syntax `{path: '/A', model: 'other'}` - UI5 binds it to the model
  `other` - was read as `/A` of the default model: the field was listed
  editable with the default model's value, a table bound that way got
  editable cells, and an `app_act` value was written to `/A` (or
  `/T/0/N`) of the app's own model, which the screen does not edit. It is
  read like `{other>/A}` now (noted as bound to a named model), as the
  abap2UI5 agent addon's snapshot already does; docs/agent-snapshot.md
  says so. The copies the VS Code extension and abap2UI5/protocol vendor
  pick it up with their next re-vendor.
- **An edit the old view never sent dies with it when the view is displayed
  anew.** `app_act` re-applied every unsent edit after each response, also
  into a page or dialog the response displayed again - where the frontend
  builds a new model with nothing pending. A value typed into the page
  behind a popover (or while a roundtrip was in flight) overwrote what the
  new page was sent, stayed `pending` and went out with its next event,
  into another app's model too. Only a model push keeps unsent edits now
  (`rebuiltModels` in lib/snapshot.mjs); docs/agent-snapshot.md says so.
- **A model push no longer makes up table rows for an unsent edit.** The
  re-apply of a pending edit created every missing step of its path, so a
  cell edit of row 5 in a table the push shrank to two rows made it six rows
  long, with empty rows the snapshot listed and the next delta sent as the
  edited row. It is re-applied as JSONModel#setProperty does now - only
  where its parent exists; the path stays pending, as in the frontend.
- **A backend error body padded with whitespace no longer stalls the
  server.** The refusal text trimmed its end with `/\s+$/`, which is
  retried from every position of a whitespace run that is not at the end:
  quadratic, 15 s of a blocked event loop for a body with 100k blanks and
  100k newlines inside it. `trimEnd()` removes the same characters in
  linear time.
- **The `build-an-abap2ui5-app` prompt names the keys `app_act` takes.** It
  told the agent to "fill fields by label", and `app_act` resolves a
  `values` key by field id, model path or attribute name only - every value
  keyed by its label was refused. The brief says so now.
- **A view cannot make `app_act` write into the server's prototypes.**
  `setAt` walked a model path through whatever each step answered, and a
  plain object answers `__proto__` with `Object.prototype`: a field bound to
  `{/__proto__/shell}` - view XML is the backend's, a real system's when the
  client is embedded - turned a value typed into it into
  `Object.prototype.shell` for every object of the process (the card
  renderer's way back wrote card payload keys the same way). A path through
  `__proto__`, `constructor` or `prototype` is refused by `app_act` now and
  never written by `setAt`; docs/agent-snapshot.md says so. The copies the
  VS Code extension and abap2UI5/protocol vendor pick it up with their next
  re-vendor.
- **An element named `__proto__` no longer breaks the agent snapshot.** The
  control tables were looked up by plain index, so a table cell or list
  item element named `__proto__` (or `__defineGetter__`) found
  `Object.prototype` and was read as a field spec without properties - a
  TypeError, and `app_start` / `app_describe` / `app_act` failed for that
  screen. Only the tables' own keys are read now.
- **`app_start` names the session it started when its `values` are
  refused.** The app was running and kept in the client, but the refusal
  carried no session id, so it was out of reach and the agent's next
  `app_start` opened a second one. The refusal ends "(the app is running:
  session <id> - app_describe shows it)" now, as the ABAP agent addon's
  does.
- **A number field takes a number, not whatever `Number()` makes of a
  value.** `app_act` read a value for a field whose model holds a number
  with `Number()`, so `true` went out as 1, `"0x10"` as 16, `"1e3"` as 1000,
  and `"Infinity"` as `null` - the field's initial value, without a word.
  A number or a decimal string is taken now, as the agent addon's
  `describe_arg` reads it; anything else is refused naming the field.
- **`app_act`'s `row` is a row index, not whatever `Number()` makes of
  it.** `row: ""`, `false` or `[]` acted on row 0 and `row: true` on row 1
  - a pick or a row action on a row nobody named. `row` is a non-negative
  integer now (a number, or a string of digits); anything else is refused.
- **Catalogue rows, doc headings and view wires parse in linear time.**
  Their patterns retried every split of a run of blanks between two `\s*`
  (or a lazy group and `\s*$`): a SAMPLES.md row with 1000 blanks and no
  sample link - a padded header row - blocked the server for 85 s in
  `examples` (read from SAMPLES.md where no catalogue.json is), a heading line with 10k blanks took 0.4 s in
  `docs_search`, and an `.eB(...)` attribute with a long run of blanks after
  its parenthesis 14 s per 100k in the app tools. The rewrites match the
  same lines and capture the same text; a test holds them to the old
  patterns.
- **`build_backend` prebuilt, transpile and full run npm on Windows.** The
  framework checkout's `npm ci` (before serving a downloaded backend) and
  its own build's `npm ci` / `npm run downport` / `npm run auto_transpile`
  spawned `npm` without a shell. On Windows npm is `npm.cmd`, which spawn
  does not find that way (ENOENT), so those modes failed at their first npm
  step there. They go through the npm backend's `spawnNpm` now, as its own
  installs always did; a test holds every npm spawn of the server to it.
- **A long app session no longer grows the server's memory with every
  act.** Each roundtrip answers a new draft id, and the client kept every
  one a session ever had, to refuse it as "an earlier state" - about 1.5 MB
  per 10,000 acts that a long-running server never gave back. The last 100
  earlier ids are named as earlier states now; an older one is refused as
  an unknown session, naming the open ones.
- **Catalogue rows and markdown links parse in linear time.** Two patterns
  were still quadratic in text from a mirrored repository: the SAMPLES.md
  row tried the sample link after every end a text block could have, and
  scanned to the next `)` each time (0.4 s for a 50k row of "|[`A`](");
  the markdown link pattern `docs_search` flattens snippets with (and
  `examples` reads a row's docs links with) scanned to the next `]` from
  every `[` (3 s for 50k of them). Both are hand-written scanners now that
  match what the patterns matched - fuzzed against them, and identical on
  the real catalogues and the docs site.
- **A framework checkout's backend listens on 127.0.0.1 only.** Its
  `node/srv/express.mjs` binds every interface unless `HOST` is set, and the
  server started it with `PORT` alone: beside a checkout, every deployed app
  (and the framework's own) could be run by anyone who reached port 3000 on
  the network, while the npm backend has always bound loopback. The backend
  is started with `HOST=127.0.0.1` now, also over a `HOST` the user's
  environment exports.
- **The README's timeouts and popups lookup match the code.** The timeout
  note left out `A2UI5_MCP_UNIT_TIMEOUT_MS` (the unit-test runner's 10 min),
  and `migrate_report`'s popups were said to be looked for in `build/popups`
  before `../popups` - the server takes `.deps/popups`, `../popups`, then
  `build/popups`. RELEASING.md's tarball list now names the `abap2ui5-unit`
  script and `action.yml` it ships. A test holds the three to the code.
- **Security: the GitHub mirror's default base must be the user's own.**
  `<tmp>/abap2ui5-mcp-remote` has a fixed name under the temp dir - `/tmp` on
  Linux, writable by every local user - and the server took whatever it
  found there. Another user who created the directory first, or a symbolic
  link of that name, decided what the knowledge tools served (the guide the
  agent follows, a `template.json` whose files `add_agent_setup` writes into
  the user's project), and the mirror's writes and the removals a refresh
  makes followed the link into the user's own files. The default base is now
  used only while it is a real directory owned by the user and writable by
  nobody else: it is created 0700, one of the user's own that others can
  read is narrowed to 0700, and anything else is refused with the reason and
  `A2UI5_MCP_REMOTE_DIR` (which stays unchecked) as the way out.
- **Security: the default screenshot dir must be the user's own as well.**
  `<tmp>/abap2ui5-mcp-screenshots` holds the PNGs of `run_app` and
  `interact_app` and the persisted build log, under the same fixed name in
  the shared temp dir: another local user who created it first read every
  screenshot of the user's apps and handed a restarted server's `build_log`
  a `last-build.json` of their own, and a link of that name took the writes
  wherever it led. The default is used only under the same rule as the
  mirror's base now; otherwise the screenshot is still returned, not saved
  (`screenshotNotSaved` says why), and no build log is written or read there.
- **app_act: an act whose values disable or hide its own action is
  refused.** The action was checked for `enabled` before the values were
  applied, and fired after them without asking again: `OPEN` set to `false`
  together with `DEL` pressed a Delete button with `enabled="{/OPEN}"` the
  browser had just disabled. And values that hid the action left its id
  with nothing behind it - the old snapshot's entry was fired anyway, a
  control the screen no longer shows. Both are refused now before anything
  is sent, with the values taken back; an action that only moved to
  another id is still fired as itself. The agent addon refuses both the
  same way.
- **app_act: the whole event parameter object is asked for in `args`.**
  `${$parameters>/}` and `${$parameters>}` name the whole parameter object
  of a row event, which holds the row as an item or a binding context - and
  the client's internal markers for those (`{"selectedItem":{"$item":0},
  ...}`, `{"rowIndex":0,"rowContext":{"$ctx":0}}`) went out as the event
  argument, where the browser sends the controls marshalled. A value that
  holds an item or a context anywhere is refused naming `args[i]` now, as
  the agent addon does.
- **Security: the npm backend's host serves loopback requests only.** It
  listened on 127.0.0.1 and answered any `Host` and any `Origin`: a web page
  the user opened could post events to the dev apps, and through DNS
  rebinding (a name of its own resolving to 127.0.0.1) read the answers as a
  same-origin page. `lib/npm-host.mjs` now answers only requests addressed to
  `127.0.0.1`, `localhost` or `[::1]` and, when they carry an `Origin`, sent
  from a page on one of those - run_app's Chromium and the app tools are;
  anything else gets a 403.
- **The server reaches its own backend at 127.0.0.1, never at `localhost`.**
  The backend binds 127.0.0.1, but run_app's and interact_app's Chromium
  opened `http://localhost:<port>`, the start waited for the port at Node's
  default host (`localhost`) and the page's backend errors were picked out
  by the name `localhost`. Where that name resolves to `::1` first, those
  connections reached `[::1]:<port>` - which another local user can listen
  on, serving the page and answering the start - or nothing at all. All of
  them use `BACKEND_HOST` now (`appStartUrl`, `waitPort`, `isBackendUrl`,
  `backendBaseUrl`); the npm host's Host/Origin guard accepts what the
  Chromium sends from that address.
- **Downloads from GitHub are capped in size, not only in time.** The
  mirror's files, the docs tree listing and the framework's release list
  were read whole, and the prebuilt backend archive written whole, within
  their timeouts - a proxy or mirror answering with a huge or endless body
  filled the memory or the temp disk first. Text answers are read up to 8 MB
  (`TEXT_MAX_BYTES`, `readCappedText`; the largest real one is 0.34 MB),
  the archive up to 200 MB (`PREBUILT_MAX_BYTES`; 2.7 MB for 1.146.0): one
  that declares more is refused unread, one that streams more is cut at the
  cap, and the tool says so by URL. A prebuilt download cut before its file
  was open no longer raises an uncaught ENOENT from the cleanup.
- **Dependencies:** `@modelcontextprotocol/sdk` ^1.32.1 and `playwright`
  ^1.64.0. abap2UI5-bench keeps its gate versions (`@abap2ui5/linter`
  0.8.3, `@abaplint/cli` 2.120.60): they follow the app-template commit
  `bench.config.json` pins, and moving them starts a new series.

## 0.3.0 - 2026-09-30

- **npm 12.** `npm view --json` prints an array there, and the registry
  lookup read it as an object without a `version`: every lint, build and
  unit run without a pinned release failed with "the registry could not be
  asked". The lookup takes both shapes.
- **The expensive half runs on the npm package `@abap2ui5/node-runtime` -
  no framework clone.** Without a framework checkout, `build_backend`
  shallow-cloned abap2UI5 and ran `npm ci` of its devDependencies there
  (205 packages, 186 MB of node_modules for 1.145.0: Playwright, @ui5/cli,
  eslint, ...) just to get a transpiler and abaplint, then downloaded the
  release's backend. The default backend without a checkout is now the
  package: installed once per release into
  `~/.abap2ui5-mcp/runtime/<version>` with the transpiler it records,
  express within its peer range and app-template's abaplint for the lint -
  exact versions, a lockfile, `npm --ignore-scripts`; open-abap-core fetched
  with git at the commit the release was built with; and every build
  transpiles ONLY the deployed apps against the package (7-8 s), whose
  imports of framework modules are pointed at the package's own so the
  runtime never holds a second copy. `deploy_app` (into
  `~/.abap2ui5-mcp/sandbox`, linted with app-template's config against the
  package's sources), `build_backend`, `run_app`, `interact_app`,
  `run_unit_tests` (the apps' own tests, never the framework's suite) and
  `verify_app` need no checkout at all. The release is the registry's
  latest, asked through npm and cached a day, unless
  `A2UI5_MCP_RUNTIME_VERSION` pins one; a release that exports `accelerate()`
  or `compress` gets them used. A framework checkout (`A2UI5_HOME`, a
  sibling, a workspace clone made earlier) keeps every behaviour it had;
  `A2UI5_MCP_BACKEND=npm` runs on the package beside one, `=clone` restores
  the clone as the default, `build_backend` mode `npm` builds on it
  explicitly and modes `prebuilt`/`transpile` clone the framework when there
  is no checkout. `setup_status` reports which backend is in use and why,
  and for the package the release, workspace, tool versions, open-abap-core
  commit and what the next build would do. Measured here, cold npm cache:
  the install 10 s, the first build 8 s, a warm build 7 s, the unit tests
  1 s.
- **`abap2ui5-unit` and the GitHub Action run on the package too.** Against
  app-template's starter app: 16.3 s cold and 8.2 s warm, where the clone
  took 26.9 s plus 3.2 s for the action's `npm ci` and 23.2 s warm (the
  whole framework was transpiled twice per run); the workspace is 67 MB
  instead of 231 MB. The action no longer runs `npm ci` - the script
  imports none of this package's dependencies - takes a `backend` input and
  caches the workspace per backend and pin. The release is `--framework`,
  else `A2UI5_MCP_RUNTIME_VERSION`, else the project's `abaplint.jsonc`
  pin, else the latest; `--backend clone` keeps the old path, which a pin
  without a package (before 1.145.0) and a branch take by themselves. A
  workspace clone an earlier version left behind is no longer picked up
  unless the clone is asked for.
- **`abap2ui5-unit` tests every class, and a class it cannot test fails the
  run.** It deployed each class through `deploy_app`'s gate, which asks for
  `z2ui5_if_app`: a helper or model class was reported "not deployed", its
  tests never ran - and the run exited 0, a green CI over a failing test.
  Interfaces and local-class includes were never deployed at all, so a class
  using one did not transpile. Every class and interface under the paths is
  now deployed with all of its files as the repository carries them, `--class`
  narrows the tests that run (not what is deployed), and an object that
  cannot be deployed (a namespaced name) exits 2. On the package the run
  builds in a sandbox of its own: it used to share the MCP server's, so an
  unfinished app an agent had deployed failed `npm run test:unit`, and the
  run deleted the session's copy of every class it had tested.
- **A failing `setup` or `class_setup` is reported as its own class's
  failure.** The generated runner prints a test's line only after the test
  class's constructor and `setup` ran (and `class_setup` before the class's
  first line), and the failure was pinned on the test printed last: another
  class's PASSING test showed as failed in `run_unit_tests` and in the
  `abap2ui5-unit` summary, and the class whose fixture threw read "a test
  include, but the runner found no test method". The stack now names the
  fixture (`failed.fixture`, with the method that threw), and the runner
  keeps 100 stack frames instead of 10, so a failure deep in the code under
  test keeps the test class's frame. `run_unit_tests` on a class whose
  `class_setup` threw no longer answers "no test class of X in the built
  backend - deploy_app with testclasses": that hint is for a run that passed.
- **`build_backend` refuses a checkout build under
  `A2UI5_MCP_BACKEND=npm`.** Mode `npm` was already refused beside a
  checkout in use, but the mirror case went through: with the package
  chosen as the backend, modes `prebuilt`, `transpile` and `full` built a
  checkout (or cloned one first) and answered `built: true`, while
  `run_app` and `run_unit_tests` kept running on the package and said
  "backend not built". They are refused now, before a running backend is
  stopped, and `setup_status`'s hint no longer suggests them there.
- **A relative `A2UI5_MCP_WORKSPACE` works.** It was used as given, and the
  npm backend hands workspace paths to children that run in another
  directory: with `A2UI5_MCP_WORKSPACE=.abap2ui5-mcp` the lint and the
  transpiler failed with "Cannot find module" on a doubled path. It is
  resolved against the directory the server runs in now.
- **`deploy_app` refuses a name the framework or the corpus already
  defines.** The customer namespace a dev app may use holds the
  framework's own `z2ui5_*` classes and interfaces too, and `zcl_sicf`, the
  ICF handler every host boots. A dev app of such a name was written and
  built beside the original: a second copy that failed the transpile, or -
  on a checkout, whose incremental build copies the sandbox over the output
  - replaced the framework's class in what the host served. The name is
  checked against the release's `downport/` (npm backend), `src/` and
  `node/srv/` of a checkout, and the corpus' own samples, and the refusal
  says where the original is.
- **On Windows a timeout or a cancel ends the whole child tree, and no
  console window opens.** Windows has no process groups, so killing a child
  ended that child alone - and npm runs through `cmd.exe` there, so a
  timed-out or cancelled install ended the wrapper while npm and the git it
  started kept running, holding the output open: the call returned only
  when they had finished on their own. The tree is ended with `taskkill /T`
  now. And a server a desktop client starts has no console, so every child
  it spawned (npm, git, the transpiler, the backend) opened a console window
  of its own; they are started hidden.
- **`setup_status` names the abaplint install the next build makes.** After
  `abap2ui5-unit` installed a release (without the lint's `@abaplint/cli`),
  or after app-template moved its pin, the next `build_backend` ran an npm
  install that `nextBuild` did not mention.
- **A build killed half-way no longer leaves its output behind for good.**
  The npm backend's build, open-abap-core fetch and `abap2ui5-unit` run
  clean up in a `finally` that a killed process never reaches - and closing
  the MCP session mid-build is such a kill: every one left a staging
  directory of up to 22 MB in `~/.abap2ui5-mcp/runtime/<version>`. Their
  names now carry the process id, and the next build removes those whose
  process is gone.
- **A cached "latest" the registry no longer has is asked again.** The
  registry's latest release is cached a day; when the release it named
  could not be installed any more (unpublished, or npm pointed at another
  registry since), every lint and build failed with npm's "notarget" until
  the cache expired. The registry is now asked again, once, and the release
  it names now is installed. A pinned release is never swapped for another.
- **The registry lookup and the install read the same npm config.** `npm
  view` ran in the directory the server was started in, the install in the
  workspace: a project `.npmrc` there decided which registry was asked for
  the latest release, never which one it was installed from. Both run in
  the workspace now and follow the user's npm config and `npm_config_*`.
- **The GitHub Action no longer runs its `paths` input as shell code.** The
  test step read `set -- ${{ inputs.paths }}`, and the runner pastes an
  expression into the script before bash parses it: a `paths` of
  `src; exit 0 #` passed the step without running a test, and any `$`, `;`
  or backtick in a path was code. Every input now reaches the scripts
  through `env:`, and the pin and backend the cache key is made of are
  reduced to a name before they go to `$GITHUB_OUTPUT` (a newline in the
  `framework` input was a second output line).

- **Answers fit the client.** Claude Code refuses a tool result over 25,000
  tokens, and three defaults went far over: `scaffold_app` (~280 KB, the
  whole template), `pitfalls` without a query (~120 KB) and `examples` with a
  large `limit` (~135 KB at 200). Each is now paged at about 60,000
  characters (`lib/budget.mjs`) and names the arguments that fetch the rest:
  `scaffold_app` returns every file that fits, smallest first (the class,
  its sidecar and the configs always), lists the others under `remaining`
  and takes them back through the new `files` argument; `pitfalls` pages by
  whole section and `examples` by entry, both with a new `offset`. `examples`'
  `matches` is now the total, with `returned` for the page.
- **`setup_status` sees a Playwright-managed Chromium.** It only probed three
  hard-coded paths (one of them the `/opt/pw-browsers` link of a sandbox
  image) and reported a machine with `npx playwright install chromium` done
  as having no browser. `resolveChromium` asks Playwright for its own
  executable after `A2UI5_MCP_CHROMIUM` and `CHROMIUM_BIN` (the linter's
  variable, now honoured by `run_app` too), keeps the system paths as the
  fallback with the sandbox link last, and `setup_status` reports the source.
- **A failed `verify_app` is a failed call.** It answered `isError: false`
  with `ok: false` inside when a stage stopped it; a client going by the
  protocol's flag saw it green. `isError` is now set whenever `stoppedAt` is.
- **String arguments are checked against the schema.** `capabilities` with
  `{ query: 42 }` answered "query.toLowerCase is not a function"; every
  argument a tool's schema declares a string is now refused by name when it
  is not one, once, before any handler runs.
- **Three wrong pointers.** `generation_rules` linked
  `docs/cookbook/overview`, a page the site never had (now the cookbook's
  index; a test checks every docs link against a local docs checkout);
  `scaffold_app`'s schema advertised `^[zy]c[lx]_` while the template enforces
  `^z(cl|cx)_`; and `run_unit_tests`' `class_names` errors showed the example
  `["sap.m.Wizard"]`, which is `scope_of`'s.
- **`validate_view` keeps the property findings when the render gate cannot
  start.** Without `@abap2ui5/linter-render`, or with a Chromium that will not
  launch, the linter throws, and the tool returned that throw - an error or
  5 KB of Playwright's ANSI launch log - instead of the findings the property
  gate had already computed. It now repeats the check with `render: false`,
  says why in `notes` and `renderSkipped`, and answers.
- **The project's own linter is found.** app-template ships
  `@abap2ui5/linter` as a devDependency, yet the server started in such a
  project said "linter checkout not found - clone it as a sibling". After the
  sibling checkouts, `<cwd>/node_modules/@abap2ui5/linter` and the server's
  own `node_modules` are candidates now; the missing-linter message and the
  README's Level 1 name all the ways in, including
  `npx -p @abap2ui5/mcp-server -p @abap2ui5/linter -p @abap2ui5/linter-render
  abap2ui5-mcp`. The README's "~3 MB" for Level 1 was the linter without its
  render runtime; with it (the `@openui5` libraries and Playwright) the
  install is ~150-200 MB, and it now says so.
- **The framework clone is the release, not its 7.02 downport.** Without a
  checkout, `build_backend` and an unpinned `abap2ui5-unit` cloned the tag
  GitHub's `releases/latest` names - and the framework publishes every
  version twice, `X.Y.Z` and seconds later `X.Y.Z-702`, so "latest" was the
  downport (downported sources, no prebuilt backend). The release list is
  read instead and the highest plain `X.Y.Z` taken.
- **`scaffold_app` escapes what it writes.** The package text and the
  repository name were spliced into the XML sidecars and `package.json` raw,
  as a `String.replace` replacement string: `R&D <tools>` produced
  unparseable XML, `my"repo` an unparseable `package.json`, and `$&` was
  expanded into the matched text. Both are now escaped for the format they
  land in and substituted through replacer functions.
- **The mirror stays inside its directory.** The template mirror joined
  every path `template.json` lists (and the docs mirror every path the tree
  listing names) onto the cache directory unchecked, so an entry like
  `../../x` was fetched and written outside it. Listed paths now pass the
  same whitelist as an agent's path; one bad entry refuses the mirror.
- **A stale `GITHUB_TOKEN` no longer breaks the GitHub mirror.** The token
  was sent to `raw.githubusercontent.com` too, which answers a token it does
  not accept with 404 - every knowledge tool then reported every file as
  missing. It now goes to `api.github.com` only, and a token the API refuses
  (401/403) is dropped with one warning on stderr and the request repeated
  without it. A used-up unauthenticated API limit (the docs tree listing) is
  reported as that, with the token as the remedy, instead of a bare
  `HTTP 403`.
- **`run_app` boots with the corpus' local UI5, and honours `timeout_ms`.**
  The framework page's hash-only CSP blocks the inline scripts the SOURCE
  `sap-ui-core.js` from the local `@openui5` packages `document.write()`s, so
  with a samples-controls checkout beside it no app ever booted; the browser
  context now bypasses CSP exactly when local sources are served (with the
  CDN the page keeps its own policy). The boot wait passed `{ timeout }` as
  `waitForFunction`'s page argument instead of its options, so `timeout_ms`
  (run_app, interact_app, verify_app) was ignored and every boot waited
  Playwright's default 30 s.
- **The second dev app lints.** `deploy_app` without a `description` wrote
  the constant `MCP dev app` into every sidecar, and abaplint's
  `identical_descriptions` (on in app-template's config, which lints the
  framework sandbox) failed every app after the first - `verify_app` stopped
  at deploy. The default now names the class.
- **Removed apps leave the build.** The incremental build copied the sandbox
  into the framework's `node/downport` and never took anything out: after
  `remove_app` the class was still transpiled (a broken one kept failing
  every `build_backend`), a redeploy without `testclasses` kept the old test
  include running, and `abap2ui5-unit` left every class it tested in a
  developer's checkout. The copies are now tracked in a manifest inside
  `node/downport` (`.abap2ui5-mcp-dev-copies.json`) and removed once their
  sandbox source is gone - by the build and by `remove_app` itself; the
  framework's own files there are never touched. The sandbox's
  `package.devc.xml` is no longer copied over the framework's.
- **Security: no registry fallback for abaplint and the transpiler.** The
  lint ran `npx abaplint` and the incremental build `npx abap_transpile`;
  in a checkout without its own install npx did not fail but, with no TTY
  to prompt on, installed whatever the registry has under that name - and
  `abap_transpile` is an unclaimed name there (dependency confusion). Both
  now run the checkout's own `node_modules/@abaplint/cli` /
  `@abaplint/transpiler-cli` bin with node, and a missing install is a
  message naming the checkout and `npm ci`.
- **`npx --yes @abap2ui5/mcp-server` runs the server.** 0.2.0 shipped two
  bins, `abap2ui5-mcp` and `abap2ui5-unit`, and none named after the package,
  so npx stopped with "could not determine executable to run" - the command
  the README, the docs, the VS Code extension and app-template's `.mcp.json`
  all give. The bin `mcp-server` fixes that from this version on; the README
  now leads with `npx --yes -p @abap2ui5/mcp-server abap2ui5-mcp`, which 0.2.0
  answers too. The release workflow runs the packed tarball through npx the
  way users do (`scripts/pack-smoke.mjs`) and moves the floating major tag
  `v0` - which `uses: abap2UI5/mcp-server@v0` names and which never existed -
  to each release; until then the README pins `@v0.2.0`.
- **The server exits with its client.** It stopped only on SIGINT/SIGTERM,
  but a client ends a stdio session by closing the pipe, and under `npx` a
  SIGTERM reaches npm rather than the server - so node, the warm Chromium and
  the express backend outlived every session, and the next one's `backend
  start` met the old backend on the port. An ended or closed stdin and SIGHUP
  now shut down like the signals do: browsers closed, the backend stopped,
  every running build/lint child's process tree killed, with a five-second
  hard stop.
- **Dependencies:** `@modelcontextprotocol/sdk` ^1.30.1 and `playwright`
  ^1.63.0 (lockfile refreshed within range). The linter's render runtime is
  now published as `@abap2ui5/linter-render` (formerly
  `@abap2ui5/render-runtime`); the docs and comments that name the install
  say so.

## 0.2.0 - 2026-09-25

- **Review round over the new tools, six fixes.** `build_backend` mode
  `transpile` passed the schema and the build but not the server's own mode
  gate; `verify_app` never hydrated the app-template mirror its deploy stage
  reads, so its message named a remedy that did not work through it; the
  `abap2ui5-unit` bin did nothing when started through npm's symlink (the
  main guard compared the link, not the real path) and `--help` printed its
  shebang; a workspace clone on another release than the project's pin was
  used instead of replaced; a download that died mid-stream could turn the
  "never rejects" download into a rejection on Windows; and the mirror tests
  failed in a sibling workspace although nothing was wrong.

- **Unit tests in CI, without a system.** `scripts/ci-unit.mjs` — shipped as
  the bin `abap2ui5-unit` and wrapped by `action.yml` as the composite GitHub
  Action `abap2UI5/mcp-server@v0` — clones the framework at the release the
  project's `abaplint.jsonc` pins, gets its backend (the release asset, or
  the framework's own build), deploys every class under `src` with its test
  include into the framework sandbox, transpiles once and runs the tests
  through the generated runner filtered to those classes; a step summary
  names every test method and the first failure. Measured against
  app-template's starter app: 17 s with a built framework next door.
- **New tool `verify_app`.** Validate, deploy, build, unit and boot in one
  call, stopping at the first failing stage; `stages` carries every result,
  `stoppedAt` the stage to read.
- **`build_backend` mode `transpile`.** The framework's own build in its
  checkout (`npm run downport` + `auto_transpile`, a few minutes, no corpus)
  — what `auto` falls back to when the release carries no prebuilt asset
  yet, said in the log. `run_unit_tests` takes `class_names` for several
  classes in one run.

- **The whole loop with one checkout, or none.** The dev sandbox has a second
  home: with no samples-controls checkout, `deploy_app` writes into the
  abap2UI5 checkout's `node/zz_dev` and lints with app-template's own
  `abaplint.jsonc` (the framework sources as the dependency — the lint a real
  project runs, 2-3 s), the incremental build copies from there, `read_app`,
  `remove_app` and `run_unit_tests` follow. `build_backend` mode `prebuilt`
  (and `auto` without a prior build) clones the framework's latest release
  into `~/.abap2ui5-mcp` (`A2UI5_MCP_WORKSPACE`) when no checkout is there
  and nothing is configured. `deploy_app`'s sidecar now carries the UTF-8 BOM
  abapGit writes — the template's `xml_bom` rule caught its absence on the
  first deploy into the new sandbox.
- **New tool `setup_status`.** One read: which checkout each tool would use
  (local, GitHub mirror, or missing and why), the sandbox and what is
  deployed in it, whether the backend is built, prebuilt and running, where a
  framework clone would land, and whether git, tar, npx and a Chromium are
  there.

- **The cheap half works without a single checkout.** When no local checkout
  resolves and no env var is set, the knowledge tools (`app_guide`,
  `api_reference`, `pitfalls`, `capabilities`, `examples`, `docs_search`,
  `scaffold_app`, `generation_rules`) and the resources read their files from
  GitHub into a per-user cache that the server treats as a read-only checkout
  (`lib/remote.mjs`; a day old at most, `A2UI5_MCP_REMOTE=0` or
  `A2UI5_MCP_OFFLINE=1` switch it off). A set env var stays authoritative and a
  failed download degrades to the old message plus the reason. The tools that
  write or build refuse the mirror with the clone command. `lib/repo-dirs.json`
  gained the framework's own entry (`a2ui5`) for the mirror URL.
- **New tool `read_example`.** The source of a sample an `examples` hit named,
  by class or by repo + path — from the checkout, or fetched from GitHub.
- **`build_backend` mode `prebuilt`, and `auto` uses it first.** The
  framework's release workflow attaches `backend-<version>.tar.gz` to every
  release; the server downloads and unpacks it into the abap2UI5 checkout in
  about a minute instead of the tens-of-minutes full build, and needs only that
  checkout for it. The incremental transpile now works on top of it (the
  framework's own `node/deps` libraries are used when they are there; the
  corpus-style clone and patch only otherwise). `run_app` no longer requires
  samples-controls: UI5 comes from the CDN when the corpus is not there to
  serve it locally. A failed download is reported, never turned into a full
  build.
- **New tool `interact_app`.** Boot an app, then click, fill, press and wait
  through a short script and photograph the result — the event branch of
  `main( )`, which no tool without a system could reach before. The first
  failing action stops the script; the picture is still taken.
- **New tool `run_unit_tests`, and `deploy_app` takes `testclasses`.** The
  local test classes are written beside the app (the sidecar carries
  `WITH_UNIT_TESTS`), transpiled by the next build, and run in the open-abap
  runtime — filtered to the one class through the generated runner, or the
  whole tree. `remove_app` and `read_app` know about the include.

- **Three new tools.** `fix_view` applies the linter's mechanical fixes to a
  source and returns the corrected source (it writes nothing — the agent
  decides where it goes), reporting which findings were fixed and which
  remain; `validate_view` findings now carry `fixable: true` where `fix_view`
  can clear them. `build_log` pages through the last build's full retained
  output — the error a 30-line tail cut off used to cost another
  tens-of-minutes build to see — persisted across server restarts. `read_app`
  reads a deployed dev app back from `src/zz_dev/` (same name gate as
  deploy/remove) and says whether the built backend already carries it.
- **Cancellation reaches the children.** The MCP request's abort signal
  (`notifications/cancelled`) now kills the spawned process tree of
  `build_backend`, `run_app`, `deploy_app`'s lint and `scope_of` — a
  cancelled build no longer keeps transpiling under a request nobody is
  waiting for.
- **Two backend-lifecycle bugs.** A killed backend's late exit event cleared
  the NEW backend's reference (kill() is asynchronous), leaving a live
  express server that status denied and stop could not reach; and two
  concurrent starts could spawn two servers onto one port — startBackend is
  single-flight now, the way buildBackend already was.
- **Logging and completions declared.** Diagnostics travel as MCP
  `notifications/message` once the transport is up (stderr stays the
  fallback), and the `abap2ui5://guide/{chapter}` template completes its
  argument from the guide's live chapter headings — advisory, so a missing
  checkout answers an empty list, never an error.
- **A warm renderer for the fast loop.** Where the linter accepts an
  already-open renderer (its `{ renderer }` option and `./render` export),
  validate_view and screenshot_view keep one Chromium warm across calls —
  the cold start dominated both — keyed per theme, shared by concurrent
  calls (the renderer's own page pool queues them), closed on shutdown, and
  dropped-and-relaunched when it dies (that call falls back cold). All
  feature-detected: an older linter keeps exactly the cold path it had.
- **Progress from the fast loop.** `validate_view` and `screenshot_view`
  forward the linter's onProgress phases when a progressToken is sent (an
  older linter simply ignores the option), and `deploy_app` marks its
  abaplint pass with start/end progress.
- **The live-read contract, made affordable.** Parses are cached per file
  version (path, mtimeMs, size) — a pulled or edited file invalidates
  itself — for the docs tree, the three sample catalogues, the client
  interface and CAPABILITIES.md; the linter's package.json is no longer
  re-parsed per import, and the benign-noise list is resolved per call
  instead of frozen at server start, so a corpus checked out later is found
  without a restart.
- **Arguments that reach spawn argv are validated** (`scope_of` entities: an
  array of bounded, non-empty strings, refused by name otherwise), and the
  prose stopped quoting sizes of sibling artifacts ("the 669-line
  interface") that nothing re-measures — a gate now refuses line-count
  claims in tool and resource descriptions.

## 0.1.1 - 2026-08-31

- **Every enumerated argument is checked, and every numeric one is bounded.**
  The schemas declare `enum` and `type: number`; a client is free to send
  anything anyway, and only `pitfalls` and `api_reference` said so. The rest
  fell through: `build_backend` read `args.mode || 'auto'`, so
  `mode: "incremental "` started a full build - tens of minutes to prove that a
  typo is not a mode; `backend` answered `status` for any action it did not
  recognise; `capabilities`, and `examples` for `repo`/`area`, filtered every
  entry away and reported no matches, which reads as an answer. `limit: 0`
  returned the entire catalogue and `limit: "abc"` returned nothing;
  `timeout_ms` had no ceiling and a viewport could be `99999x99999`. One helper
  (`lib/args.mjs`) now does both jobs, and an invalid argument comes back as a
  sentence naming what is accepted.
- **A sibling checkout is identified, not just probed for a file two
  repositories share.** `samples` and `samples-stack` both probed `SAMPLES.md`,
  so `SAMPLES_HOME` pointed at the wrong one resolved cheerfully and answered
  from the wrong catalogue; the linter probed a bare `package.json`, so any Node
  project in a directory named `linter` resolved as the linter and failed later
  and elsewhere. `lib/repo-dirs.json` entries can now carry identity checks,
  which only ever rule a candidate out and are skipped where the file they read
  is absent - a checkout from before `catalogue.json` still resolves.
- **Lints no longer race over one config file.** `deploy_app` writes
  `.abaplint-mcp-dev.jsonc` into the corpus root and deletes it in a `finally`;
  two calls at once meant the first to finish removed the config the second was
  still being linted against. Lints are queued now, keeping the file name the
  corpus gitignores.
- **The server survives an uncaught throw**, logging it to stderr instead of
  taking the stdio session, the built backend and the browser down with it. And
  `run_app` writes its screenshot to `<tmp>/abap2ui5-mcp-screenshots` rather
  than into the install directory - which is inside `node_modules` for an npm
  install - with `A2UI5_MCP_SCREENSHOT_DIR` to put it somewhere you keep.
- **Gates for the rules that had none.** CI clones the framework checkout, so
  the four tools and five resources that read it are exercised rather than
  skipped; the stdio smoke calls `examples`, the parser that has silently
  broken twice; the count drift gate reads spelled-out numbers and every
  `lib/*.mjs`; the ASCII rule is checked over the sources; and the release
  workflow refuses a tag whose changelog section is missing or whose
  `Unreleased` block is not empty. Plus tests for the scaffold substitution
  engine, the linter exports-map resolution and the prompt dispatch, which is a
  map now rather than a ternary that gave every unrecognised prompt the porting
  brief.

- **MCP resources and prompts, next to the tools.** The server used to declare
  `{ tools: {} }` and nothing else — a client that surfaces resources or
  prompts saw an empty server, and an agent had to learn from sixteen
  descriptions that `app_guide` comes first. The knowledge documents the tools
  slice are now also readable whole, under stable `abap2ui5://` URIs (the
  app-building guide plus a `guide/{chapter}` template, the client API
  summary, CAPABILITIES.md, the porting rulebook, both pitfall catalogues) —
  same live reads from the sibling checkouts, listing free of any file access,
  and a read against a missing checkout failing with the same actionable
  message the tool returns (the sibling table moved to `lib/siblings.mjs` so
  there is one copy of those words). Two prompts render the workflow itself:
  `build-an-abap2ui5-app` and `port-a-ui5-sample`, orchestration scripts over
  the existing tools that duplicate none of their content. The tool-surface
  drift gate covers both new surfaces: README tables and counts are checked
  against the arrays, and every tool a rendered prompt names must exist.

- **The README installs from npm.** Level 1 no longer asks for a clone of this
  repository — `npx --yes @abap2ui5/mcp-server` is the command, and a checkout
  is named only as what you need to work ON the server. The client-registration
  snippets show the same shape, with `node /path/to/server.mjs` as the
  alternative rather than the default. The `npm ci` install is ~45 MB and
  19 MB of that is the Playwright driver only `run_app` imports, so the README
  says so where somebody first pays it.
- **`npm run check`** — the ecosystem-wide name for "what CI will say about
  this tree". Here CI runs the test suite and nothing else, so it is `npm test`.

## 0.1.0 - 2026-08-18

The first version on npm. Before it, the server was installable only as
`npx --yes github:abap2UI5/mcp-server` — whatever `main` held that minute.
Everything below is what 0.1.0 carries.

- **Renamed: the repository is `mcp-server`, the package is `@abap2ui5/mcp-server`.**
  `mcp` names a protocol; `mcp-server` names the thing, which is what somebody
  scanning the organisation's repository list needs to read without clicking.
  The rename happened before the first publish on purpose: a package name is
  the one thing a release cannot take back, and a repository whose name differs
  from its only package is a discrepancy nobody has to inherit.

  `lib/repo-dirs.json` — the ecosystem's rename history — now carries an entry
  for this server itself, listing `mcp-server` and `ai-mcp`. It resolves
  nothing for its own sake, but a consumer that looks for a local checkout by
  directory name (abap2UI5/vscode-extension does, before falling back to npx)
  would otherwise miss one carrying the previous name.

- **`scaffold_app`: the files a new project starts from.** The server could
  tell an agent how to write a class (`app_guide`) and where to put one so it
  could be run (`deploy_app`, into the corpus' scratch package) — but not how
  to start a REPOSITORY, which is what somebody building an app of their own
  actually needs. Everything around the class is the part an agent cannot
  invent: the abaplint config with the framework pinned at a release under the
  `branch` key, the `abap2ui5lint.jsonc` the render gate needs to run rather
  than skip, the CI workflow, the `.abapgit.xml`, and the `.clas.xml` sidecar
  whose `CLSNAME` must match the class or the object does not activate at all.
  Served live from abap2UI5/app-template, the repository this ecosystem
  already points people at, rather than embedded — a copy here would be a
  second answer to "what does a new project look like".

  `class` renames it throughout: the ABAP, the sidecar's `CLSNAME` (upper case
  there, lower in the source — that asymmetry is why the template ships a
  rename script rather than an instruction) and the file names. The name is
  validated before it is substituted, since it reaches file paths. Proven end
  to end: a scaffolded project installs and passes `npm run check` — abaplint
  0 issues, linter 0 findings with the render gate on.

- **`screenshot_view`: an agent can SEE the view in seconds.** The linter
  gained `--screenshot` — it reconstructs the view from the builder calls,
  seeds it from the class's own `TYPES`/`DATA` and photographs it in the same
  headless harness its render gate already runs — and this server had no way
  to reach it. The only way to look at anything was `run_app`, which boots the
  REAL app and therefore needs the whole framework transpiled first: tens of
  minutes for the first build, minutes for every rebuild after an edit. So the
  loop was "write ABAP, get a verdict in seconds, then pay a build to look at
  it, or never look at it". A dedicated tool rather than a flag on
  `validate_view`, because it is a different question (is this legal / what
  does it look like), it takes different arguments (viewports, theme, preview
  data) and it needs the render runtime and a browser, which the property gate
  does not. Several viewports come back from ONE browser session, each as an
  MCP `image` block — the way `run_app` has always returned its screenshot.

- **`app_guide`: the rulebook for the job this server is for.** The one
  rulebook on offer, `generation_rules`, serves samples-controls'
  `generation-prompt.txt`, whose first line is *"You are porting one official
  UI5 demo kit sample to abap2UI5"* — while the tool described itself as "the
  canonical rulebook for writing an abap2UI5 app". An agent building a user's
  app was being handed the porting brief: an input sample it does not have, a
  `z2ui5_cl_smpc_app_<n>` convention that is not its app's, and 1:1 fidelity
  to something that does not exist. abap2UI5 maintains the right document
  beside its sources (`docs/agents/building-apps.md`, deliberately
  self-contained so no web access is needed); it is served live and sliced by
  chapter, the way `pitfalls` slices the skills. The porting brief stays where
  it was, and both descriptions now say which job they are for.

- **An agent can deploy the app it actually wrote.** `deploy_app` enforced
  `^z2ui5_cl_[a-z0-9_]+$` — the naming convention of the demo-kit PORTS — and
  the ecosystem's own starting point, `abap2UI5/app-template`, ships
  `zcl_app_001`. So an agent that followed the recommended path could not
  deploy, build or look at the thing it had just been told to write. Any
  customer-namespace class name is accepted now (`^[zy][a-z0-9_]*$`, <= 30
  chars), and the dev lint config was widened the same way — it forced
  `^Z2UI5_CL_` one layer down, which would have failed the very name this
  server had just accepted. The safety property is unchanged and tested: the
  name becomes a PATH under `src/zz_dev`, so it is still a whitelist admitting
  no separator, dot or space, and no name can reach outside the sandbox.

- **A finding arrives explained.** `validate_view` returned a rule id and a
  one-line message; the paragraph saying why the defect matters and what the
  fix looks like existed only on the published rules page — a web fetch
  mid-task, and one an agent may not be able to make at all. The linter now
  exports that prose (`./rule-docs`), and each rule that fired comes back
  under `rules`, keyed by id so twelve findings of one type cost one
  explanation. The one-line summary always, the full paragraph on
  `explain: true` — a first run on an unfamiliar class can hit a dozen
  distinct rules, and a dozen paragraphs would crowd out the findings they are
  about. An older linter checkout without that export costs the explanations
  and nothing else.

- **The catalogue rows are read whole.** Two things the parser dropped on the
  floor: the per-sample `docs:` links — the cookbook chapters somebody decided
  each app is the worked example of, which it knew about only well enough to
  SKIP while looking for the keywords — and, worse, the TITLE of every port in
  samples-controls. Its rows carry the whole header in bold with no dash after
  it (`| **sap.m.Bar**<br>…`) and the row pattern required the dash, so 430 of
  the 614 apps parsed as rows with no header at all: the title fell back to
  the section, and every port announced itself as the LIBRARY it belongs to
  while the control an agent asked for survived only inside the keyword blob.
  The docs links are searchable by nobody on purpose — almost every row in
  `samples` carries one starting `cookbook/`, so a query for "cookbook" would
  match the whole catalogue.

- **`examples` searches all three sample repositories, not one.** The tool
  read `abap2UI5/samples` and nothing else, so two thirds of the answer was
  invisible to it: `samples-controls` (430 ports of the UI5 demo kit — the
  answer to "how do I express sap.m.Wizard") and `samples-stack` (32 apps that
  need an OData service, RAP, APC or the launchpad, which is exactly what an
  agent must know before proposing one). 152 apps searchable, 614 now. Each
  entry names its `repo`, and a new `repo` filter narrows to one. A repository
  that is not checked out is REPORTED rather than fatal — a thinner answer to
  "has somebody built this" beats a refusal — and only all three missing is an
  error. This became possible because the three catalogues now render the
  identical row from the same two lines on the class (`" @summary`,
  `" @keywords`), so one parser reads all of them.

- **The row parser reads the summary sentence, and could not have.** The
  catalogues grew a second kind of block under the row title — the sentence, in
  normal type rather than in `<sub>` — and the old pattern matched `<br><sub>`
  blocks only. It would have matched no rows at all, and that failure looks
  like "there are no samples for that" rather than like a parse error. The
  blocks are matched as a group and classified afterwards, which is the same
  fix the `@docs` links needed, and the tests now cover both kinds.

- **`validate_view` judges a source by its own project's config.** It read
  samples-controls' `abap2ui5lint.jsonc` unconditionally, which is right when
  porting demo-kit samples and wrong for everyone else: an app in another
  repository was measured against that corpus' rule overrides, allow list and
  UI5 floor, with no argument to say otherwise — while the tool's own
  description promised the opposite. New `project_dir` argument; without it,
  the working directory, then the corpus. A named project is taken at its
  word: its config or none, never a silent fallback onto someone else's.

- **`stripJsonc` deleted the wrong character.** Trailing-comma offsets were
  collected in UTF-16 code units and dropped by code point, so one astral
  character — an emoji in a description is enough — shifted every later index
  and left unparseable JSON behind. It reads `abaplint.jsonc` out of a
  repository this server does not own, so the input was never ours to
  constrain.

- **The dev lint config is removed again.** `devLintConfig( )` writes
  `.abaplint-mcp-dev.jsonc` into the ROOT of the samples-controls checkout on
  every lint (it has to — the config's `files` glob resolves from there) and
  left it behind. That it never showed up in a commit rested on one line in
  another repository's `.gitignore`.

- **Two live reads say what is missing.** A checkout can be present and a file
  absent — an older revision, a half-finished pull, a rename upstream — and
  `generation_rules` and `capabilities` answered that with a raw `ENOENT`
  stack trace. They now name the file and say `git pull`, as `pitfalls`
  already did.

- **Setup is documented in three levels**, because the tools do not all cost
  the same: validating views needs one 3 MB checkout, the catalogues need two
  more, and the screenshot loop needs a browser and a first build that takes
  tens of minutes. Registering the server was documented for `claude mcp add`
  alone while the first paragraph promised Cursor, VS Code and any MCP client;
  there is a plain `mcp.json` block for those now.

- **CI clones `samples-controls`,** not `ai-demokit` — that repository was
  renamed, and the clone worked only through GitHub's redirect.

- **The release proves the tarball, not just the working tree.** `npm test`
  runs where every file exists whether or not `files` lists it, so the one
  defect this package can ship — a `lib/` module left out of the allowlist —
  was invisible to the entire suite, and the release job only printed the
  tarball contents. It now installs the tarball into a scratch project and
  drives the installed `bin` over stdio: initialize, `tools/list`, and one
  tool call with every checkout absent, which has to come back as the
  actionable message rather than a crash.
