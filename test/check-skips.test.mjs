/*
 * scripts/check-skips.mjs: the CI gate that fails a job when a test skips
 * itself for a reason the job does not allow.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { KNOWN, skippedTests, judgeSkips } from '../scripts/check-skips.mjs';

const ROOT = path.join(import.meta.dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'check-skips.mjs');

const TAP = [
  'TAP version 13',
  '# Subtest: runs',
  'ok 1 - runs',
  '# Subtest: a browser test',
  'ok 2 - a browser test # SKIP no Chromium for Playwright on this machine',
  '# Subtest: nested',
  '    # Subtest: inner',
  '    ok 1 - inner # SKIP no built framework backend next to this checkout',
  'ok 3 - nested',
  'ok 4 - the converter # SKIP no abap-cloud-gui checkout (ABAP_CLOUD_GUI_HOME or ../abap-cloud-gui)',
  'ok 5 - something new # SKIP the moon is full',
  '1..5',
  '# tests 6',
  '# skipped 4',
  '',
].join('\n');

test('skippedTests reads every skip with its reason, nested ones too', () => {
  assert.deepEqual(skippedTests(TAP), [
    { name: 'a browser test', reason: 'no Chromium for Playwright on this machine' },
    { name: 'inner', reason: 'no built framework backend next to this checkout' },
    { name: 'the converter', reason: 'no abap-cloud-gui checkout (ABAP_CLOUD_GUI_HOME or ../abap-cloud-gui)' },
    { name: 'something new', reason: 'the moon is full' },
  ]);
  assert.deepEqual(skippedTests('ok 1 - fine\n'), []);
});

test('judgeSkips: only the allowed ids excuse a skip; an unknown id and an unexpected skip fail', () => {
  const skips = skippedTests(TAP);
  const none = judgeSkips(skips, []);
  assert.equal(none.ok, false);
  assert.equal(none.unexpected.length, 4);

  // the converter's skip was allowed once (no job cloned abap-cloud-gui); the smoke job clones it now, so it is a skip like any other
  const some = judgeSkips(skips, ['chromium', 'built-backend', 'protocol']);
  assert.equal(some.ok, false);
  assert.deepEqual(some.unexpected.map((s) => s.name), ['the converter', 'something new']);
  assert.deepEqual(some.allowed.chromium, ['a browser test']);
  assert.deepEqual(some.unused, ['protocol']);

  const clean = judgeSkips(skips.slice(0, 2), ['chromium', 'built-backend']);
  assert.equal(clean.ok, true);

  const typo = judgeSkips([], ['chromiun']);
  assert.equal(typo.ok, false);
  assert.deepEqual(typo.unknownIds, ['chromiun']);
});

test('every known skip says why CI may leave it out, and its pattern matches the reason a test gives', () => {
  for (const [id, k] of Object.entries(KNOWN)) {
    assert.ok(k.pattern instanceof RegExp, id);
    assert.ok(typeof k.why === 'string' && k.why.length > 20, `${id} has no reason`);
  }
  // the reasons as the tests word them - a reworded skip would slip past its allowance unnoticed otherwise
  const tests = fs.readdirSync(path.join(ROOT, 'test')).filter((f) => f.endsWith('.test.mjs') && f !== 'check-skips.test.mjs')
    .map((f) => fs.readFileSync(path.join(ROOT, 'test', f), 'utf8')).join('\n');
  assert.ok(tests.includes('no Chromium for Playwright on this machine'));
  assert.ok(tests.includes('no built framework backend next to this checkout'));
  assert.match(tests, /no protocol checkout with \$\{/);
});

test('the script: exit 0 with the allowances named, exit 1 on an unexpected skip, exit 2 on no TAP', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-skips-'));
  try {
    const file = path.join(dir, 'run.tap');
    fs.writeFileSync(file, TAP);
    const bad = spawnSync(process.execPath, [SCRIPT, file, '--allow', 'chromium', 'built-backend'], { encoding: 'utf8' });
    assert.equal(bad.status, 1, bad.stderr);
    assert.match(bad.stderr, /something new\n\s+the moon is full/);
    assert.match(bad.stdout, /skipped, allowed \(chromium\): 1 test/);

    fs.writeFileSync(file, TAP.replace('ok 5 - something new # SKIP the moon is full', 'ok 5 - something new').replace(/ok 4 - the converter # SKIP .*/, 'ok 4 - the converter'));
    const good = spawnSync(process.execPath, [SCRIPT, file, '--allow', 'chromium', 'built-backend', 'protocol'], { encoding: 'utf8' });
    assert.equal(good.status, 0, good.stderr);
    assert.match(good.stdout, /note: --allow protocol matched no skip/);
    assert.match(good.stdout, /check-skips ok/);

    fs.writeFileSync(file, 'not a tap document\n');
    assert.equal(spawnSync(process.execPath, [SCRIPT, file], { encoding: 'utf8' }).status, 2);
    assert.equal(spawnSync(process.execPath, [SCRIPT, path.join(dir, 'missing.tap')], { encoding: 'utf8' }).status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
