#!/usr/bin/env node
/*
 * check-skips - a CI job fails when a test skips itself for a reason the job
 * does not expect.
 *
 * WHY: a test that cannot run says so with t.skip(reason), which is right on
 * a developer's machine and wrong in a CI job that exists to run it. The
 * `browser` job already failed on any skip; the `smoke` job did not, and the
 * migrate_report tests skipped there for months ("no abap-cloud-gui
 * checkout") while the addon they run against moved on. A skip is only
 * acceptable in CI when somebody wrote down which one and why.
 *
 *   node scripts/check-skips.mjs <file.tap> [--allow <id> ...]
 *
 * <file.tap> is the TAP output of `node --test --test-reporter=tap`. Every
 * skip has to match one of the KNOWN reasons the job allows by id; anything
 * else fails the job with the test and its reason. The allowed skips are
 * printed with why they are allowed, so the log says what the job did not
 * cover rather than leaving it to be assumed. An allowed id no skip matched
 * is a note, not a failure: a runner image that happens to carry a Chromium
 * runs more, which is no defect.
 */
import fs from 'fs';
import { pathToFileURL } from 'url';

/** The skips a job may allow: the reason a test gives (a pattern), and why CI may leave it out. */
export const KNOWN = {
  chromium: {
    pattern: /no Chromium for Playwright on this machine/,
    why: 'the `browser` job installs Playwright\'s Chromium and runs these without a skip',
  },
  protocol: {
    pattern: /no protocol checkout with [0-9a-f]+ \(PROTOCOL_HOME or \.\.\/protocol\)/,
    why: 'the `browser` job fetches the protocol commit the vendored renderer records and runs this',
  },
  'built-backend': {
    pattern: /no built framework backend next to this checkout/,
    why: 'a full framework build is tens of minutes; the npm backend is what test/npm-integration.test.mjs covers',
  },
  'abap-cloud-gui': {
    pattern: /abap-cloud-gui|no popups checkout/,
    why: 'NOT COVERED ANYWHERE: the migrate_report tests need an abap-cloud-gui checkout with npm ci, and they fail against its '
      + 'current main (it moved from the popups addon to ui-toolkit) - drop this id when migrate_report follows',
  },
};

/** The skipped tests of a TAP document: [{ name, reason }]. Pure. */
export function skippedTests(tap) {
  const out = [];
  for (const line of String(tap).split('\n')) {
    const m = /^\s*ok \d+ - (.*?) # SKIP\s*(.*)$/.exec(line);
    if (m) out.push({ name: m[1], reason: m[2].trim() });
  }
  return out;
}

/**
 * The verdict over the skips under the allowed ids. Pure.
 * `{ ok, unexpected: [{ name, reason }], allowed: { id: [names] }, unused: [ids], unknownIds: [ids] }`
 */
export function judgeSkips(skips, allowIds = []) {
  const unknownIds = allowIds.filter((id) => !Object.prototype.hasOwnProperty.call(KNOWN, id));
  const ids = allowIds.filter((id) => !unknownIds.includes(id));
  const allowed = Object.fromEntries(ids.map((id) => [id, []]));
  const unexpected = [];
  for (const s of skips) {
    const id = ids.find((i) => KNOWN[i].pattern.test(s.reason));
    if (id) allowed[id].push(s.name);
    else unexpected.push(s);
  }
  return {
    ok: !unexpected.length && !unknownIds.length,
    unexpected,
    allowed,
    unused: ids.filter((id) => !allowed[id].length),
    unknownIds,
  };
}

function main(argv) {
  const file = argv[0];
  const allow = [];
  for (let i = 1; i < argv.length; i += 1) {
    if (argv[i] === '--allow') {
      while (argv[i + 1] && !argv[i + 1].startsWith('--')) allow.push(argv[i += 1]);
    } else {
      console.error(`check-skips: unknown argument ${argv[i]}`);
      return 2;
    }
  }
  if (!file || !fs.existsSync(file)) {
    console.error('usage: node scripts/check-skips.mjs <file.tap> [--allow <id> ...]');
    return 2;
  }
  const tap = fs.readFileSync(file, 'utf8');
  if (!/^# tests \d+/m.test(tap)) {
    console.error(`check-skips: ${file} carries no test summary - the run did not finish, or this is not TAP`);
    return 2;
  }
  const verdict = judgeSkips(skippedTests(tap), allow);
  for (const id of verdict.unknownIds) console.error(`check-skips: --allow ${id} names no known skip (known: ${Object.keys(KNOWN).join(', ')})`);
  for (const [id, names] of Object.entries(verdict.allowed)) {
    if (!names.length) continue;
    console.log(`skipped, allowed (${id}): ${names.length} test${names.length === 1 ? '' : 's'} - ${KNOWN[id].why}`);
    for (const n of names) console.log(`  - ${n}`);
  }
  for (const id of verdict.unused) console.log(`note: --allow ${id} matched no skip in this run`);
  if (verdict.unexpected.length) {
    console.error(`${verdict.unexpected.length} test${verdict.unexpected.length === 1 ? '' : 's'} skipped for a reason this job does not allow - `
      + 'give the job what the test needs, or add the reason to KNOWN in scripts/check-skips.mjs with why CI may leave it out:');
    for (const s of verdict.unexpected) console.error(`  - ${s.name}\n      ${s.reason || '(no reason given)'}`);
  }
  if (verdict.ok) console.log('check-skips ok: no unexpected skip');
  return verdict.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(main(process.argv.slice(2)));
