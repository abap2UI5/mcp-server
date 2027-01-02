# The system mode

> Part of the agent documentation of mcp-server. [AGENTS.md](../../AGENTS.md) is the
> entry and holds the rules that always apply; this page is read when the work
> touches its subject.

The app tools against a real SAP system: lib/system.mjs, lib/system-tools.mjs, lib/system-write.mjs, lib/handlers-system.mjs.

**`A2UI5_MCP_SYSTEM_URL` turns the server into something else**: the app
tools against a REAL SAP system, for the MCP clients that are not the VS Code
extension (Claude Desktop above all - the extension's system server is
offered to the clients of its own window only, by design: its URL carries a
token that acts with the stored credentials). With the variable set,
`tools/list` answers `SYSTEM_TOOLS` instead of `TOOLS`, `prompts/list` is
empty (both prompts orchestrate the sandbox loop), a sandbox tool name is
refused naming the mode, and every call goes to `handleSystem` in
`server.mjs` - no hydrate, no checkout, no backend. The resources stay (the
MCP Apps screen among them, which works unchanged: it only builds `app_act`
calls). A user who wants both registers the server twice; the two never
share a tool name inside one server.

- **The same client, a different transport.** `createSystemClient` is
  `createAppClient` with the options docs/agent-snapshot.md "Embedding the
  client" names - `transport` (one request to the endpoint, through
  `createSystemHttp`), `location` (the system's launch URL plus
  `app_start`), `backendHint` (`system_status`) - exactly how the extension
  embeds its vendored copy. The CSRF handshake and the `sap-contextid` stay
  the client's; the transport must not do them again. The endpoint is the
  launch URL without the class (`systemEndpoint`, the extension's
  `agentEndpoint`: `{class}` in the path, or credentials in the URL, are
  refused).
- **The logon** is Basic authentication on every request plus a cookie jar
  (`cookieJar`: a CSRF token layer binds its token to the session cookie).
  `A2UI5_MCP_SYSTEM_PASSWORD_CMD` keeps the password out of the client's
  config file: a shell command, run once and kept in memory, never shown -
  neither its output nor the command itself is in any answer or error
  (`describeConfig`).
- **The breaker - do not weaken it.** SAP locks a user after a few failed
  logons and an agent retries, so a `401` trips `createSystemHttp`: every
  later request with the same password is refused by `ready()` without
  being sent, until the server restarts or the password command answers a
  different one. Requests go one at a time until a 2xx proved the logon -
  a gateway's 503 proves nothing. The handlers call `sys.ready()` before the client, so the
  refusal reads as itself rather than as "the backend did not answer". The
  `401`'s body is replaced by a sentence (the system's logon page is HTML
  noise) - the client shows it as `HTTP 401: ...`.
- **`system_status` wants the start page, not any 200.** An ICF node
  with a form logon answers Basic credentials it does not take with its
  HTML logon page - a 200 - and that read as "accepted the logon".
  `checkSystem` now requires the component the framework's shell declares
  (`data-name="z2ui5"`, or the bootstrap's `"z2ui5": "./"` resource root -
  `z2ui5_cl_ui5_http_handler=>_http_get`, `isStartPage`); the endpoint's
  path alone is no marker, a logon page's form action carries it.
- **A misconfiguration starts the server.** `systemConfig` collects
  `problems` instead of throwing, and every tool answers with them: in a
  desktop client the tool answer is the only place a user sees anything.
- **node http(s), not fetch**: one system's self-signed certificate is
  accepted per request, never by a global switch; `NODE_EXTRA_CA_CERTS` is
  the better answer and needs no code. Network failures become sentences
  (`networkProblem`). No HTTP proxy.
- **The certificate pin - do not weaken it.** `A2UI5_MCP_SYSTEM_CERT_SHA256`
  connects without CA verification and compares the peer's
  `fingerprint256` with the pin on `secureConnect` BEFORE the request is
  ended (`whenPinned` in `nodeRequest`, the VS Code extension's
  `whenTrusted`): a `ClientRequest` writes nothing - the Basic header
  included - until `end( )`, so a mismatch destroys the request with
  nothing sent (`CERT_PIN_MISMATCH`). Per request, so a kept-alive socket is
  checked again. Pinned connections have an agent without a TLS session
  cache (`pinnedAgent`): a resumed session presents no certificate to compare. Strict: with a pin, a CA-verified certificate that is not
  the pinned one is refused too. The blanket `A2UI5_MCP_SYSTEM_INSECURE_TLS`
  stays for the read-only mode: `writeConfig` makes it a problem of every
  write tool, together with plain `http:` off the loopback (`plainHttp`,
  also a `warnings` entry of `describeConfig`, i.e. of `system_status`).
  `describeTls` is the one sentence for what is active. A pin beside the
  blanket flag, a pin that is no fingerprint, or a pin on an `http:` URL is
  a `problems` entry, never ignored.
- **The password command** runs as a process-group leader on POSIX
  (`detached`), is tracked for the shutdown (`adoptChild`) and its whole
  tree is killed on the timeout (`killChildTree`, `lib/spawn.mjs`) - the
  shell alone left the lookup it started running.
- `test/system.test.mjs` covers the pure halves against injected requests
  and runs the real server over stdio against `test/helpers/fake-system.mjs`
  - Basic logon, a session cookie, a CSRF token layer, the ADT search, and a
  recorded sample session replayed (the start request's location checked
  against the fake system's own URL): one sandbox registration's worth of
  confidence without a system. The breaker test asserts that exactly ONE
  request reached the system.

## The write half — `lib/system-write.mjs` (experimental, opt-in)

**This half has only been tested against the fake system, not a real one.**
`test/helpers/fake-system.mjs` answers the ADT endpoints from the same
request shapes the client was written from, so the tests prove the sequence,
the refusals and the unlock - and nothing about what a real ADT answers. Keep
that sentence in the tool descriptions, the README, SECURITY.md and here
until somebody has run it on a system; `test/tool-surface.test.mjs` fails
when the README or this file loses it.

With `A2UI5_MCP_SYSTEM_WRITE=1` beside the system URL, `tools/list` answers
`SYSTEM_WRITE_TOOLS` after `SYSTEM_TOOLS` (`lib/system-tools.mjs`):
`system_write_class` (create-or-update a global class from `.clas.abap`,
optional `.clas.testclasses.abap`, the description from `.clas.xml`: lock,
write what differs, unlock - the class stays inactive), `system_activate`
(the activation messages with abapGit file, line and column) and
`system_unit_tests` (ABAP Unit through ADT). Without the variable they are
not listed, and `handleSystem` refuses a call by name before anything runs.

- **The same logon, a conversation of its own.** Every request goes through
  `sys.send` (`createSystemHttp`): Basic authentication, the per-request TLS
  rule, the breaker, `networkProblem`. What an ADT conversation adds
  (`adtSession`) is a cookie jar of its OWN, passed as `send`'s `jar` option
  - a stateful ADT session's cookies must not ride on the app tools'
  roundtrips - the CSRF token (fetched by the first GET, `x-csrf-token:
  fetch`), and `X-sap-adt-sessiontype`: stateless for the reads, the create
  and the activation, stateful from the lock to the unlock.
- **Where the request shapes come from.** Metadata, source read, LOCK,
  test-include create, source PUT, UNLOCK, session drop and activation are
  the VS Code extension's Push and Activate (`src/adtwrite.ts`,
  `src/adtmessages.ts`), which checked each against the open-source client
  abap-adt-api - read, never run against a system there either. Class
  CREATION (`POST /sap/bc/adt/oo/classes`) and the ABAP Unit run
  (`POST /sap/bc/adt/abapunit/testruns`) are not in the extension; they are
  written from memory of the same library and are the first two things to
  verify on a system. The module header lists every endpoint.
- **The safety rules - do not weaken one.** (1) The opt-in. (2) The name
  gate `writableClassName`: a customer name only, `Z2UI5_*` and SAP names
  refused BEFORE the allow pattern is looked at, so
  `A2UI5_MCP_SYSTEM_WRITE_ALLOW` narrows and never widens; a pattern that
  is no regular expression is a problem every write tool answers with, never
  a fall back to the default. Every write tool passes the gate. (3) `package`
  is required, `transport` is required off `$TMP`, and neither is ever
  chosen: a class the lock reports in another request is refused naming it.
  (4) An existing class whose `adtcore:changedBy` is not the logged-on user
  - or is absent - is refused without `overwrite: true`; one in another
  package is refused always. (5) The unlock is in a `finally` and sent with
  a signal of its own (`cancellable: false`), so a client's cancel, a
  refused write or a thrown request still releases the lock; an unconfirmed
  unlock is said (`lockNotReleased`). The LOCK is not cancellable either:
  aborted while it was answering, the system kept a lock nobody had the
  handle of. (6) The answer states what was
  created, written and left unchanged, also on a refusal or a failure after
  a part was written - and a request whose answer was lost MAY have run
  (`maybeWritten`), it is never reported as "nothing was written". A refusal or a failed step is an `isError` result
  that still carries that JSON.
- **Not built, on purpose:** the local includes (`locals_def`,
  `locals_imp`), objects other than classes, changing an existing class's
  description or package, deleting, and anything that picks or creates a
  transport request. abapGit stays the way to bring a repository onto a
  system.
- `test/system-write.test.mjs` runs the pure halves on literals, the
  sequence against injected requests (a write that throws, a cancel
  mid-write, an unconfirmed unlock) and the real server over stdio against
  the fake's ADT endpoints: the happy path, a syntax error on activation, a
  refused name, the missing opt-in, a lock held by someone else, the unlock
  after a failed write, the overwrite and transport rules, and the breaker.
