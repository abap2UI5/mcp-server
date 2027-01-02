#!/usr/bin/env node
/*
 * npm-host — the backend child of the npm backend (lib/npm-backend.mjs):
 * what node/srv/express.mjs is for a framework checkout, for a machine that
 * has none.
 *
 *   node lib/npm-host.mjs <runtime dir>        PORT from the environment
 *
 * It resolves @abap2ui5/node-runtime from the RUNTIME DIRECTORY, not from
 * this server's own node_modules (the package is installed per release in the
 * workspace), boots it, registers the transpiled dev apps and serves on
 * loopback. The boot is apps/init.mjs, which the build generates and the
 * unit-test runner imports too - initialize(), accelerate() when the release
 * exports it, then the dev modules in the transpiler's order - so the app a
 * test ran against and the app run_app looks at booted the same way. Before
 * a first build there is no apps/, and the host boots the framework alone.
 * A FULL build (a release that transpiles the dev apps WITH the framework,
 * lib/npm-backend.mjs) makes apps/ a runtime of its own: then the host
 * imports apps/boot.mjs and takes the package's exports from apps/host.mjs,
 * the entry point the package wrote into it, and never the package's own -
 * one runtime per process.
 *
 * `compress`: a release that exports one gets it in front of the handler -
 * as an express middleware (three parameters) or a factory returning one;
 * anything else is reported and the plain serve() is used. A release without
 * it serves uncompressed, exactly as before.
 *
 * `createHandler`: a release that exports it (with createApp) also serves
 * every deployed if_http_extension class at /__a2ui5/icf/<CLASS> -
 * lib/icf.mjs; the route goes in front of the framework's, on an app of
 * the host's own. A release without it serves as before.
 *
 * It prints one banner line naming the release and what it found, then the
 * "Listening on <port>" the server's startBackend waits for; anything that
 * fails before that goes to stderr with exit code 1, which startBackend
 * reports as the reason the backend did not start.
 */
import fs from 'fs';
import http from 'http';
import path from 'path';
import { createRequire } from 'module';
import { pathToFileURL, fileURLToPath } from 'url';
import { ICF_MOUNT, icfRoute } from './icf.mjs';
import { bspIndex, bspAnswer } from './bsp.mjs';

const PKG = '@abap2ui5/node-runtime';

/*
 * Loopback is not enough on its own: a web page the user opens in any
 * browser on this machine reaches 127.0.0.1 too. Through DNS rebinding (a
 * name of the page's own that resolves to 127.0.0.1 a moment later) it
 * reads the answers as well - a same-origin page then, with the dev apps,
 * their events and their data at its disposal; and any page can post to
 * the port blind. The framework's host checks neither header, so this host
 * answers only a request addressed to loopback by name (Host 127.0.0.1,
 * localhost or [::1], any port) and, when it carries an Origin, coming from
 * such a page: run_app's Chromium (http://127.0.0.1:<port>, BACKEND_HOST in
 * lib/runtime.mjs) and the app tools (no Origin, Host 127.0.0.1) are both.
 * Anything else gets a 403.
 */
const LOOPBACK_NAMES = new Set(['127.0.0.1', 'localhost', '[::1]']);

/** Whether a request's headers address this host by a loopback name. */
export function loopbackRequest(headers) {
  const host = String((headers && headers.host) || '').trim().toLowerCase();
  if (!LOOPBACK_NAMES.has(host.replace(/:\d+$/, ''))) return false;
  const origin = headers.origin;
  if (origin === undefined) return true;
  try {
    const u = new URL(String(origin));
    return (u.protocol === 'http:' || u.protocol === 'https:') && LOOPBACK_NAMES.has(u.hostname.toLowerCase());
  } catch {
    return false; // "null" (a sandboxed frame, a file: page) or no URL at all
  }
}

/*
 * The frontend files of addon BSPs (lib/bsp.mjs) at /sap/bc/ui5_ui5/sap/<bsp>/,
 * from the roots the server hands over in A2UI5_HOST_BSP_DIRS (its
 * bspRoots(): A2UI5_MCP_BSP_DIRS or the working directory and the addon
 * siblings, plus the folders deploy_folder deployed). run_app's Chromium had
 * them through a route of its own; a browser of anybody else's - an agent's
 * Playwright script against `backend start` - asked the framework's handler,
 * which knows no BSP. The index is walked again at most every two seconds,
 * so a page edited on disk is served as edited.
 */
export function hostBspServer(roots) {
  let index = null;
  let at = 0;
  return (url) => {
    if (!roots.length || !/^\/sap\/bc\/ui5_ui5\/sap\//i.test(String(url))) return null;
    if (!index || Date.now() - at > 2000) {
      index = bspIndex(roots);
      at = Date.now();
    }
    return bspAnswer(index, `http://127.0.0.1${url}`);
  };
}

const hostBsp = hostBspServer(String(process.env.A2UI5_HOST_BSP_DIRS || '').split(path.delimiter).filter(Boolean));

/* In front of whatever the release's server does with a request - its
 * serve() owns the http.Server and the handler, so the check goes in as the
 * one 'request' listener and hands on to the ones it found. A BSP file
 * (hostBsp above) is answered here, before the framework's handler. */
function loopbackOnly(server) {
  if (!server || typeof server.listeners !== 'function') return;
  const handlers = server.listeners('request');
  server.removeAllListeners('request');
  server.on('request', (req, res) => {
    if (!loopbackRequest(req.headers)) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('abap2ui5 npm host: only requests addressed to 127.0.0.1 or localhost, from a page there, are served\n');
      return;
    }
    const bsp = req.method === 'GET' || req.method === 'HEAD' ? hostBsp(req.url) : null;
    if (bsp) {
      res.writeHead(bsp.status, { 'content-type': bsp.type, 'cache-control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : bsp.body);
      return;
    }
    for (const h of handlers) h.call(server, req, res);
  });
}

/* The error a port somebody else holds is reported with - in the words
 * startBackend shows, rather than as a stack trace. */
function portInUse(port, host, cause) {
  const e = new Error(`port ${port} on ${host} is in use by another process - stop it, or start the server with another A2UI5_MCP_PORT`);
  e.code = 'EADDRINUSE';
  if (cause) e.cause = cause;
  return e;
}

/* Listen on a plain http.Server and settle on the outcome: NOT express'
 * app.listen(), whose callback express 5 also calls with the bind error - a
 * port in use read as "listening", the host printed "Listening on" and
 * exited a moment later, and startBackend's port wait was answered by the
 * process that held the port. */
function listen(server, port, host) {
  return new Promise((resolve, reject) => {
    const onError = (e) => reject(e && e.code === 'EADDRINUSE' ? portInUse(port, host, e) : e);
    server.once('error', onError);
    server.listen(port, host, () => {
      server.off('error', onError);
      resolve(server);
    });
  });
}

/** Boot the release in `dir`, register its dev apps, listen. Resolves with
 *  `{ server, banner }`. */
export async function startHost({ dir, port, host = '127.0.0.1' }) {
  const req = createRequire(path.join(dir, 'package.json'));
  const meta = JSON.parse(fs.readFileSync(req.resolve(`${PKG}/package.json`), 'utf8'));
  /* A full build (lib/npm-backend.mjs, THE FULL TRANSPILE): apps/ is a
   * runtime of its own, and its host.mjs - the package's exports bound to it
   * - is what runs. The package's entry point is NOT imported then: it would
   * boot the package's output/ as a second runtime (the package refuses
   * that before it happens). */
  const fullBoot = path.join(dir, 'apps', 'boot.mjs');
  const fullEntry = path.join(dir, 'apps', 'host.mjs');
  const full = fs.existsSync(fullBoot) && fs.existsSync(fullEntry);
  let boot;
  if (full) boot = await import(pathToFileURL(fullBoot).href);
  const runtime = await import(pathToFileURL(full ? fullEntry : req.resolve(PKG)).href);

  const init = path.join(dir, 'apps', 'init.mjs');
  if (full) {
    /* booted above */
  } else if (fs.existsSync(init)) {
    boot = await import(pathToFileURL(init).href);
  } else {
    await runtime.initialize();
    const accelerated = typeof runtime.accelerate === 'function';
    if (accelerated) await runtime.accelerate();
    boot = { accelerated, devModules: [] };
  }

  let app = null;
  let compression = 'not offered by this release';
  let middleware = null;
  if (typeof runtime.compress === 'function') {
    try {
      const mw = runtime.compress.length >= 3 ? runtime.compress : await runtime.compress();
      if (typeof mw === 'function' && typeof runtime.createApp === 'function') {
        middleware = mw;
        compression = 'on (the release\'s compress export)';
      } else {
        compression = 'the release exports compress, but it gave no middleware - serving uncompressed';
      }
    } catch (e) {
      compression = `the release's compress failed (${String((e && e.message) || e).split('\n')[0]}) - serving uncompressed`;
    }
  }
  const handlers = typeof runtime.createHandler === 'function' && typeof runtime.createApp === 'function';
  if (middleware || handlers) {
    try {
      const { default: express } = await import(pathToFileURL(req.resolve('express')).href);
      app = express();
      app.disable('x-powered-by');
      if (middleware) app.use(middleware);
      /* the deployed handlers first - the framework's app answers every path */
      if (handlers) app.use(ICF_MOUNT, express.raw({ type: () => true, limit: '10mb' }), icfRoute(runtime.createHandler));
      /* compression: false - the middleware above is the release's own
       * compress(), and createApp() would mount a second instance behind
       * it (which passes a response the first one took through untouched,
       * so the bytes are the same - one instance is what was meant). A
       * release whose createApp() has no such option ignores it. */
      app.use(await runtime.createApp(middleware ? { compression: false } : {}));
    } catch (e) {
      if (!middleware) throw e;
      app = null;
      compression = `the release's compress failed (${String((e && e.message) || e).split('\n')[0]}) - serving uncompressed`;
    }
  }
  /* Outside the try above: a port in use is no compress failure to serve
   * around, it is the start failing. */
  const server = app ? await listen(http.createServer(app), port, host)
    : await runtime.serve({ port, host }).catch((e) => {
      throw e && e.code === 'EADDRINUSE' ? portInUse(port, host, e) : e;
    });
  /* A release whose serve() listens through express' app.listen() resolves
   * under express 5 with a server that never bound when the port is taken:
   * express 5 calls the listen callback with the error too. */
  if (server && server.listening === false) throw portInUse(port, host);
  loopbackOnly(server);
  const modules = Array.isArray(boot.devModules) ? boot.devModules : [];
  const banner = `abap2ui5 npm host: ${PKG} ${meta.version} from ${dir}${full ? ', transpiled with the dev apps into apps/' : ''}; `
    + `${modules.length} dev module(s)${modules.length ? ` (${modules.join(', ')})` : ''}; `
    + `accelerate: ${boot.accelerated ? 'on' : 'not exported by this release'}; compression: ${compression}; `
    + `handlers: ${handlers ? `${ICF_MOUNT}/<CLASS>` : 'not offered by this release'}`;
  return { server, banner };
}

/** Why a boot failed, as the host prints it. An ABAP exception is an Error
 *  without a message whose stack begins with the bare word `Error`, so an app
 *  whose class constructor raised failed every start - its own and every other
 *  app's, they boot together - with a stack trace naming no exception. The
 *  class, its text where it has one and the dev class it came from go in
 *  front of the stack. Exported for the test. */
export async function bootError(e) {
  const stack = String((e && e.stack) || e);
  const name = e && e.constructor && e.constructor.name;
  if (!e || typeof e.get_text !== 'function' || !name) return stack;
  let text = '';
  try {
    text = String((await e.get_text()).get()).trim();
  } catch {
    /* an exception without a text */
  }
  const at = /at (?:async )?(?:Function\.|new )?([\w$]+)(?:\.([\w$]+))? \(.*[\\/]apps[\\/](?:project[\\/])?[^\\/]+\.(?:clas|intf)\.[^\\/]*mjs/.exec(stack);
  const where = at ? ` in ${at[1]}${at[2] ? `=>${at[2]}` : ''}` : '';
  return `${name.toUpperCase()}${text ? ` (${text})` : ''} was raised${where} while the apps were loaded`
    + `${at && at[2] === 'class_constructor' ? ' - a class constructor runs at every start, for all deployed apps: fix it, deploy and build again, or take the class out (remove_app)' : ''}\n${stack}`;
}

/* Run as a program - the way startBackend spawns it - and not when a test
 * imports startHost. Compared by real path, like scripts/ci-unit.mjs. */
function isMain() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) {
  const dir = process.argv[2];
  const port = Number(process.env.PORT || 3000);
  if (!dir) {
    console.error('usage: node lib/npm-host.mjs <runtime dir>   (PORT from the environment)');
    process.exit(2);
  }
  startHost({ dir: path.resolve(dir), port }).then(({ banner }) => {
    console.log(banner);
    console.log(`Listening on ${port}`);
  }, async (e) => {
    // a port in use is a sentence, anything else the whole stack
    console.error(`abap2ui5 npm host: ${e && e.code === 'EADDRINUSE' ? e.message : await bootError(e)}`);
    process.exit(1);
  });
}
