// The system mode (lib/system.mjs, lib/system-tools.mjs): the app tools
// against a real SAP system, for MCP clients other than the VS Code
// extension. Sibling-free and offline: the pure halves (the endpoint, the
// configuration, the cookies, the ADT parser, the breaker) against injected
// requests, then the real server over stdio against test/helpers/fake-system
// - a local http server with Basic logon, a session cookie, a CSRF token
// layer and the ADT search, which replays a recorded sample session and
// fails on any request that differs from it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  normalizeFingerprint, pinMatches, nodeRequest, isLoopbackHost, describeTls, PIN_MISMATCH,
  systemEndpoint, maskedUrl, systemLocation, systemConfig, describeConfig, systemClassName, cookieJar, createSystemHttp, createSystemTransport,
  parseAdtClassRefs, adtSearchUrl, searchClasses, networkProblem, runPasswordCommand, checkSystem, isStartPage, PROBE_CLASS,
} from '../lib/system.mjs';
import { SYSTEM_TOOLS, SYSTEM_TOOL_NAMES } from '../lib/system-tools.mjs';
import { AgentError, createAppClient } from '../lib/appclient.mjs';
import { fakeSystem, USER, PASSWORD } from './helpers/fake-system.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// ------------------------------------------------------------- endpoint ----

test('the endpoint is the launch URL without the class; {class} in the path is refused', () => {
  assert.deepEqual(systemEndpoint('https://h:44300/sap/bc/z2ui5?app_start={class}&sap-client=100'),
    { endpoint: 'https://h:44300/sap/bc/z2ui5?sap-client=100' });
  assert.deepEqual(systemEndpoint('https://h/sap/bc/z2ui5?sap-client=100&app_start=ZCL_X#frag'),
    { endpoint: 'https://h/sap/bc/z2ui5?sap-client=100' }, 'a URL without the placeholder is the endpoint, app_start dropped');
  assert.deepEqual(systemEndpoint('https://h/sap/bc/z2ui5'), { endpoint: 'https://h/sap/bc/z2ui5' });
  assert.match(systemEndpoint('https://h/sap/bc/{class}').problem, /into the path/);
  assert.match(systemEndpoint('not a url').problem, /is not a URL/);
  assert.match(systemEndpoint('ftp://h/x').problem, /http\(s\)/);
  assert.match(systemEndpoint('https://me:pw@h/sap/bc/z2ui5').problem, /carries credentials/);
});

test('a URL that does not parse never echoes its credentials; a malformed % sequence does not throw', () => {
  const broken = systemEndpoint('https://me:secret@h:44x/sap/bc/z2ui5').problem;
  assert.match(broken, /is not a URL/);
  assert.doesNotMatch(broken, /secret/);
  assert.match(broken, /https:\/\/\*\*\*@h:44x/);
  assert.deepEqual(systemEndpoint('https://h/sap/bc/%zz?sap-client=1'), { endpoint: 'https://h/sap/bc/%zz?sap-client=1' });
});

test('a password with an @ of its own is masked whole, wherever the URL is shown', () => {
  const broken = systemEndpoint('https://alice:pa@ss@host:44x/sap/bc/z2ui5').problem;
  assert.match(broken, /is not a URL/);
  assert.doesNotMatch(broken, /pa|ss@/, broken);
  assert.match(broken, /'https:\/\/\*\*\*@host:44x\/sap\/bc\/z2ui5'/);
  assert.equal(maskedUrl('https://alice:pa@ss@host:44300/sap?x=1'), 'https://***@host:44300/sap?x=1');
  assert.equal(maskedUrl('https:/alice:pw@host/sap'), 'https:/***@host/sap');
  assert.equal(maskedUrl('alice:pw@host:44300/sap'), 'alice:***@host:44300/sap', 'no // - masked from the scheme-like prefix on');
  assert.equal(maskedUrl('https://host/sap/bc/z2ui5?sap-client=100'), 'https://host/sap/bc/z2ui5?sap-client=100');
  assert.equal(maskedUrl(undefined), '');
  // parses as host alice, port 12, path /ss@host: an endpoint that would be shown
  assert.match(systemEndpoint('https://alice:12/ss@host/sap/bc/z2ui5').problem, /carries credentials/);
  assert.deepEqual(systemEndpoint('https://h/sap/bc/z2ui5?mail=a@b'), { endpoint: 'https://h/sap/bc/z2ui5?mail=a@b' }, 'an @ in the query is no credential');
});

test('the start location is the launch URL: origin, path, query plus app_start', () => {
  assert.deepEqual(systemLocation('https://h:44300/sap/bc/z2ui5?sap-client=100&sap-theme=sap_horizon', 'zcl_app'),
    { origin: 'https://h:44300', pathname: '/sap/bc/z2ui5', search: '?sap-client=100&sap-theme=sap_horizon&app_start=zcl_app' });
});

test('class names: the customer namespace and namespaced classes, lower case', () => {
  assert.equal(systemClassName('ZCL_MY_APP'), 'zcl_my_app');
  assert.equal(systemClassName(' /NS/CL_APP '), '/ns/cl_app');
  assert.throws(() => systemClassName('cl_gui_alv_grid'), /customer namespace/);
  assert.throws(() => systemClassName('z'.repeat(31)), /<= 30/);
  assert.throws(() => systemClassName('zcl_x; drop'), /invalid class name/);
});

// -------------------------------------------------------- configuration ----

test('no URL is no system mode; a set URL is, even misconfigured - with problems that say what to set', () => {
  assert.equal(systemConfig({}), null);
  assert.equal(systemConfig({ A2UI5_MCP_SYSTEM_URL: '  ' }), null);
  const ok = systemConfig({ A2UI5_MCP_SYSTEM_URL: 'https://h/sap/bc/z2ui5?app_start={class}', A2UI5_MCP_SYSTEM_USER: 'DEV', A2UI5_MCP_SYSTEM_PASSWORD: 'x' });
  assert.deepEqual(ok.problems, []);
  assert.equal(ok.endpoint, 'https://h/sap/bc/z2ui5');
  assert.equal(ok.passwordSource, 'env');
  assert.equal(ok.insecureTls, false);
  const bad = systemConfig({ A2UI5_MCP_SYSTEM_URL: 'https://h/{class}' });
  assert.equal(bad.problems.length, 3);
  assert.match(bad.problems.join('\n'), /into the path[\s\S]*A2UI5_MCP_SYSTEM_USER is not set[\s\S]*neither A2UI5_MCP_SYSTEM_PASSWORD nor/);
  const both = systemConfig({ A2UI5_MCP_SYSTEM_URL: 'https://h/x', A2UI5_MCP_SYSTEM_USER: 'U', A2UI5_MCP_SYSTEM_PASSWORD: 'p', A2UI5_MCP_SYSTEM_PASSWORD_CMD: 'echo p' });
  assert.match(both.problems[0], /not both/);
  const cmd = systemConfig({ A2UI5_MCP_SYSTEM_URL: 'https://h/x', A2UI5_MCP_SYSTEM_USER: 'U', A2UI5_MCP_SYSTEM_PASSWORD_CMD: 'echo p', A2UI5_MCP_SYSTEM_INSECURE_TLS: '1' });
  assert.equal(cmd.passwordSource, 'command');
  assert.equal(cmd.insecureTls, true);
});

test('the configuration as shown never carries the password or the command', () => {
  const env = { A2UI5_MCP_SYSTEM_URL: 'https://h/x', A2UI5_MCP_SYSTEM_USER: 'U', A2UI5_MCP_SYSTEM_PASSWORD_CMD: 'security find-generic-password -w -s s3cr3t' };
  const shown = JSON.stringify(describeConfig(systemConfig(env)));
  assert.ok(!shown.includes('s3cr3t'));
  const shown2 = JSON.stringify(describeConfig(systemConfig({ ...env, A2UI5_MCP_SYSTEM_PASSWORD_CMD: undefined, A2UI5_MCP_SYSTEM_PASSWORD: 'hunter2' })));
  assert.ok(!shown2.includes('hunter2'));
  assert.match(shown2, /set \(A2UI5_MCP_SYSTEM_PASSWORD\)/);
});

// ------------------------------------------------- the transport's safety ----

const BASE = { A2UI5_MCP_SYSTEM_USER: 'U', A2UI5_MCP_SYSTEM_PASSWORD: 'p' };
const FP = 'AB:'.repeat(31) + 'AB';

test('a certificate pin is a fingerprint in any spelling; anything else is a problem, never "no pin"', () => {
  assert.equal(normalizeFingerprint('ab'.repeat(32)), FP);
  assert.equal(normalizeFingerprint(`SHA256 Fingerprint=${FP.toLowerCase()}`), FP, 'what openssl x509 -fingerprint prints');
  assert.equal(normalizeFingerprint('ab'.repeat(31)), '');
  assert.equal(normalizeFingerprint('zz'.repeat(32)), '');
  assert.ok(pinMatches(FP.toLowerCase().replace(/:/g, ''), FP));
  assert.ok(!pinMatches(FP, 'CD'.repeat(32)));
  assert.ok(!pinMatches('', ''), 'no fingerprint never matches');
  const pinned = systemConfig({ ...BASE, A2UI5_MCP_SYSTEM_URL: 'https://h/x', A2UI5_MCP_SYSTEM_CERT_SHA256: 'ab'.repeat(32) });
  assert.deepEqual(pinned.problems, []);
  assert.equal(pinned.certSha256, FP);
  assert.match(describeConfig(pinned).tls, /PINNED .*AB:AB.*any other is refused before the logon is sent/);
  const typo = systemConfig({ ...BASE, A2UI5_MCP_SYSTEM_URL: 'https://h/x', A2UI5_MCP_SYSTEM_CERT_SHA256: 'ab:cd' });
  assert.match(typo.problems.join('\n'), /A2UI5_MCP_SYSTEM_CERT_SHA256 is not a SHA-256 fingerprint/);
  const both = systemConfig({ ...BASE, A2UI5_MCP_SYSTEM_URL: 'https://h/x', A2UI5_MCP_SYSTEM_CERT_SHA256: FP, A2UI5_MCP_SYSTEM_INSECURE_TLS: '1' });
  assert.match(both.problems.join('\n'), /CERT_SHA256 or A2UI5_MCP_SYSTEM_INSECURE_TLS, not both/);
  const plain = systemConfig({ ...BASE, A2UI5_MCP_SYSTEM_URL: 'http://h/x', A2UI5_MCP_SYSTEM_CERT_SHA256: FP });
  assert.match(plain.problems.join('\n'), /pins a certificate, but A2UI5_MCP_SYSTEM_URL is http:/);
});

test('the configuration says what is active: verified, pinned, unverified - and plain http off the loopback is a warning', () => {
  assert.equal(describeTls(systemConfig({ ...BASE, A2UI5_MCP_SYSTEM_URL: 'https://h/x' })), 'certificates verified (the system trust store, plus NODE_EXTRA_CA_CERTS)');
  const insecure = systemConfig({ ...BASE, A2UI5_MCP_SYSTEM_URL: 'https://h/x', A2UI5_MCP_SYSTEM_INSECURE_TLS: '1' });
  assert.deepEqual(insecure.problems, [], 'read-only, the blanket flag still starts the mode');
  assert.match(describeConfig(insecure).tls, /^UNVERIFIED - any certificate accepted .*read-only, the write tools refuse it/);
  assert.match(describeConfig(insecure).warnings.join('\n'), /accepts ANY certificate.*A2UI5_MCP_SYSTEM_CERT_SHA256/);
  for (const host of ['sap.example', 'localhost', '10.0.0.1']) {
    const c = systemConfig({ ...BASE, A2UI5_MCP_SYSTEM_URL: `http://${host}:8000/sap/bc/z2ui5` });
    assert.deepEqual(c.problems, [], host);
    assert.equal(c.plainHttp, true, host);
    assert.match(describeConfig(c).tls, /^NONE - plain http/, host);
    assert.match(describeConfig(c).warnings[0], /plain http: .*password of U goes over the network in clear text/, host);
  }
  for (const host of ['127.0.0.1', '[::1]']) {
    const c = systemConfig({ ...BASE, A2UI5_MCP_SYSTEM_URL: `http://${host}:8000/sap/bc/z2ui5` });
    assert.equal(c.plainHttp, false, host);
    assert.equal(describeConfig(c).warnings, undefined, host);
    assert.match(describeConfig(c).tls, /loopback/, host);
  }
  assert.ok(isLoopbackHost('127.1.2.3') && !isLoopbackHost('127.example'));
});

/* A real TLS server with a self-signed certificate made by openssl for the
 * run: the pin is decided by what node's handshake reports, which no
 * injected request can stand in for. `seen` counts the bytes the server
 * received after the handshake - the logon must not be among them on a
 * mismatch. */
const HAVE_OPENSSL = (() => {
  try {
    execFileSync('openssl', ['version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

async function tlsSystem() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'a2ui5-pin-'));
  const key = path.join(dir, 'key.pem');
  const cert = path.join(dir, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=127.0.0.1'], { stdio: 'ignore' });
  const fingerprint = new (await import('node:crypto')).X509Certificate(fs.readFileSync(cert)).fingerprint256;
  const seen = { bytes: 0, requests: 0, authorization: [] };
  const server = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (req, res) => {
    seen.requests += 1;
    seen.authorization.push(req.headers.authorization);
    res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
  });
  server.on('secureConnection', (socket) => socket.on('data', (d) => { seen.bytes += d.length; }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `https://127.0.0.1:${server.address().port}/sap/bc/z2ui5`;
  const close = () => {
    server.closeAllConnections();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  };
  return { url, fingerprint, seen, close };
}

test('a pinned certificate is accepted without a CA, any other is refused before a byte - the logon - is written', { skip: !HAVE_OPENSSL && 'needs openssl on PATH' }, async () => {
  const sys = await tlsSystem();
  try {
    // unpinned: node refuses the self-signed certificate
    await assert.rejects(nodeRequest(sys.url, { headers: { authorization: 'Basic x' } }), (e) => e.code === 'DEPTH_ZERO_SELF_SIGNED_CERT');
    // pinned: accepted, and again over a kept-alive socket
    for (let i = 0; i < 2; i++) {
      const res = await nodeRequest(sys.url, { headers: { authorization: 'Basic x' }, pin: sys.fingerprint.toLowerCase() });
      assert.equal(res.status, 200);
      assert.equal(res.body, 'ok');
    }
    assert.equal(sys.seen.requests, 2);
    // and over a NEW connection each time: a resumed TLS session presents no certificate
    for (let i = 0; i < 3; i++) {
      const res = await nodeRequest(sys.url, { headers: { authorization: 'Basic x', connection: 'close' }, pin: sys.fingerprint });
      assert.equal(res.status, 200);
    }
    sys.seen.requests = 2;
    // another pin: refused with nothing written - not the request line, not the logon
    sys.seen.bytes = 0;
    await assert.rejects(
      nodeRequest(sys.url, { method: 'POST', headers: { authorization: 'Basic c2VjcmV0' }, body: '{"x":1}', pin: 'CD'.repeat(32) }),
      (e) => e.code === PIN_MISMATCH && e.message.includes(normalizeFingerprint(sys.fingerprint)) && /nothing was sent/.test(e.message),
    );
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(sys.seen.bytes, 0, 'the server received no byte after the handshake');
    assert.equal(sys.seen.requests, 2);
    // the system's sentence, through createSystemHttp and networkProblem
    const config = systemConfig({ ...BASE, A2UI5_MCP_SYSTEM_URL: sys.url, A2UI5_MCP_SYSTEM_CERT_SHA256: 'CD'.repeat(32) });
    assert.deepEqual(config.problems, []);
    await assert.rejects(createSystemHttp(config).send(sys.url), /is not the pinned one: it presented SHA-256 [0-9A-F:]{95}, A2UI5_MCP_SYSTEM_CERT_SHA256 pins CD:CD/);
    const good = systemConfig({ ...BASE, A2UI5_MCP_SYSTEM_URL: sys.url, A2UI5_MCP_SYSTEM_CERT_SHA256: sys.fingerprint });
    assert.equal((await createSystemHttp(good).send(sys.url)).status, 200);
    assert.equal(sys.seen.authorization.at(-1), `Basic ${Buffer.from('U:p').toString('base64')}`);
    // a pin on a plain http connection is never satisfied
    await assert.rejects(nodeRequest('http://127.0.0.1:9/x', { pin: sys.fingerprint }), (e) => e.code === PIN_MISMATCH || e.code === 'ECONNREFUSED');
  } finally {
    sys.close();
  }
});

test('the pin holds through a proxy node is told to use: the pinned certificate answers, another gets no byte', { skip: !HAVE_OPENSSL && 'needs openssl on PATH' }, async () => {
  const sys = await tlsSystem();
  const through = [];
  const proxy = http.createServer();
  proxy.on('connect', (req, client, head) => {
    through.push(req.url);
    const up = net.connect(Number(new URL(sys.url).port), '127.0.0.1', () => {
      client.write('HTTP/1.1 200 OK\r\n\r\n');
      up.write(head);
      up.pipe(client).pipe(up);
    });
    for (const socket of [up, client]) socket.on('error', () => { up.destroy(); client.destroy(); });
  });
  await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
  try {
    const at = `http://127.0.0.1:${proxy.address().port}`;
    const script = `import { nodeRequest } from ${JSON.stringify(new URL('../lib/system.mjs', import.meta.url).href)};
const [url, good] = process.argv.slice(1);
const said = [];
for (const pin of [good, 'CD'.repeat(32)]) said.push(await nodeRequest(url, { headers: { authorization: 'Basic x', connection: 'close' }, pin }).then((r) => r.status, (e) => e.code));
console.log(JSON.stringify(said));
process.exit(0);`;
    const run = spawn(process.execPath, ['--input-type=module', '-e', script, sys.url, sys.fingerprint], {
      env: { ...process.env, NODE_USE_ENV_PROXY: '1', HTTPS_PROXY: at, https_proxy: at, NO_PROXY: '', no_proxy: '' },
    });
    let out = '';
    run.stdout.on('data', (d) => { out += d; });
    await new Promise((r) => run.on('close', r));
    // the switch is a later 22.x of node's; before it the request goes straight to the host
    assert.match(out, /^\[200,"CERT_PIN_MISMATCH"\]/, out);
    assert.equal(sys.seen.requests, 1, 'the logon went out once, to the pinned certificate');
    if (process.allowedNodeEnvironmentFlags.has('--use-env-proxy')) assert.equal(through.length, 2, 'both went through the proxy');
  } finally {
    proxy.closeAllConnections();
    proxy.close();
    sys.close();
  }
});

test('the password command: on a timeout its whole process tree dies, not only the shell', { skip: process.platform === 'win32' && 'POSIX process groups' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'a2ui5-pwcmd-'));
  const beat = path.join(dir, 'beat');
  try {
    /* `; true` keeps the shell from exec'ing node: node is the shell's CHILD.
     * It writes a heartbeat every 50 ms - a beat that stops is a process that
     * is gone (a pid probe would also see a zombie nobody reaps in a container). */
    const script = `let n = 0; setInterval(() => require('fs').writeFileSync(${JSON.stringify(beat)}, String(++n)), 50)`;
    await assert.rejects(runPasswordCommand(`"${process.execPath}" -e "${script.replace(/"/g, '\\"')}"; true`, { timeoutMs: 1500 }), /did not finish/);
    assert.ok(fs.existsSync(beat), 'the grandchild ran');
    await new Promise((r) => setTimeout(r, 200));
    const before = fs.readFileSync(beat, 'utf8');
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(fs.readFileSync(beat, 'utf8'), before, 'the command the shell started is gone too');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the password command: stdout without the line break; a failure never shows what it printed', async () => {
  assert.equal(await runPasswordCommand(`"${process.execPath}" -e "process.stdout.write('pw with spaces\\n')"`), 'pw with spaces');
  await assert.rejects(runPasswordCommand(`"${process.execPath}" -e "process.stdout.write('leaked');process.exit(3)"`),
    (e) => /exited with 3/.test(e.message) && !e.message.includes('leaked'));
  await assert.rejects(runPasswordCommand(`"${process.execPath}" -e ""`), /printed nothing/);
  await assert.rejects(runPasswordCommand(`"${process.execPath}" -e "setTimeout(()=>{},5000)"`, { timeoutMs: 200 }), /did not finish/);
});

// ---------------------------------------------------------------- wire -----

test('the cookie jar keeps, replaces and expires cookies as a browser does', () => {
  const jar = cookieJar();
  assert.equal(jar.header(), undefined);
  jar.keep({ 'set-cookie': ['A=1; path=/; HttpOnly', 'B=2'] });
  assert.equal(jar.header(), 'A=1; B=2');
  jar.keep({ 'set-cookie': 'A=3' });
  jar.keep({ 'set-cookie': ['B=; Max-Age=0'] });
  assert.equal(jar.header(), 'A=3');
  jar.keep({ 'set-cookie': ['A=x; Expires=Thu, 01 Jan 1970 00:00:00 GMT'] });
  assert.equal(jar.size, 0);
});

const cfg = (over = {}) => ({ ...systemConfig({ A2UI5_MCP_SYSTEM_URL: 'https://h/sap/bc/z2ui5?sap-client=1', A2UI5_MCP_SYSTEM_USER: 'DEV', A2UI5_MCP_SYSTEM_PASSWORD: 'pw' }), ...over });

test('every request carries the Basic logon and the cookies the system set', async () => {
  const seen = [];
  const sys = createSystemHttp(cfg(), {
    request: async (url, init) => {
      seen.push(init);
      return { status: 200, headers: { 'set-cookie': ['SAP_SESSIONID=abc; path=/'] }, body: 'ok' };
    },
  });
  await sys.send('https://h/a', { method: 'GET' });
  await sys.send('https://h/b', { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } });
  assert.equal(seen[0].headers.authorization, `Basic ${Buffer.from('DEV:pw').toString('base64')}`);
  assert.equal(seen[0].headers.cookie, undefined);
  assert.equal(seen[1].headers.cookie, 'SAP_SESSIONID=abc');
  assert.equal(seen[1].headers['content-type'], 'application/json');
  assert.equal(seen[1].insecureTls, false);
});

test('the breaker: a rejected logon is sent ONCE, then refused without a request', async () => {
  let calls = 0;
  const sys = createSystemHttp(cfg(), { request: async () => { calls++; return { status: 401, headers: {}, body: '<html>' }; } });
  const first = await sys.send('https://h/a');
  assert.equal(first.status, 401);
  assert.match(first.body, /rejected the logon of user DEV/);
  await assert.rejects(sys.send('https://h/a'), (e) => e instanceof AgentError && /once already/.test(e.message));
  await assert.rejects(sys.ready(), /once already/);
  assert.equal(calls, 1, 'the second attempt never reached the system');
});

test('the breaker under parallel calls: a wrong password reaches the system once, not once per call', async () => {
  let calls = 0;
  const sys = createSystemHttp(cfg(), {
    request: async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 10));
      return { status: 401, headers: {}, body: '' };
    },
  });
  const all = await Promise.allSettled([sys.send('https://h/a'), sys.send('https://h/b'), sys.send('https://h/c')]);
  assert.equal(calls, 1, 'the calls waited for the first answer');
  assert.equal(all[0].value.status, 401);
  assert.ok(all.slice(1).every((r) => r.status === 'rejected' && /once already/.test(r.reason.message)));
});

test('the breaker under parallel calls holds after an answer that proves no logon (a 503 while the system starts)', async () => {
  let calls = 0;
  let up = false;
  const sys = createSystemHttp(cfg(), {
    request: async () => {
      if (!up) return { status: 503, headers: {}, body: '' };
      calls++;
      await new Promise((r) => setTimeout(r, 10));
      return { status: 401, headers: {}, body: '' };
    },
  });
  assert.equal((await sys.send('https://h/a')).status, 503);
  up = true;
  await Promise.allSettled(['b', 'c', 'd', 'e'].map((p) => sys.send(`https://h/${p}`)));
  assert.equal(calls, 1, 'the wrong password reached the system once');
});

test('accepted once, requests run side by side; parallel first calls ask the password command once', async () => {
  let asked = 0;
  let open = 0;
  let most = 0;
  const sys = createSystemHttp(cfg({ passwordSource: 'command', password: undefined, passwordCmd: 'x' }), {
    runCommand: async () => {
      asked++;
      await new Promise((r) => setTimeout(r, 5));
      return 'pw';
    },
    request: async () => {
      open++;
      most = Math.max(most, open);
      await new Promise((r) => setTimeout(r, 10));
      open--;
      return { status: 200, headers: {}, body: '' };
    },
  });
  await Promise.all([sys.send('https://h/a'), sys.send('https://h/b')]);
  assert.equal(asked, 1);
  assert.equal(most, 1, 'one at a time until the logon was accepted');
  await Promise.all([sys.send('https://h/a'), sys.send('https://h/b'), sys.send('https://h/c')]);
  assert.equal(most, 3, 'side by side once accepted');
  assert.equal(asked, 1);
});

test('a failing password command is asked again on the next call', async () => {
  let asked = 0;
  const sys = createSystemHttp(cfg({ passwordSource: 'command', password: undefined, passwordCmd: 'x' }), {
    runCommand: async () => {
      asked++;
      if (asked === 1) throw new Error('keychain locked');
      return 'pw';
    },
    request: async () => ({ status: 200, headers: {}, body: '' }),
  });
  await assert.rejects(sys.send('https://h/a'), /keychain locked/);
  assert.equal((await sys.send('https://h/a')).status, 200);
  assert.equal(asked, 2);
});

test('the breaker with a password command: asked once, asked again after a 401, retried only with a new answer', async () => {
  const answers = ['wrong', 'wrong', 'right'];
  let asked = 0;
  const sent = [];
  const sys = createSystemHttp(cfg({ passwordSource: 'command', password: undefined, passwordCmd: 'x' }), {
    runCommand: async () => answers[asked++],
    request: async (url, init) => {
      sent.push(init.headers.authorization);
      return { status: init.headers.authorization.endsWith(Buffer.from('DEV:right').toString('base64')) ? 200 : 401, headers: {}, body: '' };
    },
  });
  assert.equal((await sys.send('https://h/a')).status, 401);
  assert.equal(asked, 1);
  await assert.rejects(sys.send('https://h/a'), /once already/, 'the command still answers the rejected one');
  assert.equal((await sys.send('https://h/a')).status, 200, 'a corrected answer is tried');
  assert.equal((await sys.send('https://h/a')).status, 200);
  assert.equal(asked, 3, 'kept after it worked - a keychain asks once');
  assert.equal(sent.length, 3);
});

test('a misconfiguration refuses before anything is sent', async () => {
  let calls = 0;
  const sys = createSystemHttp(cfg({ problems: ['A2UI5_MCP_SYSTEM_USER is not set'] }), { request: async () => { calls++; return { status: 200, headers: {}, body: '' }; } });
  await assert.rejects(sys.send('https://h/a'), /misconfigured: A2UI5_MCP_SYSTEM_USER is not set/);
  assert.equal(calls, 0);
});

test('network failures read as what to change', () => {
  assert.match(networkProblem({ code: 'DEPTH_ZERO_SELF_SIGNED_CERT', message: 'x' }, 'h:1'), /NODE_EXTRA_CA_CERTS[\s\S]*A2UI5_MCP_SYSTEM_CERT_SHA256[\s\S]*A2UI5_MCP_SYSTEM_INSECURE_TLS=1/);
  assert.equal(networkProblem({ code: 'CERT_PIN_MISMATCH', message: 'the certificate is not the pinned one' }, 'h:1'), 'the certificate is not the pinned one');
  assert.match(networkProblem({ code: 'ENOTFOUND', message: 'x' }, 'h:1'), /does not resolve.*VPN/);
  assert.match(networkProblem({ code: 'ECONNREFUSED', message: 'x' }, 'h:1'), /refused the connection/);
  assert.match(networkProblem({ cause: { code: 'ETIMEDOUT' }, message: 'x' }, 'h:1'), /did not answer/);
  assert.equal(networkProblem(new Error('other'), 'h:1'), 'other');
});

test('a request that fails on the network throws the sentence, a 2xx resets nothing it should not', async () => {
  const sys = createSystemHttp(cfg(), { request: async () => { const e = new Error('self signed'); e.code = 'SELF_SIGNED_CERT_IN_CHAIN'; throw e; } });
  await assert.rejects(sys.send('https://h/a'), /certificate of h could not be verified/);
});

/* How far a request got, for the protocol client's "may have run": a
 * timeout in the TLS handshake wrote nothing (`written: false`), one after
 * the body was written may have run, one after the status line came ran
 * (`answered: true`), and an answer over the cap ran too (sent: 'did'). */
test('nodeRequest says how far a failed request got: unwritten, written, answered, over the cap', async () => {
  const listen = (srv) => new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv.address().port)));
  // accepts the connection, never speaks TLS: the handshake hangs
  const silent = net.createServer(() => {});
  const silentPort = await listen(silent);
  const sockets = new Set();
  const hang = http.createServer((req, res) => {
    req.resume();
    if (req.url === '/answered') res.writeHead(200, { 'content-type': 'application/json' }).write('{');
    if (req.url === '/huge') {
      res.writeHead(200);
      const chunk = Buffer.alloc(1024 * 1024, 'x');
      const more = () => { while (!res.destroyed && res.write(chunk)); };
      res.on('drain', more);
      more();
    }
  });
  hang.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  const port = await listen(hang);
  const post = (url) => nodeRequest(url, { method: 'POST', headers: {}, body: '{"value":{}}', signal: AbortSignal.timeout(300) });
  try {
    const tls = await post(`https://127.0.0.1:${silentPort}/`).then(() => null, (e) => e);
    assert.equal(tls.written, false, 'nothing was written in the handshake');
    const written = await post(`http://127.0.0.1:${port}/written`).then(() => null, (e) => e);
    assert.equal(written.name, 'AbortError');
    assert.equal(written.written, undefined, 'the body went out: it may have run');
    assert.equal(written.answered, undefined);
    const answered = await post(`http://127.0.0.1:${port}/answered`).then(() => null, (e) => e);
    assert.equal(answered.answered, true, 'the status line came: it ran');
    const huge = await nodeRequest(`http://127.0.0.1:${port}/huge`, { method: 'POST', body: '{}' }).then(() => null, (e) => e);
    assert.ok(huge instanceof AgentError);
    assert.match(huge.message, /^the system answered more than 32 MB - stopped reading it/);
    assert.equal(huge.sent, 'did');
  } finally {
    for (const s of sockets) s.destroy();
    silent.close();
    hang.close();
  }
});

test('the system transport: a roundtrip that times out in the TLS handshake ran nothing, one that timed out after writing may have', async () => {
  const listen = (srv) => new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv.address().port)));
  const silent = net.createServer(() => {});
  const silentPort = await listen(silent);
  const sockets = new Set();
  const hang = http.createServer((req) => { req.resume(); });
  hang.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  const port = await listen(hang);
  const page = '<mvc:View xmlns="sap.m" xmlns:mvc="sap.ui.core.mvc"><Button text="Go" press=".eB([\'GO\'])"/></mvc:View>';
  const start = { S_FRONT: { ID: 'D1', APP: 'Z_T', PROTOCOL: 2, S_ACTION: { T_SYSTEM: [['VIEW_SLOTS', 'display', 'MAIN', page]] } }, MODEL: {} };
  let target = '';
  const sys = createSystemHttp(cfg(), {
    request: (url, init) => (JSON.parse(init.body).value.S_FRONT.EVENT ? nodeRequest(target, init) : Promise.resolve({ status: 200, headers: {}, body: JSON.stringify(start) })),
  });
  const c = createAppClient({ transport: createSystemTransport({ endpoint: 'https://h/sap/bc/z2ui5', send: sys.send }), location: () => ({ origin: 'x', pathname: '/', search: '' }), timeoutMs: 300, backendHint: '' });
  try {
    const s = await c.start('z_t');
    target = `https://127.0.0.1:${silentPort}/`;
    const unwritten = await c.act(s.session, { event: 'GO' }).then(() => null, (e) => e);
    assert.match(unwritten.message, /^the backend did not answer/);
    assert.doesNotMatch(unwritten.message, /out of sync|after the request had been sent/);
    target = `http://127.0.0.1:${port}/`;
    await assert.rejects(c.act(s.session, { event: 'GO' }), /after the request had been sent.*is out of sync: event GO may have run on the backend/);
  } finally {
    for (const s of sockets) s.destroy();
    silent.close();
    hang.close();
  }
});

// ----------------------------------------------------------------- ADT -----

test('the ADT quick search: the URL, and only classes from the answer', () => {
  const url = new URL(adtSearchUrl('https://h:1/sap/bc/z2ui5?sap-client=100', 'z2ui5_cl_smp'));
  assert.equal(url.pathname, '/sap/bc/adt/repository/informationsystem/search');
  assert.equal(url.searchParams.get('query'), 'Z2UI5_CL_SMP*');
  assert.equal(url.searchParams.get('objectType'), 'CLAS/OC');
  assert.equal(url.searchParams.get('sap-client'), '100');
  assert.equal(new URL(adtSearchUrl('https://h/x', '')).searchParams.get('query'), 'Z*');
  assert.equal(new URL(adtSearchUrl('https://h/x', '*travel*')).searchParams.get('query'), '*TRAVEL*');
  const refs = parseAdtClassRefs('<adtcore:objectReference adtcore:type="CLAS/OC" adtcore:name="ZCL_A" adtcore:description="A &amp; B" adtcore:packageName="ZP"/>'
    + '<adtcore:objectReference adtcore:type="INTF/OI" adtcore:name="ZIF_A"/><adtcore:objectReference adtcore:type="CLAS/OC" adtcore:name="ZCL_A"/>');
  assert.deepEqual(refs, [{ name: 'ZCL_A', description: 'A & B', packageName: 'ZP' }]);
});

/* What z2ui5_cl_ui5_http_handler=>_http_get answers (abbreviated - the
 * inline preload script left out), and what an ICF node with a form logon
 * answers to Basic credentials it does not take: a 200 as well. */
const START_PAGE = '<!DOCTYPE html>\n<html lang="en">\n<head>\n<title>abap2UI5</title>\n'
  + '<script id="sap-ui-bootstrap" data-sap-ui-resourceroots=\'{ "z2ui5": "./" }\' data-sap-ui-oninit="onInitComponent" '
  + 'src="https://ui5.sap.com/resources/sap-ui-core.js" ></script></head>\n<body class="sapUiBody sapUiSizeCompact" id="content">\n'
  + '    <div data-sap-ui-component data-name="z2ui5" data-id="container" data-settings=\'{"id" : "z2ui5"}\' data-handle-validation="true"></div>\n </body></html>';
const LOGON_PAGE = '<html><head><title>Logon</title></head><body><form id="LOGIN_FORM" method="post" action="/sap/bc/z2ui5?sap-client=100">'
  + '<input name="sap-user"><input name="sap-password" type="password"></form></body></html>';

/* A 200 used to be "accepted the logon" whatever it carried - a form logon
 * page included, which is exactly a logon that did NOT happen. */
test('the ADT search: a logon page with a 200 is an error, not "no class matches"', async () => {
  const sys = (body) => createSystemHttp(cfg(), { request: async () => ({ status: 200, headers: {}, body }) });
  await assert.rejects(searchClasses(sys('<html><body><form action="/sap/bc/adt"><input name="sap-user"></form></body></html>'), 'https://h/x', 'z', { user: 'DEV' }),
    (e) => e instanceof AgentError && /with a logon page, not with an ADT answer.*logon of DEV.*app_start works without the search/.test(e.message));
  assert.deepEqual(await searchClasses(sys('<?xml version="1.0"?><adtcore:objectReferences xmlns:adtcore="http://www.sap.com/adt/core"/>'), 'https://h/x', 'z'), [], 'no match is still no match');
});

test('system_status: a 200 is accepted only with the abap2UI5 start page in it', async () => {
  const at = (body) => checkSystem(cfg(), createSystemHttp(cfg(), { request: async () => ({ status: 200, headers: {}, body }) }));
  const logon = await at(LOGON_PAGE);
  assert.equal(logon.ok, false);
  assert.match(logon.problem, /HTTP 200, but with a logon page.*Basic/);
  assert.equal(logon.status, 200);
  const other = await at('<html><body>Welcome to the gateway</body></html>');
  assert.equal(other.ok, false);
  assert.match(other.problem, /not the abap2UI5 start page.*ICF/);
  assert.equal((await at('')).ok, false, 'an empty 200 is no start page either');
  // the standalone index (z2ui5_cl_ui5f_index_html) declares the same component
  assert.equal((await at('<div data-sap-ui-component data-name=\'z2ui5\' data-id="container"></div>')).ok, true);
  assert.equal(isStartPage(START_PAGE), true);
  assert.equal(isStartPage(LOGON_PAGE), false, 'the endpoint path in a form action is no marker');
});

test('system_status: misconfigured, accepted, rejected', async () => {
  const bad = await checkSystem(cfg({ problems: ['p1'] }), createSystemHttp(cfg()));
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.problems, ['p1']);
  const ok = await checkSystem(cfg(), createSystemHttp(cfg(), { request: async () => ({ status: 200, headers: {}, body: START_PAGE }) }));
  assert.equal(ok.ok, true);
  assert.equal(ok.user, 'DEV');
  assert.match(ok.verdict, /abap2UI5 start page and accepted the logon of DEV/);
  const no = await checkSystem(cfg(), createSystemHttp(cfg(), { request: async () => ({ status: 401, headers: {}, body: '' }) }));
  assert.equal(no.ok, false);
  assert.match(no.problem, /rejected the logon/);
  const gone = await checkSystem(cfg(), createSystemHttp(cfg(), { request: async () => ({ status: 404, headers: {}, body: '' }) }));
  assert.match(gone.problem, /SICF/);
  const moved = await checkSystem(cfg(), createSystemHttp(cfg(), { request: async () => ({ status: 302, headers: { location: 'https://idp/saml' }, body: '' }) }));
  assert.match(moved.problem, /HTTP 302 to https:\/\/idp\/saml.*Basic/);
  let signal;
  await checkSystem(cfg(), createSystemHttp(cfg(), { request: async (url, init) => { signal = init.signal; return { status: 200, headers: {}, body: START_PAGE }; } }));
  assert.ok(signal instanceof AbortSignal, 'the check is bounded');
});

test('every system tool has a name, a documenting description and an object schema; the acting ones say they are real', () => {
  for (const t of SYSTEM_TOOLS) {
    assert.match(t.name, /^[a-z][a-z0-9_]*$/);
    assert.ok(t.description.length > 60, `'${t.name}' needs a real description`);
    assert.equal(t.inputSchema.type, 'object');
  }
  assert.equal(new Set(SYSTEM_TOOL_NAMES).size, SYSTEM_TOOLS.length);
  for (const name of ['app_start', 'app_act']) assert.match(SYSTEM_TOOLS.find((t) => t.name === name).description, /FOR REAL/);
});

// --------------------------------------------- the server, over stdio -----

function startServer(env) {
  const p = spawn(process.execPath, [path.join(ROOT, 'server.mjs')], {
    stdio: ['pipe', 'pipe', 'ignore'],
    env: { ...process.env, A2UI5_MCP_OFFLINE: '1', ...env },
  });
  let buf = '';
  p.stdout.on('data', (d) => { buf += d; });
  let id = 0;
  const until = (pred, ms = 15000) => new Promise((resolve, reject) => {
    const t0 = Date.now();
    const iv = setInterval(() => {
      const hit = buf.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).find(pred);
      if (hit) {
        clearInterval(iv);
        resolve(hit);
      } else if (Date.now() - t0 > ms) {
        clearInterval(iv);
        reject(new Error(`timeout; got: ${buf.slice(-500)}`));
      }
    }, 20);
  });
  const rpc = async (method, params) => {
    const reqId = ++id;
    p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: reqId, method, params })}\n`);
    return until((m) => m.id === reqId);
  };
  const call = async (name, args = {}) => {
    const msg = await rpc('tools/call', { name, arguments: args });
    assert.ok(!msg.error, JSON.stringify(msg.error));
    return { isError: !!msg.result.isError, text: msg.result.content[0].text, content: msg.result.content };
  };
  return { p, rpc, call, output: () => buf, stop: () => p.kill() };
}

test('system mode over stdio: list, status, ADT search, start, act and describe against the fake system', async () => {
  const sys = await fakeSystem();
  const s = startServer({ A2UI5_MCP_SYSTEM_URL: sys.launchUrl, A2UI5_MCP_SYSTEM_USER: USER, A2UI5_MCP_SYSTEM_PASSWORD: PASSWORD });
  try {
    await s.rpc('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'system', version: '0' } });
    const tools = (await s.rpc('tools/list', {})).result.tools.map((t) => t.name).sort();
    assert.deepEqual(tools, SYSTEM_TOOL_NAMES, 'the system tools and nothing else');
    assert.deepEqual((await s.rpc('prompts/list', {})).result.prompts, []);

    const sandbox = await s.call('build_backend', {});
    assert.ok(sandbox.isError);
    assert.match(sandbox.text, /system mode/);

    const status = JSON.parse((await s.call('system_status')).text);
    assert.equal(status.ok, true, JSON.stringify(status));
    assert.equal(status.endpoint, `${sys.origin}/sap/bc/z2ui5?sap-client=001`);
    assert.ok(!JSON.stringify(status).includes(PASSWORD));

    const list = JSON.parse((await s.call('app_list', { filter: 'z2ui5_cl_smp' })).text);
    assert.deepEqual(list.apps.map((a) => a.app), ['Z2UI5_CL_SMP_APP_381', 'ZCL_OTHER']);
    assert.equal(list.apps[0].description, 'Form & toast (Z2UI5_CL_SMP*)');

    const start = await s.call('app_start', { app: 'Z2UI5_CL_SMP_APP_381' });
    assert.ok(!start.isError, start.text);
    let snap = JSON.parse(start.text);
    assert.ok(snap.session);
    snap = JSON.parse((await s.call('app_act', { session: snap.session, values: { f1: 'hello agent', f6: true, f4: 'left top' }, event: 'SHOW' })).text);
    snap = JSON.parse((await s.call('app_act', { session: snap.session, event: 'TOAST_CLOSED' })).text);
    const described = JSON.parse((await s.call('app_describe', { session: snap.session })).text);
    assert.equal(described.session, snap.session);

    assert.deepEqual(sys.problems, [], 'every request matched the recording');
    assert.equal(sys.posted, 3);
    const posts = sys.log.filter((r) => r.method === 'POST');
    assert.ok(posts.every((r) => r.auth.startsWith('Basic ')), 'the logon on every roundtrip');
    assert.ok(sys.log.some((r) => r.method === 'HEAD' && r.csrf === 'Fetch'), 'the CSRF token was fetched by the client');
    assert.ok(posts.slice(1).every((r) => r.cookie.includes('SAP_SESSIONID_A4H_001=s1')), 'one session, its cookie sent back');

    const refused = await s.call('app_act', { session: snap.session, event: 'NO_SUCH_EVENT' });
    assert.ok(refused.isError);
    assert.equal(sys.posted, 3, 'a refused act sends nothing');
  } finally {
    s.stop();
    await sys.close();
  }
});

test('system mode over stdio: a client\'s cancel of app_start aborts the roundtrip to the system', async () => {
  // a system that takes every POST and never answers it: only an abort of
  // the request (the socket closed by the client) ends it before the 120 s
  const seen = { posts: 0, closed: 0 };
  const hung = http.createServer((req, res) => {
    if (req.method !== 'POST') {
      res.writeHead(200);
      res.end();
      return;
    }
    seen.posts += 1;
    res.on('close', () => { seen.closed += 1; });
    req.resume();
  });
  await new Promise((r) => hung.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${hung.address().port}/sap/bc/z2ui5?app_start={class}`;
  const s = startServer({ A2UI5_MCP_SYSTEM_URL: url, A2UI5_MCP_SYSTEM_USER: USER, A2UI5_MCP_SYSTEM_PASSWORD: PASSWORD });
  const waitFor = async (pred, ms = 10000) => {
    const t0 = Date.now();
    while (!pred()) {
      if (Date.now() - t0 > ms) throw new Error(`timeout: ${JSON.stringify(seen)}`);
      await new Promise((r) => setTimeout(r, 20));
    }
  };
  try {
    await s.rpc('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'system', version: '0' } });
    s.p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 900, method: 'tools/call', params: { name: 'app_start', arguments: { app: 'z2ui5_cl_smp_app_381' } } })}\n`);
    await waitFor(() => seen.posts === 1);
    s.p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 900, reason: 'test' } })}\n`);
    await waitFor(() => seen.closed === 1);
    // the server is still there for the next call
    const status = await s.rpc('tools/list', {});
    assert.ok(status.result.tools.length);
  } finally {
    s.stop();
    hung.closeAllConnections();
    await new Promise((r) => hung.close(r));
  }
});

test('system mode over stdio: a wrong password is sent once, then every tool refuses without a request', async () => {
  const sys = await fakeSystem();
  const s = startServer({ A2UI5_MCP_SYSTEM_URL: sys.launchUrl, A2UI5_MCP_SYSTEM_USER: USER, A2UI5_MCP_SYSTEM_PASSWORD: 'wrong' });
  try {
    await s.rpc('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'system', version: '0' } });
    const first = await s.call('app_start', { app: 'z2ui5_cl_smp_app_381' });
    assert.ok(first.isError);
    assert.match(first.text, /HTTP 401: .*rejected the logon of user DEVELOPER/);
    for (const [name, args] of [['app_start', { app: 'z2ui5_cl_smp_app_381' }], ['app_list', {}], ['system_status', {}]]) {
      const again = await s.call(name, args);
      assert.match(again.text, /once already/, name);
    }
    assert.equal(sys.log.length, 1, 'exactly one logon attempt reached the system');
  } finally {
    s.stop();
    await sys.close();
  }
});

test('system mode over stdio: the ready notification never carries the password of a refused URL', async () => {
  for (const url of ['https://alice:s3cr@t@host:44300/sap/bc/z2ui5?app_start={class}', 'https://alice:s3cr@t@host:44x/sap/bc/z2ui5']) {
    const s = startServer({ A2UI5_MCP_SYSTEM_URL: url, A2UI5_MCP_SYSTEM_USER: USER, A2UI5_MCP_SYSTEM_PASSWORD: PASSWORD });
    try {
      await s.rpc('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'system', version: '0' } });
      const status = await s.call('system_status');
      assert.doesNotMatch(status.text, /s3cr|t@host/);
      const out = s.output();
      assert.match(out, /SYSTEM MODE \(https:\/\/\*\*\*@host:44/, 'the notification shows the masked URL');
      assert.doesNotMatch(out, /s3cr|alice/, 'neither the password nor its tail after an @ of its own');
    } finally {
      s.stop();
    }
  }
});

test('system mode over stdio: a misconfiguration starts the server and is the answer of every tool', async () => {
  const s = startServer({ A2UI5_MCP_SYSTEM_URL: 'https://h/sap/bc/{class}', A2UI5_MCP_SYSTEM_USER: '', A2UI5_MCP_SYSTEM_PASSWORD: '' });
  try {
    await s.rpc('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'system', version: '0' } });
    const status = JSON.parse((await s.call('system_status')).text);
    assert.equal(status.ok, false);
    assert.equal(status.problems.length, 3);
    const start = await s.call('app_start', { app: 'zcl_x' });
    assert.ok(start.isError);
    assert.match(start.text, /misconfigured/);
    assert.ok(!start.text.includes(PROBE_CLASS));
  } finally {
    s.stop();
  }
});
