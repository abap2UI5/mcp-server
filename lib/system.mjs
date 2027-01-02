/*
 * system - the app tools against a REAL SAP system, for MCP clients that are
 * not the VS Code extension (Claude Desktop, Claude Code, Cursor, ...).
 *
 * The server's app tools operate apps on the LOCAL backend. The VS Code
 * extension runs the same protocol client (vendored from lib/appclient.mjs)
 * against a real system, through its auth proxy - but that server lives in
 * the extension and is offered to the MCP clients of that window only. This
 * module is the same half for every other client: when A2UI5_MCP_SYSTEM_URL
 * is set, server.mjs serves the system tools (lib/system-tools.mjs) instead
 * of the sandbox loop, and every request goes straight to the system with
 * the configured user:
 *
 *   A2UI5_MCP_SYSTEM_URL           the launch URL, as F9 knows it:
 *                                  https://host:44300/sap/bc/z2ui5?app_start={class}&sap-client=100
 *                                  (or the endpoint without the class)
 *   A2UI5_MCP_SYSTEM_USER          the SAP user
 *   A2UI5_MCP_SYSTEM_PASSWORD      its password - or, to keep it out of the
 *   A2UI5_MCP_SYSTEM_PASSWORD_CMD  client's config file, a command that
 *                                  prints it (a keychain lookup)
 *   A2UI5_MCP_SYSTEM_CERT_SHA256   the SHA-256 fingerprint of the system's
 *                                  certificate: accepted WITHOUT a CA, but
 *                                  only that one - compared before the first
 *                                  byte (the logon) is written
 *   A2UI5_MCP_SYSTEM_INSECURE_TLS  1: accept ANY certificate - read-only:
 *                                  the write half refuses it (NODE_EXTRA_CA_CERTS
 *                                  is the better answer for a private CA,
 *                                  the pin for one self-signed system)
 *
 * What this module adds to the protocol client is what the extension's
 * transport adds (vscode-extension src/agentapps.ts), minus the proxy:
 *
 *   - the ENDPOINT: the launch URL without the class - the frontend POSTs to
 *     its own page and names the class in the start request;
 *   - the LOCATION: the start request's ORIGIN/PATHNAME/SEARCH are the
 *     system's launch URL (the backend keeps them with the app's session);
 *   - the LOGON: Basic authentication on every request, and the system's
 *     cookies kept and sent back as a browser would (a CSRF token layer
 *     binds its token to the session cookie);
 *   - the BREAKER: a rejected logon is sent ONCE. SAP counts failed logons
 *     and locks the user after a few, and an agent retries - so after a 401
 *     nothing more is sent with that password, until the password command
 *     (if any) answers a different one or the server is restarted.
 *
 * The handshakes of the protocol - the CSRF token fetch and re-send, the
 * stateful session's sap-contextid - are the CLIENT's own (lib/appclient.mjs,
 * docs/agent-snapshot.md "Embedding the client"); the transport only carries
 * their headers. Pure where it can be: the request function, the password
 * command and the environment are parameters, so test/system.test.mjs runs
 * the whole decision tree without a system.
 */
import http from 'node:http';
import https from 'node:https';
import { spawn } from 'node:child_process';
import { AgentError, createAppClient } from './appclient.mjs';
import { adoptChild, killChildTree } from './spawn.mjs';

/** The environment variables of the system mode, by role. */
export const SYSTEM_ENV = {
  url: 'A2UI5_MCP_SYSTEM_URL',
  user: 'A2UI5_MCP_SYSTEM_USER',
  password: 'A2UI5_MCP_SYSTEM_PASSWORD',
  passwordCmd: 'A2UI5_MCP_SYSTEM_PASSWORD_CMD',
  insecureTls: 'A2UI5_MCP_SYSTEM_INSECURE_TLS',
  certSha256: 'A2UI5_MCP_SYSTEM_CERT_SHA256',
};

/** The class name the endpoint is derived with - any name works, it only has
 *  to be findable again in the expanded template (the extension's own). */
export const PROBE_CLASS = 'Z2UI5_AGENT_PROBE';

/** What follows "the backend did not answer (...)": this mode's own check. */
export const SYSTEM_HINT = 'is the system reachable? system_status checks the URL and the logon';

/** A roundtrip answer carries a whole view and its model, so the cap is
 *  generous - it only exists so that a runaway answer cannot fill memory. */
const RESPONSE_CAP = 32 * 1024 * 1024;

/** How long the password command may take (a keychain may ask the user). */
const PASSWORD_CMD_TIMEOUT_MS = 60 * 1000;

/** How long a search or a system check may wait for an answer before it
 *  reports the system as unreachable instead of hanging the tool call. */
const SYSTEM_CHECK_MS = 30 * 1000;

/** The class names app_start accepts on a system: the customer namespace
 *  (z/y, as the sandbox's classNameOf) and a namespaced class (/ns/cl_app),
 *  lower case as the client sends it - the extension's rule. */
const CLASS_RE = /^(?:[zy][a-z0-9_]*|\/[a-z0-9_]{1,10}\/[a-z0-9_]+)$/;
const CLASS_MAX = 30;

export function systemClassName(className) {
  const cls = String(className ?? '').trim().toLowerCase();
  if (!CLASS_RE.test(cls) || cls.length > CLASS_MAX) {
    throw new Error(
      `invalid class name '${String(className ?? '').slice(0, 80)}' — must be a plain ABAP class name in the customer namespace: `
      + '/^[zy][a-z0-9_]*$/ (letters, digits and underscores only, starting z or y) or a namespaced one (/ns/cl_app), '
      + `and <= ${CLASS_MAX} chars. e.g. zcl_my_app, z2ui5_cl_my_app`,
    );
  }
  return cls;
}

// ---------------------------------------------------------------------------
// Where the roundtrips go
// ---------------------------------------------------------------------------

/**
 * A launch URL as it may be SHOWN: everything between the scheme and the
 * LAST '@' replaced by ***. Textual, not parsed - the URLs this is for are
 * the ones that did not parse or were refused, and a password may carry an
 * '@', a '/' or a '?' of its own: `https://alice:pa@ss@host` masked up to
 * the first '@' still showed `ss`. A URL without an '@' is returned as it
 * is; one with an '@' in its query loses more than its credentials, which
 * is the side to err on.
 */
export function maskedUrl(raw) {
  const text = String(raw ?? '').trim();
  const at = text.lastIndexOf('@');
  if (at < 0) return text;
  const scheme = /^[a-z][a-z0-9+.-]*:\/*/i.exec(text);
  const start = scheme && scheme[0].length <= at ? scheme[0].length : 0;
  return `${text.slice(0, start)}***${text.slice(at)}`;
}

/**
 * The abap2UI5 endpoint behind a launch URL: the URL the frontend POSTs every
 * roundtrip to, without the class. `{class}` is the placeholder the VS Code
 * extension's launch URLs carry; a URL without it is taken as the endpoint
 * (an `app_start` parameter in it is dropped). A template that puts the class
 * into the PATH has no such endpoint, and credentials in the URL are refused:
 * they belong in the USER/PASSWORD variables, never in a URL that is shown.
 */
export function systemEndpoint(launchUrl) {
  const raw = String(launchUrl ?? '').trim();
  let url;
  try {
    url = new URL(raw.replace(/\{class\}/gi, PROBE_CLASS));
  } catch {
    // Shown in every tool's answer: a user and password typed into a URL
    // that does not parse (a typo in the port) were echoed as they were.
    const shown = maskedUrl(raw);
    return { problem: `${SYSTEM_ENV.url} '${shown}' is not a URL — e.g. https://host:44300/sap/bc/z2ui5?app_start={class}&sap-client=100` };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { problem: `${SYSTEM_ENV.url} must be an http(s) URL, not ${url.protocol}` };
  }
  /* An '@' before the query is a password nobody encoded: `https://alice:12/ss@host`
   * parses as host alice, port 12 and a path - an endpoint that is shown,
   * credentials and all. No ICF path carries an '@'. */
  if (url.username || url.password || /@/.test(raw.split(/[?#]/)[0])) {
    return { problem: `${SYSTEM_ENV.url} carries credentials — put the user into ${SYSTEM_ENV.user} and the password into ${SYSTEM_ENV.password} (or ${SYSTEM_ENV.passwordCmd}), never into the URL` };
  }
  for (const [key, value] of [...url.searchParams.entries()]) {
    if (value.toUpperCase() === PROBE_CLASS || key.toLowerCase() === 'app_start') url.searchParams.delete(key);
  }
  url.hash = '';
  // A malformed % sequence (%zz) passes new URL( ) and threw here - at the
  // top of server.mjs, so the server did not start at all.
  let path = url.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    // the path as it stands
  }
  if (path.toUpperCase().includes(PROBE_CLASS)) {
    return {
      problem: `${SYSTEM_ENV.url} puts {class} into the path — the app tools POST to the abap2UI5 endpoint and name the `
        + 'class in the request, so the class must be a query parameter: https://host:44300/sap/bc/z2ui5?app_start={class}&sap-client=100',
    };
  }
  return { endpoint: url.toString() };
}

/** The start request's location on the system: the endpoint's origin and
 *  path, its query (sap-client, theme, language) with the class added as
 *  `app_start` - what the browser sends from the launch URL. */
export function systemLocation(endpoint, app) {
  const url = new URL(endpoint);
  const query = new URLSearchParams(url.search);
  query.set('app_start', app);
  return { origin: url.origin, pathname: url.pathname, search: `?${query}` };
}

/** The sap-client of a URL, when it names one. */
export function sapClientOf(endpoint) {
  try {
    return new URL(endpoint).searchParams.get('sap-client') || undefined;
  } catch {
    return undefined;
  }
}

/** Whether a URL's host is the loopback BY ADDRESS - nothing is on the
 *  wire there. A name (`localhost`) is not resolved here, so it is not
 *  trusted: the same rule as prebuiltUrlProblem in lib/prebuilt.mjs. */
export function isLoopbackHost(hostname) {
  const host = String(hostname ?? '').replace(/^\[|\]$/g, '');
  return host === '::1' || /^127\.\d+\.\d+\.\d+$/.test(host);
}

/**
 * A certificate fingerprint in the one spelling it is compared in: upper
 * case hex pairs joined by colons, as node's `fingerprint256` prints it -
 * OpenSSL and browsers do not always, and a pin must not stop matching over
 * a colon or the case. Anything that is not 32 bytes of hex is no
 * fingerprint: ''. (The VS Code extension's normalizeFingerprint, src/certtrust.ts.)
 */
export function normalizeFingerprint(value) {
  const hex = String(value ?? '').replace(/^\s*sha-?256\s*(?:fingerprint)?\s*=?\s*/i, '').replace(/[^0-9a-f]/gi, '').toUpperCase();
  return hex.length === 64 ? hex.match(/../g).join(':') : '';
}

// ---------------------------------------------------------------------------
// The configuration
// ---------------------------------------------------------------------------

const truthy = (v) => /^(1|true|yes|on)$/i.test(String(v ?? '').trim());

/**
 * The system mode's configuration, or null when A2UI5_MCP_SYSTEM_URL is not
 * set (the server is the sandbox loop then). A configuration with a mistake
 * still switches the mode on - the server starts, and every tool answers
 * with `problems` instead of a stack trace: in a desktop client the tool
 * answer is the one place a user sees.
 */
export function systemConfig(env = process.env) {
  const url = env[SYSTEM_ENV.url];
  if (url === undefined || String(url).trim() === '') return null;
  const problems = [];
  const where = systemEndpoint(url);
  if (where.problem) problems.push(where.problem);
  const user = String(env[SYSTEM_ENV.user] ?? '').trim();
  if (!user) problems.push(`${SYSTEM_ENV.user} is not set — the SAP user the app tools log on with`);
  const password = env[SYSTEM_ENV.password];
  const passwordCmd = String(env[SYSTEM_ENV.passwordCmd] ?? '').trim();
  const hasPassword = password !== undefined && password !== '';
  if (hasPassword && passwordCmd) {
    problems.push(`set ${SYSTEM_ENV.password} or ${SYSTEM_ENV.passwordCmd}, not both`);
  } else if (!hasPassword && !passwordCmd) {
    problems.push(`neither ${SYSTEM_ENV.password} nor ${SYSTEM_ENV.passwordCmd} is set — the password of ${user || 'the user'}, `
      + 'or a command that prints it (a keychain lookup)');
  }
  const insecureTls = truthy(env[SYSTEM_ENV.insecureTls]);
  const pinRaw = String(env[SYSTEM_ENV.certSha256] ?? '').trim();
  const certSha256 = pinRaw ? normalizeFingerprint(pinRaw) : '';
  let target = null;
  try {
    target = where.endpoint ? new URL(where.endpoint) : null;
  } catch {
    target = null;
  }
  /* The pin: the one certificate that is accepted without a CA. A value that
   * is no fingerprint is a problem, never "no pin" - that would turn a
   * system the user meant to pin into a verified-or-refused one silently,
   * or, beside INSECURE_TLS, into one that accepts anything. */
  if (pinRaw && !certSha256) {
    problems.push(`${SYSTEM_ENV.certSha256} is not a SHA-256 fingerprint (32 bytes of hex, colons optional - what `
      + '`openssl x509 -noout -fingerprint -sha256 -in cert.pem` prints)');
  }
  if (pinRaw && insecureTls) {
    problems.push(`set ${SYSTEM_ENV.certSha256} or ${SYSTEM_ENV.insecureTls}, not both - the pin accepts the one certificate, `
      + 'the other flag accepts any');
  }
  if (pinRaw && target && target.protocol !== 'https:') {
    problems.push(`${SYSTEM_ENV.certSha256} pins a certificate, but ${SYSTEM_ENV.url} is ${target.protocol} - there is no certificate to pin`);
  }
  /* Plain http off the loopback: the Basic logon - user and password,
   * base64 is no encryption - is on the wire in clear text with every
   * request. Not refused for the app tools (an internal test system may
   * have nothing else), but said in every answer that shows the
   * configuration, and the write half refuses it (writeConfig). */
  const plainHttp = Boolean(target && target.protocol === 'http:' && !isLoopbackHost(target.hostname));
  const warnings = [];
  if (plainHttp) {
    warnings.push(`${SYSTEM_ENV.url} is plain http: to ${target.host} - the password of ${user || 'the user'} goes over the network `
      + 'in clear text with every request; use the https: port of the system (the write tools refuse plain http off the loopback)');
  }
  if (insecureTls && !pinRaw && target && target.protocol === 'https:') {
    warnings.push(`${SYSTEM_ENV.insecureTls} accepts ANY certificate, so the password is sent to whoever answers for ${target.host}; `
      + `pin the system's certificate with ${SYSTEM_ENV.certSha256}=<its SHA-256 fingerprint> instead `
      + '(the write tools refuse the blanket flag)');
  }
  return {
    url: String(url).trim(),
    endpoint: where.endpoint,
    user,
    passwordSource: hasPassword ? 'env' : (passwordCmd ? 'command' : null),
    password: hasPassword ? String(password) : undefined,
    passwordCmd: passwordCmd || undefined,
    insecureTls,
    certSha256: certSha256 || undefined,
    plainHttp,
    problems,
    warnings,
  };
}

/** How the configured system's certificate is treated, as a sentence. */
export function describeTls(config) {
  let protocol = '';
  let host = '';
  try {
    ({ protocol, hostname: host } = new URL(config.endpoint));
  } catch {
    return 'no endpoint';
  }
  if (protocol === 'http:') {
    return isLoopbackHost(host) ? 'plain http on the loopback (nothing on the wire)'
      : 'NONE - plain http: the logon travels in clear text';
  }
  if (config.certSha256) {
    return `certificate PINNED (${SYSTEM_ENV.certSha256} ${config.certSha256}): not CA-verified - exactly this certificate is `
      + 'accepted, any other is refused before the logon is sent';
  }
  if (config.insecureTls) {
    return `UNVERIFIED - any certificate accepted (${SYSTEM_ENV.insecureTls}): read-only, the write tools refuse it; `
      + `pin the certificate with ${SYSTEM_ENV.certSha256} instead`;
  }
  return 'certificates verified (the system trust store, plus NODE_EXTRA_CA_CERTS)';
}

/** The configuration as it may be SHOWN: never the password, never the command. */
export function describeConfig(config) {
  return {
    endpoint: config.endpoint || null,
    user: config.user || null,
    password: config.passwordSource === 'env' ? `set (${SYSTEM_ENV.password})`
      : config.passwordSource === 'command' ? `from a command (${SYSTEM_ENV.passwordCmd})` : 'not set',
    tls: describeTls(config),
    ...(config.warnings && config.warnings.length ? { warnings: config.warnings } : {}),
  };
}

/**
 * The password command, run once per call through the shell: its stdout,
 * without the trailing line break. What it printed is never part of an
 * error - a command that failed may have printed the secret anyway.
 *
 * Spawned as a process-group leader on POSIX (detached) and tracked for the
 * shutdown (adoptChild), so a timeout ends the whole tree (killChildTree,
 * lib/spawn.mjs): `child.kill( )` ended the shell alone, and the keychain
 * lookup it had started - or a `sleep` - kept running, holding the pipes.
 */
export function runPasswordCommand(command, { timeoutMs = PASSWORD_CMD_TIMEOUT_MS, spawnImpl = spawn } = {}) {
  return new Promise((resolve, reject) => {
    let out = '';
    let errText = '';
    let settled = false;
    const child = spawnImpl(command, {
      shell: true, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32',
    });
    adoptChild(child);
    const done = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(value);
    };
    const timer = setTimeout(() => {
      killChildTree(child);
      done(reject, new Error(`${SYSTEM_ENV.passwordCmd} did not finish within ${Math.round(timeoutMs / 1000)} s`));
    }, timeoutMs);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { errText += d; });
    child.on('error', (e) => done(reject, new Error(`${SYSTEM_ENV.passwordCmd} could not be started: ${e.message}`)));
    child.on('close', (code) => {
      if (code !== 0) {
        const why = errText.trim().split('\n')[0].slice(0, 200);
        done(reject, new Error(`${SYSTEM_ENV.passwordCmd} exited with ${code}${why ? ` (${why})` : ''}`));
        return;
      }
      const password = out.replace(/\r?\n$/, '');
      if (!password) done(reject, new Error(`${SYSTEM_ENV.passwordCmd} printed nothing`));
      else done(resolve, password);
    });
  });
}

// ---------------------------------------------------------------------------
// The wire
// ---------------------------------------------------------------------------

/** The node error codes of a certificate that could not be verified. */
const TLS_CODES = new Set([
  'DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'CERT_HAS_EXPIRED', 'CERT_NOT_YET_VALID',
  'ERR_TLS_CERT_ALTNAME_INVALID', 'CERT_UNTRUSTED', 'CERT_SIGNATURE_FAILURE',
]);

/** The code of a request refused because the system's certificate is not
 *  the pinned one (its message says both fingerprints). */
export const PIN_MISMATCH = 'CERT_PIN_MISMATCH';

/** A failed request as a sentence that says what to change. */
export function networkProblem(err, host) {
  const code = err && (err.code || (err.cause && err.cause.code));
  const msg = (err && err.message) || String(err);
  if (code === PIN_MISMATCH) return msg;
  if (TLS_CODES.has(code)) {
    return `the certificate of ${host} could not be verified (${code}) — point NODE_EXTRA_CA_CERTS at the system's CA `
      + `certificate (PEM), pin this one certificate with ${SYSTEM_ENV.certSha256}=<its SHA-256 fingerprint>, `
      + `or set ${SYSTEM_ENV.insecureTls}=1 to accept it unverified (read-only - the write tools refuse it)`;
  }
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return `the host ${host} does not resolve (${code}) — check ${SYSTEM_ENV.url}, and the VPN`;
  if (code === 'ECONNREFUSED') return `${host} refused the connection (${code}) — check the port in ${SYSTEM_ENV.url}`;
  if (code === 'ETIMEDOUT' || code === 'ECONNRESET' || code === 'EHOSTUNREACH' || code === 'ENETUNREACH') {
    return `${host} did not answer (${code}) — check ${SYSTEM_ENV.url}, the network and the VPN`;
  }
  if (err && err.name === 'AbortError') return `the request to ${host} was aborted (timeout)`;
  return msg;
}

/** The peer certificate of a TLS socket once the handshake has produced
 *  one, else null (before secureConnect node answers an empty object). */
function peerOf(socket) {
  const cert = socket.getPeerCertificate();
  return cert && cert.fingerprint256 ? cert : null;
}

/** Whether a presented certificate is the pinned one. Pure. Strict: with a
 *  pin, a certificate the trust store would vouch for is not enough either
 *  - the pin names THE certificate this system is allowed to present. */
export function pinMatches(presented, pin) {
  const want = normalizeFingerprint(pin);
  return Boolean(want) && normalizeFingerprint(presented) === want;
}

/* The connections of pinned requests: node's default agent, without its TLS
 * session cache. A resumed session carries no certificate - the system does
 * not present it again - so there was nothing to compare with the pin, and
 * the second connection (the first one idle for a few seconds, or two calls
 * at once) was refused as "not the pinned one", as was every one after it.
 * A full handshake per connection is the price of checking each. */
const pinnedAgent = new https.Agent({
  keepAlive: true, scheduling: 'lifo', timeout: 5000, maxCachedSessions: 0,
  ...(process.env.NODE_USE_ENV_PROXY === '1' ? { proxyEnv: process.env } : {}), // as node's default agent
});

/**
 * Runs `send` - the step that writes the request - once the connection may
 * carry it: at once without a pin; with one, after the peer certificate is
 * known and is the pinned one. The connection is made without CA
 * verification then, so the check is ours, and it has to come BEFORE the
 * first byte: the headers carry the Basic logon. A ClientRequest writes
 * nothing until its end( ), so holding `send` back until secureConnect is
 * what keeps the password home. Per request, not per socket: a kept-alive
 * socket is checked again each time it is handed out. (The VS Code
 * extension's whenTrusted, src/proxy.ts.)
 */
function whenPinned(req, target, pin, send) {
  if (!pin) {
    send();
    return;
  }
  const refuse = (presented) => {
    const err = new Error(`the certificate of ${target.host} is not the pinned one: it presented SHA-256 `
      + `${normalizeFingerprint(presented) || '(none)'}, ${SYSTEM_ENV.certSha256} pins ${normalizeFingerprint(pin)} - nothing was sent, `
      + 'not the logon either. If the system\'s certificate was renewed, check the new one and update the pin; otherwise '
      + 'something between here and the system answers in its place');
    err.code = PIN_MISMATCH;
    req.destroy(err);
  };
  req.once('socket', (socket) => {
    if (typeof socket.getPeerCertificate !== 'function') {
      refuse(''); // not a TLS connection at all
      return;
    }
    const check = () => {
      const peer = peerOf(socket);
      if (peer && pinMatches(peer.fingerprint256, pin)) send();
      else refuse(peer ? peer.fingerprint256 : '');
    };
    if (peerOf(socket)) check(); // a reused connection - the handshake is long done
    else socket.once('secureConnect', check);
  });
}

/** One request with node http(s) - not `fetch`, which cannot be told to
 *  accept one system's self-signed certificate without a global switch.
 *  `pin`: the SHA-256 fingerprint the certificate must have (whenPinned).
 *  A failure says how far the request got, for the protocol client's "may
 *  have run" (lib/appclient.mjs): `written: false` while its body was not
 *  yet handed to the socket (still connecting, in the TLS handshake, the
 *  pin refused) - nothing reached the system; `answered: true` once the
 *  answer had begun - the system ran it. An answer over RESPONSE_CAP is an
 *  AgentError marked `sent: 'did'`: it came, so the request ran. */
export function nodeRequest(url, { method = 'GET', headers = {}, body, signal, insecureTls = false, pin } = {}) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const mod = target.protocol === 'https:' ? https : http;
    let written = false;
    let answered = false;
    const fail = (e) => {
      if (e && typeof e === 'object' && !(e instanceof AgentError)) {
        if (answered) e.answered = true;
        else if (!written) e.written = false;
      }
      reject(e);
    };
    const req = mod.request(target, {
      method,
      headers: { ...headers, ...(body !== undefined ? { 'content-length': String(Buffer.byteLength(body)) } : {}) },
      signal,
      ...(target.protocol === 'https:' ? { rejectUnauthorized: !insecureTls && !pin, ...(pin ? { agent: pinnedAgent } : {}) } : {}),
    }, (res) => {
      answered = true;
      const chunks = [];
      let size = 0;
      res.on('data', (chunk) => {
        size += chunk.length;
        if (size > RESPONSE_CAP) {
          res.destroy();
          const e = new AgentError(`the system answered more than ${RESPONSE_CAP / 1024 / 1024} MB - stopped reading it, nothing of it was adopted`);
          e.sent = 'did';
          reject(e);
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => resolve({ status: res.statusCode || 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', fail);
    });
    // the whole request, body included, handed to the socket
    req.on('finish', () => {
      written = true;
    });
    req.on('error', fail);
    whenPinned(req, target, pin, () => req.end(body));
  });
}

/** The cookies of one system, kept as a browser keeps them for one host. */
export function cookieJar() {
  const cookies = new Map();
  return {
    keep(headers) {
      const raw = headers && (headers['set-cookie'] ?? headers['Set-Cookie']);
      for (const line of Array.isArray(raw) ? raw : raw ? [raw] : []) {
        const [pair, ...attrs] = String(line).split(';');
        const eq = pair.indexOf('=');
        if (eq <= 0) continue;
        const name = pair.slice(0, eq).trim();
        const value = pair.slice(eq + 1).trim();
        const expired = attrs.some((a) => {
          const [k, v = ''] = a.split('=').map((x) => x.trim());
          if (/^max-age$/i.test(k)) return Number(v) <= 0;
          if (/^expires$/i.test(k)) {
            const t = Date.parse(v);
            return Number.isFinite(t) && t <= Date.now();
          }
          return false;
        });
        if (expired || value === '') cookies.delete(name);
        else cookies.set(name, value);
      }
    },
    header() {
      return cookies.size ? [...cookies].map(([k, v]) => `${k}=${v}`).join('; ') : undefined;
    },
    get size() {
      return cookies.size;
    },
  };
}

/**
 * The system as one function that sends a request with the logon: Basic
 * authentication, the system's cookies, the TLS choice - and the breaker
 * (see the header). `request` and `runCommand` are injectable for the tests.
 */
export function createSystemHttp(config, { request = nodeRequest, runCommand = runPasswordCommand } = {}) {
  const jar = cookieJar();
  let rejected = null; // the password the system refused, while it is the one configured
  let host = '';
  try {
    host = new URL(config.endpoint).host;
  } catch {
    host = '(no endpoint)';
  }

  /* The command's answer is kept until the system rejects it: a keychain
   * that asks the user should ask once, not on every roundtrip - the
   * promise is kept, so parallel first calls ask once too. */
  let fromCommand = null;
  const password = async () => {
    if (config.passwordSource !== 'command') return config.password;
    if (fromCommand === null) {
      fromCommand = runCommand(config.passwordCmd).catch((e) => {
        fromCommand = null;
        throw e;
      });
    }
    return fromCommand;
  };

  /* Until the system has accepted the logon once, requests go one at a
   * time: parallel tool calls (an MCP client makes them) all passed ready( )
   * before the first 401 came back, and a wrong password reached the system
   * as many times - SAP locks a user after a few. Accepted, they run side by
   * side again. */
  let accepted = false;
  let gate = Promise.resolve();

  /** Throws the refusal a request would meet - misconfigured, or the
   *  password the system already rejected - and sends nothing. */
  async function ready() {
    if (config.problems.length) throw new AgentError(`the system mode is misconfigured: ${config.problems.join('; ')}`);
    const pw = await password();
    if (rejected !== null && pw === rejected) {
      fromCommand = null; // the next call asks the command again - the user may have fixed the keychain meanwhile
      throw new AgentError(`${host} rejected the logon of ${config.user} once already — nothing more is sent with that password, `
        + 'because SAP locks a user after a few failed logons. Fix the credentials in the MCP client\'s configuration and restart the server '
        + `(in Claude Desktop: quit and reopen it)${config.passwordSource === 'command' ? `, or make ${SYSTEM_ENV.passwordCmd} print the right one` : ''}.`);
    }
    return pw;
  }

  async function send(url, options = {}) {
    if (accepted) return sendNow(url, options);
    const before = gate;
    let release;
    gate = new Promise((resolve) => {
      release = resolve;
    });
    try {
      await before;
      return await sendNow(url, options);
    } finally {
      release();
    }
  }

  /* `jar`: a conversation with cookies of its own (lib/system-write.mjs - a
   * stateful ADT session's cookies must not ride on the app tools'
   * roundtrips, nor theirs on it). The logon, the gate and the breaker stay
   * this one's whichever jar a request uses. */
  async function sendNow(url, { method = 'GET', headers = {}, body, signal, jar: own } = {}) {
    const pw = await ready();
    const sent = { ...headers, authorization: `Basic ${Buffer.from(`${config.user}:${pw}`, 'utf8').toString('base64')}` };
    const cookies = own || jar;
    const cookie = cookies.header();
    if (cookie) sent.cookie = cookie;
    let res;
    try {
      res = await request(url, { method, headers: sent, body, signal, insecureTls: config.insecureTls, pin: config.certSha256 });
    } catch (e) {
      if (e instanceof AgentError) throw e;
      // the cause keeps its code: a connection never made (ECONNREFUSED)
      // tells the protocol client that no event ran (lib/appclient.mjs)
      throw new Error(networkProblem(e, host), { cause: e });
    }
    cookies.keep(res.headers);
    if (res.status === 401) {
      rejected = pw;
      accepted = false;
      fromCommand = null; // asked again next time: the command may answer a corrected one
      return {
        ...res,
        body: `${host} rejected the logon of user ${config.user} (wrong user or password, or the user is locked). `
          + 'Nothing more is sent with this password, so the user is not locked by retries.',
      };
    }
    /* Only a 2xx is a logon the system took. A 503 of the dispatcher in
     * front of a system that is starting, or a redirect, said nothing about
     * the password - and opened the gate: the parallel calls after it each
     * sent the wrong one. */
    if (res.status >= 200 && res.status < 300) {
      rejected = null;
      accepted = true;
    }
    return res;
  }

  return { send, ready, host, jar };
}

/**
 * The protocol client's transport on the system: ONE request to the
 * endpoint as the client built it - the roundtrip POST, or the HEAD of the
 * CSRF token fetch - through `send` (logon, cookies, breaker).
 */
export function createSystemTransport({ endpoint, send }) {
  return async ({ method = 'POST', body, headers, signal }) => (method === 'HEAD'
    ? send(endpoint, { method: 'HEAD', headers, signal })
    : send(endpoint, { method: 'POST', headers, body, signal }));
}

/** The protocol client on the system: the same client the local backend
 *  gets, with this module's transport, location and hint. */
export function createSystemClient(config, sys, { metadata } = {}) {
  return createAppClient({
    transport: createSystemTransport({ endpoint: config.endpoint, send: sys.send }),
    location: (app) => systemLocation(config.endpoint, app),
    backendHint: SYSTEM_HINT,
    ...(metadata ? { metadata } : {}),
  });
}

// ---------------------------------------------------------------------------
// ADT: the class-name search
// ---------------------------------------------------------------------------

const attributeOf = (tag, name) => {
  const m = new RegExp(`\\s${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}="([^"]*)"`).exec(tag);
  if (!m) return undefined;
  return m[1].replace(/&quot;/g, '"').replace(/&apos;/g, '\'').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
};

/** The classes of an ADT quick-search answer (the extension's parser). */
export function parseAdtClassRefs(xml) {
  const refs = [];
  for (const tag of String(xml).matchAll(/<adtcore:objectReference\b[^>]*>/g)) {
    const type = attributeOf(tag[0], 'adtcore:type');
    const name = attributeOf(tag[0], 'adtcore:name');
    if (type !== 'CLAS/OC' || !name || refs.some((r) => r.name === name)) continue;
    const description = attributeOf(tag[0], 'adtcore:description');
    const packageName = attributeOf(tag[0], 'adtcore:packageName');
    refs.push({ name, ...(description ? { description } : {}), ...(packageName ? { packageName } : {}) });
  }
  return refs;
}

/** The ADT quick-search URL for a class-name pattern on the system. */
export function adtSearchUrl(endpoint, filter, maxResults = 50) {
  const url = new URL('/sap/bc/adt/repository/informationsystem/search', endpoint);
  const query = String(filter || 'Z').toUpperCase();
  url.searchParams.set('operation', 'quickSearch');
  url.searchParams.set('query', query.endsWith('*') ? query : `${query}*`);
  url.searchParams.set('maxResults', String(maxResults));
  url.searchParams.set('objectType', 'CLAS/OC');
  const client = sapClientOf(endpoint);
  if (client) url.searchParams.set('sap-client', client);
  return url.toString();
}

/**
 * A 2xx that is an HTML page, as a sentence - or null. No ADT resource the
 * system mode asks for answers HTML; a logon page (an ICF node with a form
 * logon) or a gateway's page does, with a 200. Read as an ADT answer it has
 * no class, no error and no message in it - which was "no class matches",
 * and an activation that had "succeeded".
 */
export function htmlInsteadOfAdt(res, host, user) {
  const body = String(res.body ?? '');
  if (res.status < 200 || res.status >= 300 || !/^\uFEFF?\s*<(?:!doctype\s+html|html)\b/i.test(body)) return null;
  return `${host} answered HTTP ${res.status} with ${LOGON_PAGE.test(body) ? 'a logon page' : 'an HTML page'}, not with an ADT answer - `
    + `the ADT services (/sap/bc/adt in SICF) must accept the Basic logon of ${user}, with no form or SSO logon and no gateway answering in front of them`;
}

/** The classes whose name matches `filter` - a NAME search: whether a class
 *  implements z2ui5_if_app is not checked (app_start says so). */
export async function searchClasses(sys, endpoint, filter, { user = 'the user' } = {}) {
  // Bounded: a host that accepts the connection and never answers held the
  // tool for good (the app tools have the client's own timeout).
  const res = await sys.send(adtSearchUrl(endpoint, filter), {
    method: 'GET',
    headers: { accept: 'application/xml' },
    signal: AbortSignal.timeout(SYSTEM_CHECK_MS),
  });
  if (res.status === 401) throw new AgentError(res.body);
  if (res.status === 403) {
    throw new AgentError(`the ADT search answered 403 — ${sys.host} does not let this user search the repository (ADT, `
      + 'authorization S_ADT_RES / S_DEVELOP); app_start works without it if the class name is known');
  }
  if (res.status === 404) {
    throw new AgentError('the ADT search answered 404 — the ADT services (/sap/bc/adt) are not active on this system; '
      + 'app_start works without them if the class name is known');
  }
  if (res.status < 200 || res.status >= 300) throw new AgentError(`the ADT search answered HTTP ${res.status}`);
  const html = htmlInsteadOfAdt(res, sys.host, user);
  if (html) throw new AgentError(`${html}; app_start works without the search if the class name is known`);
  return parseAdtClassRefs(res.body);
}

// ---------------------------------------------------------------------------
// system_status
// ---------------------------------------------------------------------------

/*
 * The abap2UI5 start page, told apart from anything else that answers 200.
 * z2ui5_cl_ui5_http_handler answers a GET with the shell that boots the UI5
 * component `z2ui5` (`_http_get`: `<div data-sap-ui-component
 * data-name="z2ui5" ...>`, and the bootstrap's
 * `data-sap-ui-resourceroots='{ "z2ui5": "./" }'`; the same two in the
 * standalone index of z2ui5_cl_ui5f_index_html). A 200 is also what an ICF
 * node with a FORM logon answers to a request whose Basic credentials it does
 * not take - its HTML logon page - and what a gateway or another service at
 * the path answers; "accepted the logon" was the verdict for all of them.
 * The endpoint's own path (`/sap/bc/z2ui5`) can appear in a logon page's
 * form action, so the bare word is no marker - the component declaration is.
 */
const START_PAGE_MARKS = [
  /data-name\s*=\s*["']z2ui5["']/,
  /["']z2ui5["']\s*:\s*["']\.\/["']/,
];
const LOGON_PAGE = /sap-user|sap-password|logon|login|password/i;

export function isStartPage(body) {
  return typeof body === 'string' && START_PAGE_MARKS.some((re) => re.test(body));
}

function startPageVerdict(body, host, user) {
  if (isStartPage(body)) return { ok: true, verdict: `${host} answered with the abap2UI5 start page and accepted the logon of ${user}` };
  return {
    ok: false,
    problem: LOGON_PAGE.test(String(body || ''))
      ? `HTTP 200, but with a logon page, not the abap2UI5 start page - the endpoint did not take the Basic logon of ${user}: `
        + 'its ICF node (SICF) asks for a form or SSO logon; it must accept Basic authentication'
      : 'HTTP 200, but not the abap2UI5 start page (no z2ui5 component in it) - is the path in the URL the abap2UI5 ICF '
        + 'service\'s path, and is nothing in front of it (a gateway, a portal) answering instead?',
  };
}

/**
 * Whether the endpoint answers and the logon is accepted: ONE GET of the
 * endpoint (the abap2UI5 handler answers a GET with its start page - which is
 * what `ok` requires, isStartPage), read as a sentence. A rejected logon
 * trips the breaker like any other request.
 */
export async function checkSystem(config, sys) {
  const shown = describeConfig(config);
  if (config.problems.length) return { ok: false, ...shown, problems: config.problems };
  let res;
  try {
    // Bounded - the tool the hints name when "the system did not answer".
    res = await sys.send(config.endpoint, { method: 'GET', headers: { accept: 'text/html' }, signal: AbortSignal.timeout(SYSTEM_CHECK_MS) });
  } catch (e) {
    return { ok: false, ...shown, problem: (e && e.message) || String(e) };
  }
  const verdict = res.status >= 200 && res.status < 300 ? startPageVerdict(res.body, sys.host, config.user)
    : res.status === 401 ? { ok: false, problem: res.body }
      : res.status === 403 ? { ok: false, problem: `HTTP 403 — the logon worked, but ${config.user} may not call this ICF service (authorization S_ICF), or a gateway refused the request` }
        : res.status === 404 ? { ok: false, problem: 'HTTP 404 — no service at this path: is the abap2UI5 ICF service (SICF) active, and is the path in the URL its path?' }
          : res.status >= 300 && res.status < 400
            ? { ok: false, problem: `HTTP ${res.status} to ${res.headers?.location ?? '(no Location)'} — a redirect, usually to a logon page (SAML, a gateway): the endpoint must accept Basic authentication` }
            : { ok: false, problem: `HTTP ${res.status}` };
  return { ...verdict, ...shown, status: res.status };
}
