// deploy_app / verify_app without class_name: the name is the class the
// source defines. Sibling-free: the parser is pure.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { classNameFromSource } from '../lib/deploy.mjs';
import { handle } from '../lib/handlers.mjs';

test('classNameFromSource: the global class a source defines', () => {
  assert.equal(classNameFromSource('CLASS zcl_todo_app DEFINITION PUBLIC.\n  PUBLIC SECTION.\nENDCLASS.'), 'zcl_todo_app');
  assert.equal(classNameFromSource('class ZCL_X definition public final create public .'), 'zcl_x', 'any case, lower-cased');
  // a DEFERRED or LOCAL FRIENDS statement before it names no class of its own
  assert.equal(classNameFromSource('CLASS ltcl_test DEFINITION DEFERRED.\nCLASS zcl_a DEFINITION LOCAL FRIENDS ltcl_test.\nCLASS zcl_a DEFINITION PUBLIC.'), 'zcl_a');
  assert.equal(classNameFromSource('CLASS /abc/cl_app DEFINITION PUBLIC.'), '/abc/cl_app', 'a namespace stays');
  assert.equal(classNameFromSource('REPORT zfoo.'), null);
  assert.equal(classNameFromSource(undefined), null);
});

test('verify_app: a source deploy_app refuses stops at the deploy stage, with the report of the stages before it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'a2ui5-verify-gate-'));
  // a throwaway corpus is the sandbox
  fs.mkdirSync(path.join(dir, 'src', '01'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'CAPABILITIES.md'), '# c\n');
  const saved = process.env.SAMPLES_CONTROLS_HOME;
  process.env.SAMPLES_CONTROLS_HOME = dir;
  try {
    const source = 'CLASS zcl_list DEFINITION PUBLIC INHERITING FROM zcl_base.\nENDCLASS.\nCLASS zcl_list IMPLEMENTATION.\nENDCLASS.\n';
    const res = await handle('verify_app', { abap_source: source, render: false });
    assert.equal(res.isError, true);
    const report = JSON.parse(res.content[0].text);
    assert.equal(report.stoppedAt, 'deploy');
    assert.ok(report.stages.validate, 'the stage before it is in the report');
    assert.equal(report.stages.deploy.ok, false);
    assert.match(report.stages.deploy.text, /inherits from zcl_base/);
    assert.equal(report.stages.build, undefined);
  } finally {
    if (saved === undefined) delete process.env.SAMPLES_CONTROLS_HOME;
    else process.env.SAMPLES_CONTROLS_HOME = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
