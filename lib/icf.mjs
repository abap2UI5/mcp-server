/*
 * The deployed HTTP handlers - classes implementing if_http_extension, the
 * way a system serves a service node in SICF - on the npm backend.
 *
 * An app is not only screens: a REST endpoint for a device, a webhook, the
 * door a middleware polls. On a system each gets a service node; on the npm
 * backend lib/npm-host.mjs runs any deployed handler class under
 *
 *   /__a2ui5/icf/<CLASS>[/rest of the path][?query]
 *
 * through the release's createHandler({ handlerClass }) - the same shim the
 * framework's own handler runs on, so get_form_field, the method, the body
 * and set_status behave as there. No configuration: a class that is not
 * deployed, or does not implement if_http_extension, answers 404 with the
 * reason. Loopback only, like every other request to the host.
 *
 * call_handler is the tool that sends such a request and returns the
 * answer - for an agent without a shell, and so a test of an endpoint needs
 * no script around the backend.
 */

import { exceptionReport } from './abap-error.mjs';

/** Where the host mounts the handlers. */
export const ICF_MOUNT = '/__a2ui5/icf';

/** The methods call_handler sends. */
export const ICF_METHODS = Object.freeze(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']);

/** Characters of a response body an answer carries before it is cut. */
export const ICF_BODY_LIMIT = 20000;

/** Characters of a BINARY body (base64) an answer carries: enough to see what
 *  it is, no more - nobody reads a PDF that way. */
export const ICF_BINARY_LIMIT = 4000;

/** How long call_handler waits for an answer. */
export const ICF_TIMEOUT_MS = 120_000;

/** The class name of a handler, upper case, or null when it is none: a
 *  plain ABAP class name (letters, digits, underscore, 30 at most) - no
 *  namespace with slashes, which a URL segment would have to escape. */
export function icfClassName(name) {
  const up = String(name ?? '').trim().toUpperCase();
  return /^[A-Z][A-Z0-9_]{0,29}$/.test(up) ? up : null;
}

/** The class and the rest of a path below ICF_MOUNT ("/ZCL_X/a/b" ->
 *  { className: "ZCL_X", rest: "/a/b" }), or null. */
export function icfTarget(url) {
  const [pathname, query = ''] = String(url || '').split(/\?(.*)/s);
  const m = /^\/([^/]+)(\/.*)?$/.exec(pathname);
  if (!m) return null;
  const className = icfClassName(decodeURIComponent(m[1]));
  if (!className) return null;
  return { className, rest: (m[2] || '/') + (query ? `?${query}` : '') };
}

/* The methods of deployed classes on an error's stack, topmost first. */
const throughClasses = (e) => String((e && e.stack) || '').split('\n')
  .map((l) => /^\s*at (?:async )?(\S+) \((?:.*[\\/])?(?:project|apps)[\\/]([^\\/()]+\.clas(?:\.\w+)?\.mjs):\d+:\d+\)/.exec(l))
  .filter(Boolean)
  .map((m) => `${m[1].replace(/\$/g, '~')} (${m[2].replace(/\.mjs$/, '')})`);

/** Whether an error thrown by the shim means "no such handler class": the
 *  shim raises CX_SY_CREATE_OBJECT_ERROR for an unknown class, and the
 *  create-object check refuses one that does not implement the interface.
 *  The same exceptions out of the handler's own code - its CREATE OBJECT of
 *  a class that is not there, its wrong cast - have that class on the stack:
 *  the handler ran. */
export function isMissingHandler(e) {
  if (throughClasses(e).length) return false;
  const names = [e && e.constructor && e.constructor.name, e && e.name, e && e.message, e && e.classname]
    .map((v) => String(v ?? '')).join(' ');
  return /CX_SY_CREATE_OBJECT_ERROR|CX_SY_MOVE_CAST_ERROR|IF_HTTP_EXTENSION/i.test(names);
}

/* A handler's exception for the 500 it is answered with: its class and text
 * (an ABAP exception has no `message`, so the body said "failed: Error"), and
 * the methods of the deployed classes it came through. */
async function handlerFailure(e) {
  const report = await exceptionReport(e);
  const lines = typeof report === 'string' ? report.split('\n') : [String((e && e.message) || e).split('\n')[0]];
  const said = lines.filter((l) => !/^\s+at /.test(l));
  return [...said, ...throughClasses(e).slice(0, 8).map((m) => `  at ${m}`)].join('\n');
}

/**
 * The route the host mounts at ICF_MOUNT: one createHandler per class, made
 * on the first request to it. `createHandler` is the release's.
 * @returns {(req: object, res: object, next: Function) => void}
 */
export function icfRoute(createHandler) {
  const handlers = new Map();
  return (req, res, next) => {
    const target = icfTarget(req.url);
    if (!target) {
      res.statusCode = 404;
      res.setHeader('content-type', 'text/plain; charset=utf-8');
      res.end(`abap2ui5 npm host: ${ICF_MOUNT}/<CLASS> - the class of an if_http_extension handler, e.g. ${ICF_MOUNT}/ZCL_MY_HANDLER?x=1\n`);
      return;
    }
    let handle = handlers.get(target.className);
    if (!handle) {
      handle = createHandler({ handlerClass: target.className });
      handlers.set(target.className, handle);
    }
    req.url = target.rest;
    Promise.resolve(handle(req, res)).catch(async (e) => {
      if (res.headersSent) return next(e);
      const missing = isMissingHandler(e);
      const why = missing ? '' : await handlerFailure(e);
      res.statusCode = missing ? 404 : 500;
      res.setHeader('content-type', 'text/plain; charset=utf-8');
      res.end(missing
        ? `abap2ui5 npm host: no deployed class ${target.className} implementing if_http_extension - deploy it, then build_backend\n`
        : `abap2ui5 npm host: ${target.className} failed: ${why}\n`);
    });
  };
}

/* The response headers every answer of the host carries: not the handler's. */
const HOST_HEADERS = new Set(['connection', 'content-encoding', 'content-length', 'content-type', 'date', 'etag', 'keep-alive', 'transfer-encoding', 'vary', 'x-powered-by']);

/* The bytes of a body as { body, encoding? }: text, or base64 for what is none
 * - a PDF, a picture. Read as text those came back with every byte above 7F
 * replaced, and a length that was the replaced text's. */
function readBody(bytes, type) {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (!text.includes('\0')) return { body: text };
  } catch {
    /* not UTF-8 */
  }
  return /^(?:text\/|application\/(?:[\w.+-]*(?:json|xml)|javascript))/i.test(type)
    ? { body: new TextDecoder().decode(bytes) }
    : { body: Buffer.from(bytes).toString('base64'), encoding: 'base64' };
}

/**
 * Send one request to a handler on the backend at `baseUrl` and return
 * { status, content_type, headers?, body, encoding?, bytes, truncated }.
 * `query`: an object (values stringified) or a query string; `body`: a string
 * sent as is, anything else as JSON. A redirect is the handler's answer, and
 * returned as one (`headers.location`) - not followed.
 */
export async function callHandler({ baseUrl, className, method, path = '', query, body, contentType, signal, limit = ICF_BODY_LIMIT, timeoutMs = ICF_TIMEOUT_MS }) {
  const cls = icfClassName(className);
  if (!cls) throw new Error(`class must be an ABAP class name (letters, digits, _; at most 30), not ${JSON.stringify(className)}`);
  const verb = String(method || 'GET').toUpperCase();
  if (!ICF_METHODS.includes(verb)) throw new Error(`method must be one of ${ICF_METHODS.join(', ')}`);
  const rest = String(path || '').replace(/^\/+/, '');
  if (/[?#]/.test(rest) || rest.split('/').includes('..')) throw new Error('path is the part after the class, without ? or # or ..; put parameters into `query`');
  let qs = '';
  if (typeof query === 'string') qs = query.replace(/^\?/, '');
  else if (query && typeof query === 'object') qs = new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)])).toString();
  /* backendBaseUrl() ends in a slash: "//__a2ui5" would be no path the route matches */
  const url = `${String(baseUrl).replace(/\/+$/, '')}${ICF_MOUNT}/${cls}${rest ? `/${rest.split('/').map(encodeURIComponent).join('/')}` : ''}${qs ? `?${qs}` : ''}`;
  const headers = {};
  let payload;
  if (body !== undefined && body !== null) {
    if (verb === 'GET' || verb === 'HEAD') throw new Error(`a ${verb} request carries no body${method ? '' : ' (GET is the default)'} - pass method POST, PUT or PATCH with it, or put the parameters into \`query\``);
    payload = typeof body === 'string' ? body : JSON.stringify(body);
    headers['content-type'] = contentType || (typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json');
  }
  const waited = AbortSignal.timeout(timeoutMs);
  let res;
  let bytes;
  try {
    res = await fetch(url, { method: verb, headers, body: payload, redirect: 'manual', signal: signal ? AbortSignal.any([signal, waited]) : waited });
    bytes = new Uint8Array(await res.arrayBuffer());
  } catch (e) {
    if (signal && signal.aborted) throw e;
    if (waited.aborted) {
      /* one process, one thread: while this handler loops, no app and no other handler answers */
      throw new Error(`${cls} did not answer within ${Math.round(timeoutMs / 1000)} s - an endless loop in it? It blocks the whole backend: backend { action: "restart" } frees it, then fix the class and build_backend`, { cause: e });
    }
    const cause = e && e.cause;
    throw new Error(`the request to ${cls} failed: ${(cause && (cause.message || cause.code)) || e.message} - did the backend stop? backend { action: "status" } says so`, { cause: e });
  }
  const type = res.headers.get('content-type') || '';
  const read = readBody(bytes, type);
  const most = read.encoding ? Math.min(limit, ICF_BINARY_LIMIT) : limit;
  const own = Object.fromEntries([...res.headers].filter(([k]) => !HOST_HEADERS.has(k)));
  return {
    status: res.status,
    content_type: type,
    ...(Object.keys(own).length ? { headers: own } : {}),
    body: read.body.length > most ? read.body.slice(0, most) : read.body,
    ...(read.encoding ? { encoding: read.encoding } : {}),
    bytes: bytes.length,
    truncated: read.body.length > most,
  };
}
