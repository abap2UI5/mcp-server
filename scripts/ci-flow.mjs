#!/usr/bin/env node
/*
 * abap2ui5-flow - the recorded flows of an app repository (lib/flow.mjs),
 * replayed against the transpiled backend without a SAP system. For CI, and
 * for a terminal.
 *
 *   npx -p @abap2ui5/mcp-server abap2ui5-flow [paths...] [--flows <dir>] [--json]
 *
 *   1. every ABAP object under the paths (default src) is deployed into the
 *      dev sandbox - deploy_folder's code, so what the MCP tools run is what
 *      runs here - and the backend built (build_backend mode auto: on a bare
 *      machine the npm package @abap2ui5/node-runtime, the registry's latest
 *      or A2UI5_MCP_RUNTIME_VERSION);
 *   2. the backend is started and every *.flow.json of --flows (default: the
 *      first `flows` folder at or above the first path) replayed - flow_run's
 *      code: per step whether the screen still shows what was recorded;
 *   3. one line per step, the differences of a failing one, a GitHub step
 *      summary when GITHUB_STEP_SUMMARY is set, --json for the whole report.
 *      Exit 1 when a flow fails, 2 when nothing could be replayed (no flows,
 *      a deploy or build that failed), 0 otherwise.
 *
 * It deploys into the same sandbox an MCP session on this machine uses
 * (A2UI5_MCP_WORKSPACE moves it): on a CI runner that is a fresh one; at a
 * terminal the session's apps are built along. The backend is stopped
 * afterwards.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { deployFolder, buildBackend, startBackend, stopBackend, backendBaseUrl, backendGeneration, buildStanding } from '../lib/runtime.mjs';
import { createAppClient } from '../lib/appclient.mjs';
import { runFlow, parseFlow, flowFiles, flowsDirOf, FLOW_SUFFIX } from '../lib/flow.mjs';
import { startParams } from '../lib/args.mjs';

const TOOL = 'abap2ui5-flow';

/** The arguments: { paths, flows, json }. Pure. */
export function parseArgs(argv) {
  const out = { paths: [], flows: null, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') out.json = true;
    else if (a === '--flows') {
      // an empty one fell back to the project's own folder without a word
      out.flows = argv[++i];
      if (!out.flows || out.flows.startsWith('--')) throw new Error('--flows needs a folder');
    }
    else if (a === '--help' || a === '-h') out.help = true;
    else if (a.startsWith('--')) throw new Error(`unknown option ${a}`);
    else out.paths.push(a);
  }
  if (!out.paths.length) out.paths = ['src'];
  return out;
}

/** The report as lines. Pure. */
export function reportLines(results) {
  const lines = [];
  for (const r of results) {
    lines.push(`${r.ok ? 'PASS' : 'FAIL'} ${path.basename(r.file)}${r.name ? ` - ${r.name}` : ''}`);
    if (r.error) lines.push(`  ${r.error}`);
    for (const s of r.steps || []) {
      if (s.ok) continue;
      lines.push(`  step ${s.step}: ${s.error || 'the screen differs'}`);
      for (const d of (s.differences || []).slice(0, 10)) {
        lines.push(`    ${d.at}: expected ${JSON.stringify(d.expected).slice(0, 200)}, got ${JSON.stringify(d.actual).slice(0, 200)}`);
      }
    }
  }
  return lines;
}

/**
 * Replay the files through `client`. A flow of a class the build does not
 * hold - the folder that has it is not among the paths - says so, as
 * flow_run does; started anyway, it was an HTTP 500 with the framework's
 * exception chain.
 */
export async function replay(files, client, { paths = [], standing = buildStanding } = {}) {
  const results = [];
  for (const file of files) {
    let flow;
    try {
      flow = parseFlow(fs.readFileSync(file, 'utf8'), file);
    } catch (e) {
      results.push({ file, ok: false, error: e.message });
      continue;
    }
    const head = { file, ...(flow.name ? { name: flow.name } : {}) };
    const stand = standing(flow.app);
    if (stand && stand.state !== 'changed') {
      results.push({ ...head, app: flow.app, ok: false, error: `${stand.message}; ${TOOL} deploys the folders it is given: ${paths.join(' ')}` });
      continue;
    }
    results.push({ ...head, ...(await runFlow(client, flow, { query: startParams(flow.params) })) });
  }
  return results;
}

async function main(argv) {
  const opts = parseArgs(argv);
  if (opts.help) {
    process.stdout.write(`${TOOL} [paths...] [--flows <dir>] [--json]\n`);
    return 0;
  }
  const dir = opts.flows ? path.resolve(opts.flows) : flowsDirOf(opts.paths[0]);
  const files = dir ? flowFiles(dir) : [];
  if (!files.length) {
    process.stderr.write(`${TOOL}: no *${FLOW_SUFFIX} in ${dir || `a flows folder at or above ${opts.paths[0]}`}\n`);
    return 2;
  }
  const say = (line) => {
    if (!opts.json) process.stderr.write(`${line}\n`);
  };
  for (const p of opts.paths) {
    const d = deployFolder({ dir: p });
    say(`${TOOL}: deployed ${d.deployed.length} object(s) from ${d.root}`);
  }
  const built = await buildBackend({ mode: 'auto', withLint: false, onLine: () => {} });
  if (!built.ok) {
    process.stderr.write(`${TOOL}: the build failed - ${String(built.reason || built.tail || '').split('\n').slice(-5).join(' | ')}\n`);
    return 2;
  }
  say(`${TOOL}: built; replaying ${files.length} flow(s) from ${dir}`);
  let results = [];
  try {
    await startBackend();
    const client = createAppClient({ baseUrl: backendBaseUrl(), generation: backendGeneration });
    results = await replay(files, client, { paths: opts.paths });
  } finally {
    await stopBackend().catch(() => {});
  }
  const lines = reportLines(results);
  if (opts.json) process.stdout.write(`${JSON.stringify({ ok: results.every((r) => r.ok), flows: results }, null, 2)}\n`);
  else process.stdout.write(`${lines.join('\n')}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### abap2UI5 flows\n\n\`\`\`\n${lines.join('\n')}\n\`\`\`\n`);
  }
  return results.every((r) => r.ok) ? 0 : 1;
}

/* Run as the program - also through npx's .bin symlink, hence the real path. */
function isMain() {
  try {
    return fs.realpathSync(path.resolve(process.argv[1])) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
}

if (isMain()) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (e) => {
    process.stderr.write(`${TOOL}: ${(e && e.message) || e}\n`);
    process.exit(2);
  });
}
