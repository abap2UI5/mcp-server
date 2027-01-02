# The read-only GitHub mirror

> Part of the agent documentation of mcp-server. [AGENTS.md](../../AGENTS.md) is the
> entry and holds the rules that always apply; this page is read when the work
> touches its subject.

The cheap half without any checkout: lib/remote.mjs.

The knowledge tools read committed FILES and nothing else: the guide, the
interface, the two catalogues of pitfalls, the capability map, the porting
brief, three sample catalogues, the docs tree, the template, the addons
catalogue. None of that
needs an npm install or a build, and yet every one of those tools was dead
until three to six repositories had been cloned next to this one — in a fresh
project that is the whole first hour. So `lib/remote.mjs` gives the cheap half
a fallback: when NO local checkout resolves and NOTHING is configured, the
files a tool reads are fetched from `raw.githubusercontent.com` (the docs tree
listed through the repository tree API) into a per-user cache directory that
looks like a checkout — same relative paths, plus a marker file
`.abap2ui5-mirror.json` — and the resolvers hand that directory out as the
repo. Every reader keeps reading files from a root; nothing is bundled or
paraphrased; the copy is at most a day old (`A2UI5_MCP_REMOTE_TTL_MS`).
`lib/repo-dirs.json` names the GitHub repository per key (the `a2ui5` entry
exists for this — the framework's resolver used to carry its names as
literals), `REMOTE_FILES` in `lib/remote.mjs` says which files each mirror
carries, and `REMOTE_TOOLS` which tools trigger which mirror; `server.mjs`
hydrates before the tool runs and before a resource read.

Five rules, each pinned by `test/remote.test.mjs` and
`test/missing-siblings.test.mjs`:

- **A set env var stays authoritative.** `A2UI5_HOME=/nowhere` is a
  misconfiguration to report, never to download around — the mirror is only
  the answer to "nothing configured, nothing next to me", and the
  missing-checkout message says so when an env var is the reason.
- **The mirror is read-only, and the tools that write or build refuse it.**
  `deploy_app`, `deploy_folder`, `read_app`, `remove_app`, `scope_of`, `build_backend`,
  `run_app`, `interact_app`, `run_unit_tests` and `backend start` resolve
  with `{ local: true }` (`missingLocalSiblingMessage` in `lib/siblings.mjs`)
  and never write into or build out of a mirror. `corpus()` and `a2Local()`
  in `lib/sandbox.mjs` are the two doors to the sandbox and the backend, and
  both are local-only - a mirror of the framework is simply no checkout, so
  with nothing else there the npm backend runs the apps and the mirror goes
  on serving the guide. `add_agent_setup` is a writer that READS a mirror:
  the template it executes is only read (like `scaffold_app`'s), what it
  writes is the project the agent named - and the one piece of the template
  it would run as code, `scripts/check-pin.mjs` for the pin warning, it
  imports from a local checkout only and skips over a mirror.
- **A download is capped in size, not only in time.** `readCappedText`
  reads a mirror file, the docs tree listing and the release list up to
  `TEXT_MAX_BYTES` (8 MB; the largest, samples-controls' `catalogue.json`,
  is 0.34 MB), `downloadPrebuilt` the backend archive up to
  `PREBUILT_MAX_BYTES` (200 MB; 2.7 MB for 1.146.0) - refused unread when
  the answer declares more, cut at the cap when it streams more, said by
  URL (the archive's cap is pinned in `test/interact.test.mjs`). Raise a
  cap only with a measured size behind it.
- **An HTML page is never a file.** A sign-in or block page a network answers
  with (HTTP 200) is a failed download (`fetchText`), not the guide: mirrored,
  it was every tool's "nothing matches" for a day.
- **A failed download degrades to what was there before.** With a cached
  mirror the stale copy stands in (`stale: true`); without one the tool
  degrades with its usual message plus the reason (`remoteStatus`). A
  half-fetched mirror is never written: every file arrives first, then all of
  them are written - each beside its place and renamed over it, because the
  user's other servers read the same files meanwhile - then the marker. A failure is the answer for
  `FAILURE_BACKOFF_MS` (3 min) before the download is tried again - every
  tool call hydrates, and a network that swallows requests cost each call
  the 20 s fetch timeout once more - and the wait doubles with each
  failure in a row, per key (`failureBackoffMs`: 3, 6, 12 min ... capped
  at the mirror TTL, never under the first step), a success starting it
  over. The backoff used to be a fixed 3 min, deliberately: a user who
  fixes the network should see the mirror within minutes. That still holds
  for the first hour (3 + 6 + 12 + 24 min), but a machine that is simply
  offline without `A2UI5_MCP_OFFLINE` stalled the 20 s timeout every
  three minutes per mirror for a whole day of calls; now it stalls a
  handful of times and then once per TTL. `hydrate`'s answer carries
  `failures` and `backoffMs`, `remoteStatus` says when the next try is,
  and `test/remote.test.mjs` walks the doubling on a fake clock.

`read_example` is the tool that made the mirror worth having: an `examples`
hit is a class name and a path, and an agent without the checkout could not
read it. It fetches single files on demand (`fetchRemoteFile`, under the same
path whitelist `safeRelPath`), from the checkout when there is one.

## The pin - `A2UI5_MCP_REMOTE_REF`

The mirror reads the tip of `main`: what the agent sees is what the
repository says today. That is the contract, and it also means one release of
this server answers differently tomorrow - a renamed heading in the guide, a
reworded pitfall, a catalogue in a new shape. A setup that needs the same
answers next month names the ref per repository:

```
A2UI5_MCP_REMOTE_REF=abap2UI5=1.152.0,docs=4f2a9c1
```

- `<repository>=<ref>`, comma-separated: the repository by its name
  (`abap2UI5`, `docs`, `samples-controls`; case ignored, `owner/name` works
  too), the ref a tag, a branch or a commit (`remoteRefs`).
- Opt-in and per repository. Unset is `main`, and so is every repository the
  variable does not name. The default stays `main` on purpose: a pinned
  default would be a second release cadence nobody maintains.
- Only the mirror. A local checkout is whatever is checked out, and the
  backend's release has its own pin (`A2UI5_MCP_RUNTIME_VERSION`, the
  project's `abaplint.jsonc`).
- An entry that names no mirrored repository, or a ref that is no ref, is
  reported (`setup_status`: `settings.mirrorRefProblems`) and ignored - the
  rest of the variable still decides. A ref GitHub does not have fails that
  mirror's download like any other 404, with the reason in the tool's message.
- Every pinned ref has a mirror directory of its own
  (`<base>/abap2UI5@1.152.0`, `remoteRoot`; `main` keeps the plain name). The
  cache is per user and the pin per server: one shared directory had two
  projects with different pins refetch it at every call and now and then
  answer from each other's ref, and a pin to a ref that does not exist answered
  from the `main` cached there. A changed pin therefore fetches at the next
  call whatever the TTL says, and the way back finds the first copy. The marker
  still records the ref, and a mirror of another ref is neither fresh nor
  served stale (`mirrorUsable`) - for a cache an older version wrote a pin into.
  `test/remote.test.mjs` walks pin, move, unset and a ref that is not there.
