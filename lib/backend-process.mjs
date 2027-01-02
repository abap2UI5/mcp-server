/*
 * backend-process - the backend child (split out of lib/runtime.mjs, which
 * re-exports it): started once and shared (startBackend), on the framework
 * checkout's express shim or the npm host (lib/npm-host.mjs), with an
 * allowlisted environment, a liveness check and a generation that tells a
 * restarted backend apart; stopped with its tree; and the app classes the
 * built output serves.
 */
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';
import { fileKeyed } from './cache.mjs';
import { runtimeDir, appsDir, appsBuilt, currentRuntimeVersion, RUNTIME_PKG, buildRecord } from './npm-backend.mjs';
import { a2Local, backendKind, npmRuntimeDir, devDir, PORT, BACKEND_HOST } from './sandbox.mjs';
import { listDevApps, readAppSource, classNameOf } from './deploy.mjs';
import { building, backendBuilt, whileBuilding, changedSinceBuild } from './build.mjs';
import { prebuiltManifest } from './prebuilt.mjs';
import { closeAppContexts } from './browser.mjs';
import { killChildTree, outputTail } from './spawn.mjs';
import { bspRoots } from './bsp.mjs';
import { resolvedInside } from './contain.mjs';

// ----------------------------------------------------------------- serve ----

let server = null;
/* What the npm host said about itself when it started (release, dev
 * modules, accelerate, compression) - reported while it runs. */
let hostBanner = null;

/* How the backend that served last ended, when nobody stopped it: { exit, at,
 * stderr } - the app call it broke only saw a connection drop ("fetch
 * failed"), and the next start replaced it without a word. Kept over that
 * start; a stop (a build's included) clears it. */
let crash = null;
function crashNote() {
  if (!crash) return {};
  // node's native frames (an out-of-memory end prints a page) after the line that says why
  const said = crash.stderr.text().split('\n').filter((l) => !/^\s*\d+: 0x[0-9a-f]+ /i.test(l)).join('\n').trim();
  return { lastCrash: { exit: crash.exit, at: crash.at, stderr: said.slice(-2000) || '(nothing printed)' } };
}

/* The npm backend's host: shipped in this package, resolved beside this file
 * so an npx install finds it where the server itself is. */
const NPM_HOST = fileURLToPath(new URL('./npm-host.mjs', import.meta.url));

/* Preloaded into the backend child, the npm host and the checkout's express
 * shim alike: it ends with this server even when no shutdown ran (a SIGKILL). */
const WITH_PARENT = ['--import', new URL('./with-parent.mjs', import.meta.url).href];

export function backendStatus() {
  const kind = backendKind();
  const running = Boolean(server && server.exitCode === null);
  if (kind === 'npm') {
    const cur = currentRuntimeVersion();
    return {
      backend: 'npm',
      runtime: cur ? cur.version : null,
      runtimeDir: cur ? runtimeDir(cur.version) : null,
      built: backendBuilt(),
      running,
      port: PORT,
      ...(running && hostBanner ? { host: hostBanner } : {}),
      ...crashNote(),
    };
  }
  const manifest = prebuiltManifest();
  return {
    backend: kind,
    a2ui5: a2Local(),
    built: backendBuilt(),
    ...(manifest ? { prebuilt: { version: manifest.version, commit: manifest.commit, builtAt: manifest.builtAt } } : {}),
    running,
    port: PORT,
    ...crashNote(),
  };
}

/* Single-flight, the same pattern buildBackend and getBrowser use: the
 * running/not-running check below is synchronous, but what follows it is a
 * long await (spawn, wait for "Listening on", wait for the port) - so two
 * concurrent run_app calls both passed the check and spawned TWO express
 * servers onto one port, the second of which failed to bind or, worse, won
 * the race and leaked the first. A second caller now joins the in-flight
 * start and gets the same result. */
let startingBackend = null;
/* The child of the start in flight, until it listens (then it is `server`).
 * Every stop reaches it (stopBackend( )): a shutdown during a start used to
 * exit with this child untracked, and it went on to listen - an orphan
 * holding the port for the next session. */
let startingChild = null;
// the children of starts a stop ended: their exit is no failed start
const stoppedStarts = new WeakSet();

/* How long a backend child must stay up past its "Listening on" before the
 * start trusts it (startBackendOnce). */
export const LIVENESS_MS = 500;

/* How long a stop waits for the backend to end on SIGTERM before it kills
 * its tree with SIGKILL (`backendTiming.stopMs`): 3 s, so the shutdown -
 * which exits hard after 5 s (server.mjs) - still sees the SIGKILL land. */
export const STOP_MS = 3000;

/* How long a running backend may leave a plain GET unanswered before a start
 * says it is stuck (`backendTiming.answerMs`). It serves one thing at a time:
 * a long roundtrip of one app holds every other request back, which is
 * waited for - an endless loop never lets go. */
export const ANSWER_MS = 10_000;

/* The backend's clocks, as one mutable object so a test can turn them
 * down (test/backend.test.mjs spawns a dozen fake backends and paid the
 * liveness wait and the port poll at full size for each): `livenessMs` is
 * LIVENESS_MS, `portPollMs` the interval waitPort asks the port at,
 * `stopMs` STOP_MS, `answerMs` ANSWER_MS. Not an
 * environment variable on purpose - nothing but a test has a reason to
 * trust a backend sooner. */
export const backendTiming = { livenessMs: LIVENESS_MS, portPollMs: 300, stopMs: STOP_MS, answerMs: ANSWER_MS };

/* A stop in flight: a start waits for it - the old process may still hold
 * the port, and a new one beside it failed to bind or answered for the old. */
let stopping = null;

/* Ends `child` and waits until it has: SIGTERM, then after
 * backendTiming.stopMs SIGKILL to its tree and a last short wait. kill()
 * alone returned at once, and a restart spawned the next backend while the
 * old one still held the port (a backend busy in a long request, or one
 * that ignores SIGTERM, held it for good). */
async function stopChild(child) {
  const done = () => child.exitCode !== null || child.signalCode !== null;
  if (done()) return;
  const gone = new Promise((resolve) => child.once('exit', resolve));
  const within = (ms) => {
    let timer;
    return Promise.race([
      gone.then(() => true),
      new Promise((resolve) => { timer = setTimeout(() => resolve(false), ms); }),
    ]).finally(() => clearTimeout(timer));
  };
  try {
    child.kill();
  } catch {
    /* gone already */
  }
  if (await within(backendTiming.stopMs)) return;
  killChildTree(child);
  await within(1000);
}

export function startBackend() {
  /* A start during build_backend booted the output from BEFORE the build:
   * the build stops the backend once, when it begins, and reported built
   * while the process it never saw went on serving the old classes - under
   * the same pid, so the restart check kept its sessions current too. */
  if (building) return Promise.reject(new Error(whileBuilding('start the app', 'the backend would serve the output from before the build')));
  /* The start in flight first: `server` is set at "Listening on", before the
   * start knows the port is really this child's - a second caller was told
   * "running" in that window, and talked to whoever holds the port. */
  if (startingBackend) return startingBackend;
  if (server && server.exitCode === null) return reusedBackend(server);
  const run = startBackendOnce();
  startingBackend = run;
  const clear = () => {
    if (startingBackend === run) startingBackend = null;
  };
  run.then(clear, clear);
  return run;
}

/* What a failed start printed, as its error carries it: both ends. Node prints
 * the reason first and the stack after it, and the last 500 characters alone
 * were four frames of a stack - a module missing from the install was reported
 * without its name. Pure, exported for the test. */
export function startOutput(out, { head = 700, tail = 500 } = {}) {
  const s = String(out).trim();
  return s.length <= head + tail ? s : `${s.slice(0, head)}\n[...]\n${s.slice(-tail)}`;
}

/* Whether the backend answers a plain GET within `ms`. A refused connection
 * is no answer either. */
function answersWithin(ms) {
  return new Promise((resolve) => {
    const req = http.get({ host: BACKEND_HOST, port: PORT, path: '/' }, (r) => {
      r.destroy();
      done(true);
    });
    const timer = setTimeout(() => done(false), ms);
    function done(ok) {
      clearTimeout(timer);
      req.destroy();
      resolve(ok);
    }
    req.on('error', () => done(false));
  });
}

/** What a backend that does not answer is doing, and the way out. */
export const STUCK = 'an app is still in a roundtrip - a long one, or an endless loop, which never ends by itself (a cancelled or timed-out call does not end it either). '
  + 'backend { action: "restart" } frees it and ends every app session; fix the loop, deploy_app and build_backend, which restarts it too';

/* The backend that is up already, for a start - once it answers. One that an
 * app holds in an endless loop was handed out as running: app_start waited
 * out its 120 s, run_app never came back at all (its page stays in a
 * navigation, where no look at it returns), and so did every call after. */
async function reusedBackend(srv) {
  if (await answersWithin(backendTiming.answerMs)) return backendStatus();
  // ended or stopped meanwhile: an ordinary start
  if (server !== srv) return startBackend();
  throw new Error(`the backend is running but has not answered for ${backendTiming.answerMs / 1000} s: ${STUCK}`);
}

/** backendStatus with what only asking the port can tell (the `backend`
 *  tool): a stuck backend is a live process, and read as "running": true. */
export async function backendHealth() {
  if (!server || startingBackend || await answersWithin(Math.min(2000, backendTiming.answerMs))) return backendStatus();
  const status = backendStatus();
  return status.running ? { ...status, responding: false, hint: `it has not answered within 2 s: ${STUCK}` } : status;
}

async function startBackendOnce() {
  if (stopping) await stopping;
  let cmd;
  let args;
  if (backendKind() === 'npm') {
    // the npm release's host: the package booted, the dev apps registered
    const dir = npmRuntimeDir();
    if (!dir || !appsBuilt(dir)) throw new Error(`backend not built — call build_backend first (it installs ${RUNTIME_PKG} and transpiles the deployed apps)`);
    cmd = process.execPath;
    args = [NPM_HOST, dir];
  } else {
    const a2 = a2Local();
    if (!a2) throw new Error('abap2UI5 checkout not found — run `npm run node:setup` or set A2UI5_HOME');
    if (!backendBuilt()) throw new Error('backend not built — call the build tool (or `npm run node:build`) first');
    cmd = process.execPath;
    args = [path.join(a2, 'node/srv/express.mjs')];
  }
  hostBanner = null;
  let child = null;
  let listenedAt = 0;
  await new Promise((resolve, reject) => {
    /* HOST: the framework's node/srv/express.mjs binds EVERY interface when
     * it is unset ("what the e2e runner and a container need"), so the dev
     * backend - every deployed app, run by anyone who can reach the port -
     * listened on the LAN beside a checkout, while the npm host binds
     * 127.0.0.1. Loopback is all run_app and the app tools connect to; a
     * HOST the user's shell exports (a host name) is overridden for the
     * same reason. An express.mjs from before HOST ignores it. */
    const srv = spawn(cmd, [...WITH_PARENT, ...args], {
      env: backendEnv(process.env, { port: PORT, host: BACKEND_HOST, bspDirs: bspRoots() }),
      windowsHide: true, // no console window of its own on Windows (lib/spawn.mjs)
    });
    child = srv;
    startingChild = srv;
    let out = '';
    const onData = (d) => {
      out += d;
      if (/Listening on/.test(out)) {
        listenedAt = Date.now();
        srv.stdout.off('data', onData);
        const banner = /^abap2ui5 npm host: (.*)$/m.exec(out);
        hostBanner = banner ? banner[1] : null;
        server = srv;
        resolve();
      }
    };
    srv.stdout.on('data', onData);
    /* Kept only until the backend listens - the output is what a failed
     * start reports. It used to be appended for the backend's whole life,
     * so every stack trace a long session's backend printed stayed in this
     * process's memory. Still read after that, so the pipe never fills -
     * and its last characters kept, for the crash (crashNote). */
    const lastErr = outputTail(8000);
    srv.stderr.on('data', (d) => {
      lastErr.push(String(d));
      if (listenedAt === 0) out += d;
    });
    /* A child that cannot be spawned at all (no `node` on the PATH a desktop
     * client hands its servers) emits 'error' and neither 'exit' nor
     * 'close': without this listener that was an uncaught exception, and
     * the start then waited out its 30 s to report an empty output. */
    srv.on('error', (e) => {
      if (server !== srv) reject(new Error(`backend could not be started (${cmd}): ${(e && e.message) || e}`));
    });
    srv.on('exit', (c, sig) => {
      /* Clear the live slot only when THIS child owns it. A kill() is
       * asynchronous: a stopped child's exit event can arrive after a newer
       * backend is already live, and unconditionally nulling `server` here
       * cleared the NEW child's reference - backendStatus() said "not
       * running" and stopBackend() had nothing left to kill, so the live
       * express server survived as an orphan holding the port. */
      if (server === srv) {
        server = null; // a stop takes the slot itself, before the exit
        crash = { exit: sig || c, at: new Date().toISOString(), stderr: lastErr };
      } else if (stoppedStarts.has(srv)) reject(new Error('the backend start was stopped (backend stop, or a build) before it listened'));
      /* A port in use is the common case (3000 is every dev server's
       * default), and the raw EADDRINUSE line named the port but not the
       * way out - which the listening-then-exit path below already gives. */
      else {
        const inUse = /EADDRINUSE/.test(out)
          ? `\nport ${PORT} is taken by another process: stop it, or start the server with another A2UI5_MCP_PORT`
          : '';
        reject(new Error(`backend exited (${c}) before listening:\n${startOutput(out)}${inUse}`));
      }
    });
    setTimeout(() => {
      if (server !== srv) {
        srv.kill();
        reject(new Error(`backend did not start in 30s:\n${startOutput(out)}`));
      }
    }, 30000).unref();
  }).finally(() => {
    if (startingChild === child) startingChild = null;
  });
  await waitPort(PORT);
  /* The port answered - but maybe not this child: a backend that said
   * "Listening on" over a bind error (express 5's app.listen calls its
   * callback with the error too) exits a moment later, and the port wait
   * was answered by whoever holds the port. The app tools would then talk
   * to a stranger's server. (A child this server killed meanwhile - a stop
   * during the wait - is no such case: the status says it is not running.)
   * The port wait alone lost that race: another process answers its first
   * GET within milliseconds, before the child's exit is even seen - two
   * starts in three over a port in use reported "running". So the child
   * has to live LIVENESS_MS past its "Listening on" (the wait ends early
   * when it exits): a bind error or a crash in the first moments of the
   * boot fails the start, for half a second on a start that takes about
   * one. A backend that dies later is caught by the next call - its
   * sessions are refused (the generation) and the start runs again. */
  const exited = () => child.exitCode !== null || child.signalCode !== null;
  const left = backendTiming.livenessMs - (Date.now() - listenedAt);
  if (!child.killed && !exited() && left > 0) {
    await new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        child.off('exit', done);
        resolve();
      };
      const timer = setTimeout(done, left);
      child.on('exit', done);
    });
  }
  if (!child.killed && exited()) {
    throw new Error(`the backend exited (${child.exitCode ?? child.signalCode}) right after it said it was listening - port ${PORT} is answered by another process: `
      + 'stop it, or start the server with another A2UI5_MCP_PORT');
  }
  return backendStatus();
}

/* What a child that EXECUTES ABAP inherits: an ALLOWLIST, not this
 * server's whole environment. The backend and the unit-test runner boot the
 * transpiled app, and open-abap's `@KERNEL` escape (and `process.env` from
 * any JavaScript the app reaches) lets ABAP read the environment - so an app
 * (a migrated report, a sample an injected agent was steered into deploying)
 * could read every secret the user's shell exports: the GitHub token, the
 * system-mode SAP credentials, and whatever else is there (cloud keys, npm
 * tokens, a database URL). A denylist of the names this server knows missed
 * all of the third kind. Running the app is trusted code (SECURITY.md); this
 * is defence in depth, not a substitute for not deploying untrusted ABAP.
 *
 * What the two children read, enumerated (and measured: build_backend,
 * app_start and run_unit_tests ran end to end with nothing else, from a
 * parent environment full of decoys - CHANGELOG):
 *   - the npm host (lib/npm-host.mjs) and the framework's node/srv/express.mjs:
 *     PORT and HOST, set by backendEnv below (ALLOWED_HOSTS deliberately not);
 *   - the release's runtime, @abaplint/runtime and express: NODE_ENV, DEBUG
 *     (express' and the debug module's switches) - nothing else
 *     (`process.env` across the installed runtime's node_modules);
 *   - Node itself: PATH (a child it spawns), HOME / USERPROFILE (os.homedir),
 *     TMPDIR / TMP / TEMP (os.tmpdir - per user on macOS), TZ and the locale
 *     (LANG, LANGUAGE, LC_*: sy-datum, sy-uzeit and Intl follow them),
 *     NODE_OPTIONS (a heap size or --use-openssl-ca the user set for every
 *     node), NODE_EXTRA_CA_CERTS / SSL_CERT_FILE / SSL_CERT_DIR /
 *     OPENSSL_CONF (a corporate CA for an app's cl_http_client), NODE_ICU_DATA
 *     (a node built without full ICU), NODE_USE_ENV_PROXY and the proxy
 *     variables (an app's outbound HTTP behind a proxy), LD_LIBRARY_PATH (a
 *     node that needed it to start at all needs it in the child too);
 *   - Windows (from Node's and libuv's documentation, not measured here):
 *     SystemRoot and windir (crypto, DNS and os.tmpdir fall back to them),
 *     ComSpec and PATHEXT (a .cmd a child runs), SystemDrive, APPDATA and
 *     LOCALAPPDATA, USERNAME and USERDOMAIN (os.userInfo), PROCESSOR_ARCHITECTURE
 *     and NUMBER_OF_PROCESSORS. Names compared case-insensitively - Windows
 *     spells them SystemRoot and Path, and reads them in any case.
 * A proxy URL can carry credentials (http://user:pass@proxy); it is passed
 * because an app's outbound HTTP needs it exactly as the server's does, and
 * it is the one secret-shaped value on the list. Anything an app genuinely
 * needs beyond this belongs in the app, not in the server's environment. */
const CHILD_ENV_ALLOW = new Set([
  'PATH', 'HOME', 'USERPROFILE', 'TMPDIR', 'TMP', 'TEMP', 'TZ', 'LANG', 'LANGUAGE',
  'NODE_ENV', 'DEBUG', 'NODE_OPTIONS', 'NODE_EXTRA_CA_CERTS', 'NODE_ICU_DATA', 'NODE_USE_ENV_PROXY',
  'SSL_CERT_FILE', 'SSL_CERT_DIR', 'OPENSSL_CONF', 'LD_LIBRARY_PATH',
  'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'ALL_PROXY',
  'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATHEXT', 'SYSTEMDRIVE', 'APPDATA', 'LOCALAPPDATA',
  'USERNAME', 'USERDOMAIN', 'PROCESSOR_ARCHITECTURE', 'NUMBER_OF_PROCESSORS',
]);

/** The allowlist, for the check that SECURITY.md names every entry. */
export const CHILD_ENV_NAMES = Object.freeze([...CHILD_ENV_ALLOW]);

/** The part of `base` a child that boots or tests an app may see: the
 *  allowlist above, any spelling (and the LC_* locale family). */
export function appChildEnv(base = process.env) {
  const env = {};
  for (const [k, v] of Object.entries(base)) {
    const up = k.toUpperCase();
    if (CHILD_ENV_ALLOW.has(up) || /^LC_[A-Z]+$/.test(up)) env[k] = v;
  }
  return env;
}

/* The backend child's environment: the allowlist above, with the port and
 * the loopback bind - and WITHOUT ALLOWED_HOSTS (not on the list; removed
 * again here so a later widening of the list cannot let it through).
 * The framework's express.mjs reads that variable as more names to serve,
 * and `*` switches its DNS-rebinding guard off (any Host, any Origin): an
 * ALLOWED_HOSTS=* the user's shell exports for a container of their own would
 * open every dev app to any web page they open. Removed in any spelling -
 * environment names are case-insensitive on Windows. */
export function backendEnv(base, { port, host, bspDirs = [] }) {
  const env = appChildEnv(base);
  for (const key of Object.keys(env)) if (key.toUpperCase() === 'ALLOWED_HOSTS') delete env[key];
  /* the roots of the addon BSPs the npm host serves (lib/npm-host.mjs) -
   * computed here, so the host serves exactly what run_app's route does */
  return { ...env, PORT: String(port), HOST: host, ...(bspDirs.length ? { A2UI5_HOST_BSP_DIRS: bspDirs.join(path.delimiter) } : {}) };
}

/* `starting` (the server's shutdown): also kill the child of a start that
 * has not listened yet - `server` is only set once it does. */
export async function stopBackend() {
  /* The pages on the backend, not the browser: a page open on a backend
   * that is going away shows a dead app, so every context (a run_app or
   * interact_app in flight) is closed - the Chromium itself does not
   * depend on the backend, and every build and every stop used to close
   * it, so the next run_app paid its launch again. closeBrowser is the
   * shutdown's. */
  await closeAppContexts();
  crash = null;
  const ending = [];
  if (server && server.exitCode === null) {
    ending.push(stopChild(server));
    server = null;
    // a start still checking this child is over: the next one is its own
    if (!startingChild) startingBackend = null;
  }
  /* A start in flight is stopped too - every caller's, not the shutdown's
   * only: `backend stop` answered "not running" and the start went on to
   * listen, and a build_backend that stopped the backend while one started
   * reported built while the process from before it served the old code. */
  const start = startingChild && startingChild.exitCode === null ? startingBackend : null;
  if (start) {
    stoppedStarts.add(startingChild);
    ending.push(stopChild(startingChild));
  }
  if (ending.length) {
    const run = Promise.all(ending).then(() => {});
    stopping = run;
    try {
      await run;
    } finally {
      if (stopping === run) stopping = null;
    }
  }
  if (start) await start.catch(() => {});
  return backendStatus();
}

/* The app_* tools (lib/appclient.mjs) speak to the backend over HTTP, the
 * way the browser does - at the address it binds, never at localhost
 * (BACKEND_HOST). */
export const backendBaseUrl = () => `http://${BACKEND_HOST}:${PORT}/`;

/** Which backend PROCESS is serving (its pid), or null. A draft lives in the
 *  process that wrote it: a session started under another one is gone. */
export function backendGeneration() {
  return server && server.exitCode === null ? server.pid : null;
}

/* An app class in the transpiled output: a module that defines the
 * interface method itself (`async z2ui5_if_app$main(`) - a mention of the
 * interface (the handler calls it) is no app. */
const APP_MAIN = /async\s+z2ui5_if_app\$main\s*\(/;

/* The class modules of a transpiler output folder: its own, and those one
 * folder down - @abaplint/transpiler-cli 2.14 and later write a folder per
 * origin (project/ for the transpile's input, open-abap-core/, ...), earlier
 * ones everything into the folder itself. apps/ is flat either way. */
function classModulesIn(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out = [];
  for (const e of entries) {
    if (e.isDirectory()) {
      try {
        for (const f of fs.readdirSync(path.join(dir, e.name))) if (f.endsWith('.clas.mjs')) out.push(path.join(dir, e.name, f));
      } catch {
        /* unreadable: none */
      }
    } else if (e.name.endsWith('.clas.mjs')) {
      out.push(path.join(dir, e.name));
    }
  }
  return out;
}

function scanAppModules(dir) {
  const apps = classModulesIn(dir)
    .filter((file) => {
      try {
        return APP_MAIN.test(fs.readFileSync(file, 'utf8'));
      } catch {
        return false;
      }
    })
    .map((file) => path.basename(file).replace(/\.clas\.mjs$/, '').toUpperCase());
  return [...new Set(apps)];
}

/* Memoised per output folder on its `init.mjs` (lib/cache.mjs): every build
 * writes that file anew - apps/ is swapped in whole, the transpiler rewrites
 * node/output/init.mjs, a release install brings the package's - and it is
 * the marker readAppSource dates a build by (`builtMarkerFile`). app_list
 * used to read every class module of the dev apps AND the whole framework
 * on each call. A folder without an init.mjs is scanned uncached, as before. */
function appModulesIn(dir) {
  try {
    return fileKeyed(path.join(dir, 'init.mjs'), () => scanAppModules(dir), 'app-modules');
  } catch {
    return scanAppModules(dir);
  }
}

/*
 * The app classes the built backend can start (app_list): the deployed dev
 * apps and the framework's own (its popups, the startup app). Read from the
 * transpiled output, not from the sandbox - an app deployed after the last
 * build is not startable yet, and saying so is the point.
 *   npm:      apps/ (the dev apps) + the package's output/ (the framework)
 *   checkout: node/output/, the dev copies listed by the incremental build
 *             as dev, everything else framework
 */
export function builtAppClasses() {
  if (!backendBuilt()) return null;
  let devNames;
  try {
    devNames = new Set(listDevApps().map((c) => String(c).toUpperCase()));
  } catch {
    devNames = new Set(); // no sandbox resolves: nothing was deployed
  }
  if (backendKind() === 'npm') {
    const dir = npmRuntimeDir();
    /* a full build (lib/npm-backend.mjs, THE FULL TRANSPILE): apps/ holds
     * the framework as well, so the deployed names say which app is whose,
     * as on a checkout */
    if ((buildRecord(dir) || {}).layout === 'full') {
      return appModulesIn(appsDir(dir)).map((app) => ({ app, source: devNames.has(app) ? 'dev' : 'framework' }));
    }
    const dev = appModulesIn(appsDir(dir));
    const framework = appModulesIn(path.join(dir, 'node_modules', ...RUNTIME_PKG.split('/'), 'output'));
    return [
      ...dev.map((app) => ({ app, source: 'dev' })),
      ...framework.filter((a) => !dev.includes(a)).map((app) => ({ app, source: 'framework' })),
    ];
  }
  const a2 = a2Local();
  return appModulesIn(path.join(a2, 'node', 'output')).map((app) => ({ app, source: devNames.has(app) ? 'dev' : 'framework' }));
}

/* The sandbox objects `cls` uses, itself first: those whose name its files
 * mention, and theirs in turn. Names read off the text - a comment naming a
 * class counts too, which costs a sentence, where a missed one cost a look at
 * the wrong code. Test includes and a class's XML, which says whether there
 * are any, are left out: no started app runs them. */
function usedDevFiles(cls, changed) {
  const dir = devDir();
  const files = new Map();
  // and what the build read that is gone since: an include dropped, a helper removed
  for (const f of new Set([...fs.readdirSync(dir), ...changed])) {
    const m = /^([^.]+)\.(?:(?:clas|intf)\.(?!testclasses\.)(?:.+\.)?abap|(?:tabl|dtel|doma|ttyp)\..+)$/i.exec(f);
    if (!m) continue;
    const name = m[1].toLowerCase().replace(/#/g, '/');
    files.set(name, [...(files.get(name) || []), f]);
  }
  const used = new Map();
  const todo = [cls.toLowerCase()];
  while (todo.length) {
    const name = todo.shift();
    if (used.has(name) || !files.has(name)) continue;
    used.set(name, files.get(name));
    for (const f of files.get(name)) {
      let text = '';
      try {
        const at = path.join(dir, f);
        if (resolvedInside(dir, at)) text = fs.readFileSync(at, 'utf8').toLowerCase();
      } catch {
        /* unreadable: it names nothing */
      }
      for (const word of new Set(text.match(/[a-z0-9_/]+/g) || [])) if (files.has(word) && !used.has(word)) todo.push(word);
    }
  }
  return used;
}

/** The output folders the backend in use serves classes from. */
function builtOutputDirs() {
  if (backendKind() !== 'npm') return [path.join(a2Local(), 'node', 'output')];
  const dir = npmRuntimeDir();
  return [appsDir(dir), path.join(dir, 'node_modules', ...RUNTIME_PKG.split('/'), 'output')];
}

/**
 * Where a class stands between the sandbox and the built backend, for the
 * tools that start it: null when there is nothing to say (it is in the build,
 * as deployed - or there is no build, which those tools say themselves), else
 * `{ state, message }`.
 *
 *   'not-built'     deployed, and no build has seen it
 *   'not-deployed'  in neither: a typo, or a deploy that was forgotten
 *   'changed'       in the build, and deployed again since with other text -
 *                   the class, or an object of the sandbox it uses - it
 *                   STARTS, with the older code
 *
 * The first two were a raw HTTP 500 with the framework's exception chain from
 * app_start and a picture of the error dialog from run_app; the third was
 * nothing at all - the fix just made was not in what the agent looked at.
 * Decided by the class's module in the output, not by app_list's reading of
 * it: a class that inherits z2ui5_if_app defines no main of its own there.
 */
export function buildStanding(className) {
  if (!backendBuilt()) return null;
  const cls = classNameOf(className);
  const module = `${cls.toLowerCase().replace(/\//g, '#')}.clas.mjs`;
  const inBuild = builtOutputDirs().some((d) => classModulesIn(d).some((f) => path.basename(f).toLowerCase() === module));
  let source = null;
  try {
    source = readAppSource(cls);
  } catch {
    /* no sandbox, or a file this server refuses to read: nothing deployed to compare with */
  }
  const deployed = Boolean(source && source.found);
  if (!inBuild) {
    return deployed
      ? { state: 'not-built', message: `${cls} is deployed, but no build has seen it yet - run build_backend, then start it` }
      : { state: 'not-deployed', message: `${cls} is neither in the built backend nor deployed - deploy_app it and run build_backend (app_list names the apps the build can start, remove_app without a class_name what is deployed)` };
  }
  if (!deployed) return null;
  const changed = new Set(changedSinceBuild() || []);
  const older = [...usedDevFiles(cls, changed)].filter(([, files]) => files.some((f) => changed.has(f))).map(([name]) => name);
  if (!older.length) return null;
  if (older[0] === cls.toLowerCase()) {
    return { state: 'changed', message: `${cls} was deployed again after the last build - this ran the OLDER code; run build_backend to see the change` };
  }
  return { state: 'changed', message: `${older.join(', ')}, which ${cls} uses, changed after the last build - this ran the OLDER code; run build_backend to see the change` };
}

/* Asked at BACKEND_HOST: http.get's default host is the name localhost,
 * which can be ::1 - another process's port, or no answer at all. `get` is
 * http.get, injectable for the test. */
export function waitPort(port, ms = 30000, { get = http.get, pollMs = backendTiming.portPollMs } = {}) {
  const deadline = Date.now() + ms;
  return new Promise((resolve, reject) => {
    const tick = () => {
      const req = get({ host: BACKEND_HOST, port, path: '/', timeout: 1000 }, (r) => {
        r.destroy();
        resolve();
      });
      // a socket timeout does NOT abort the request on its own — without this
      // destroy a stuck connection emits neither 'response' nor 'error', and
      // the deadline below (checked only on error) would never be reached
      req.on('timeout', () => req.destroy());
      req.on('error', () => (Date.now() > deadline ? reject(new Error('port timeout')) : setTimeout(tick, pollMs)));
    };
    tick();
  });
}
