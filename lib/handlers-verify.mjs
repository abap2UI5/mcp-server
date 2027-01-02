/*
 * handlers-verify - the loop as ONE call: verify_app and verify_project,
 * composed out of the single tools' handlers through handle() - one
 * implementation per stage, never a second.
 *
 * One method per tool, named as the tool is (the TOOLS array in lib/tools.mjs);
 * lib/handlers.mjs collects every group into the one map the dispatch asks.
 */
import { fitVerifyStages } from './budget.mjs';
import { explainRemoved } from './removed-api.mjs';
import { classNameFromSource, folderObjects, appClassesOf } from './deploy.mjs';
import { projectLintConfig } from './lint.mjs';
import { missingSiblingMessage } from './siblings.mjs';
import { startParams } from './args.mjs';
import { objectsMatcher, lintApp, sandbox, classNameOf } from './runtime.mjs';
import { text, toolError, progressReporter, flowStage, readFrom } from './handler-helpers.mjs';
import { handle } from './handler-registry.mjs';

/* One stage: the tool's answer, and a throw of it as the tool error server.mjs
 * would have made of it. A gate that refuses a source throws (the class name,
 * a framework class of that name, a missing interface), and so does a boot
 * without a browser: the loop ended in that one sentence, and the stages
 * before it - a validate that had its findings, a build of a minute - were
 * lost. A cancelled call stays a throw: nobody reads its report. */
async function stage(name, args, ctx) {
  try {
    return await handle(name, args, ctx);
  } catch (e) {
    if (ctx && ctx.signal && ctx.signal.aborted) throw e;
    return toolError(String((e && e.message) || e));
  }
}

/* The same for a stage that is no tool: the flows, which start the backend,
 * and verify_project's lint. */
async function kept(signal, run) {
  try {
    return await run();
  } catch (e) {
    if (signal && signal.aborted) throw e;
    return { ok: false, error: String((e && e.message) || e) };
  }
}

export const handlers = {
  async verify_app(args, ctx) {
    if (typeof args.abap_source !== 'string' || !args.abap_source.trim()) {
      return toolError('pass file (the path of the class file) or abap_source (the full source of the class)');
    }
    if ((args.class_name === undefined || args.class_name === null || args.class_name === '') && typeof args.abap_source === 'string') {
      args = { ...args, class_name: classNameFromSource(args.abap_source) || '' };
    }
    /* Composed out of the single tools' handlers, so a stage answers
     * exactly what its tool answers and there is one implementation of
     * each. A stage's tool error is the stage's failure; the loop stops
     * there, and everything before it stays in the report. */
    // start parameters wrong: refused now, not after a deploy and a build
    startParams(args.params);
    const stages = {};
    const result = (label, r) => {
      const text = r.content && r.content.find((c) => c.type === 'text');
      let parsed;
      try {
        parsed = text ? JSON.parse(text.text) : null;
      } catch {
        parsed = text ? { text: text.text } : null;
      }
      stages[label] = { ok: !r.isError, ...(parsed && typeof parsed === 'object' ? parsed : { text: parsed }) };
      return !r.isError;
    };
    /* A stage that failed makes the CALL an error: the report used to come
     * back with isError false and `ok: false` inside, so a client (or an
     * agent) that goes by the protocol's flag saw a green verify_app. */
    /* each stage is fitted alone; together they are fitted again
     * (lib/budget.mjs fitVerifyStages) */
    const done = (stoppedAt, extra) => ({
      ...text({ ok: !stoppedAt, ...(stoppedAt ? { stoppedAt } : {}), ...readFrom(ctx), stages: fitVerifyStages(stages), ...(extra || {}) }),
      ...(stoppedAt ? { isError: true } : {}),
    });
    // 1. validate - skipped, not failed, without a linter checkout
    if (missingSiblingMessage('linter')) {
      stages.validate = { skipped: missingSiblingMessage('linter') };
    } else {
      const v = await stage('validate_view', { abap_source: args.abap_source, file: args.file, render: args.render, project_dir: args.project_dir, explain: true }, ctx);
      const vok = result('validate', v);
      if (!vok || stages.validate.ok === false) return done('validate');
    }
    // 2. deploy (+ lint)
    const d = await stage('deploy_app', { class_name: args.class_name, abap_source: args.abap_source, testclasses: args.testclasses, description: args.description }, ctx);
    if (!result('deploy', d) || (stages.deploy.lint && stages.deploy.lint.ok === false)) return done('deploy');
    // 3. build
    const b = await stage('build_backend', { mode: 'auto' }, ctx);
    if (!result('build', b)) return done('build');
    // 4. unit, when there are tests
    if (typeof args.testclasses === 'string' && args.testclasses.trim()) {
      const u = await stage('run_unit_tests', { class_name: args.class_name }, ctx);
      if (!result('unit', u) || stages.unit.ok === false) return done('unit');
    } else {
      stages.unit = { skipped: 'no testclasses given' };
    }
    // 5. flows - the recorded walks through this app (lib/flow.mjs), found above its file
    stages.flows = await kept(ctx.signal, () => flowStage(ctx.sourceFile && ctx.sourceFile.path, [args.class_name], ctx.signal));
    if (stages.flows.ok === false) return done('flows');
    // 6. boot
    if (args.boot === false) {
      stages.boot = { skipped: 'boot: false' };
      return done(null);
    }
    const r = await stage('run_app', { class_name: args.class_name, timeout_ms: args.timeout_ms, params: args.params, ui5: args.ui5, a11y: args.a11y }, ctx);
    const rok = result('boot', r);
    const reply = done(rok && stages.boot.ok !== false ? null : 'boot');
    for (const image of (r.content || []).filter((c) => c.type === 'image')) reply.content.push(image);
    return reply;
  },

  async verify_project(args, ctx) {
    /* verify_app for a FOLDER: deploy_folder, the lint with the project's
     * own abaplint.jsonc, build, the unit tests of every class of the
     * folder that has some, the boot of one app - composed out of the
     * single tools' handlers like verify_app, stopping at the first stage
     * that fails. */
    if (typeof args.path !== 'string' || !args.path.trim()) {
      return toolError('path is required: the folder of the project, e.g. its src');
    }
    startParams(args.params);
    // what the folder holds, before anything is written: which app to boot, which classes have tests
    const scan = folderObjects(args.path);
    const appsOf = appClassesOf(scan.objects);
    const tested = scan.objects.filter((o) => o.type === 'clas' && o.files.some((f) => f.name === `${o.name}.clas.testclasses.abap`)).map((o) => o.name);
    let boot = null;
    if (args.boot !== false) {
      if (args.class_name) {
        boot = classNameOf(args.class_name);
        if (!scan.objects.some((o) => o.type === 'clas' && o.name === boot)) {
          return toolError(`${boot} is no class of ${scan.root} - the apps there: ${appsOf.join(', ') || 'none'}`);
        }
      } else if (appsOf.length === 1) {
        boot = appsOf[0];
      } else if (appsOf.length > 1) {
        return toolError(`the folder holds ${appsOf.length} apps (${appsOf.slice(0, 10).join(', ')}) - pass class_name, the one to boot (or boot: false)`);
      }
    }
    const stages = {};
    const result = (label, r) => {
      const t = r.content && r.content.find((c) => c.type === 'text');
      let parsed;
      try {
        parsed = t ? JSON.parse(t.text) : null;
      } catch {
        parsed = t ? { text: t.text } : null;
      }
      stages[label] = { ok: !r.isError, ...(parsed && typeof parsed === 'object' ? parsed : { text: parsed }) };
      return !r.isError;
    };
    const done = (stoppedAt, extra) => ({
      ...text({ ok: !stoppedAt, ...(stoppedAt ? { stoppedAt } : {}), from: scan.root, stages: fitVerifyStages(stages), ...(extra || {}) }),
      ...(stoppedAt ? { isError: true } : {}),
    });
    // 1. deploy
    const d = await stage('deploy_folder', { path: args.path, lint: false }, ctx);
    if (!result('deploy', d)) return done('deploy');
    delete stages.deploy.next;
    const deployed = (stages.deploy.deployed || []).map((x) => {
      const [name, type] = String(x).split('.');
      return { name, type };
    });
    // 2. lint - the project's own config, else the template's (deploy_folder's lint)
    if (args.lint === false) {
      stages.lint = { skipped: 'lint: false' };
    } else if (deployed.length) {
      const project = args.project_dir ? projectLintConfig(args.project_dir) : projectLintConfig(scan.root);
      const report = progressReporter(ctx);
      const lint = await kept(ctx.signal, () => lintApp(deployed[0].name, { signal: ctx.signal, onLine: report, match: objectsMatcher(deployed), projectConfig: project ? project.text : null }));
      if (lint.error && !lint.issues) {
        stages.lint = lint;
        return done('lint');
      }
      if (lint.aborted) return toolError('verify_project cancelled during the lint - the objects were already written to the dev sandbox');
      stages.lint = {
        ...lint,
        config: project ? project.file : 'none in the project - app-template\'s rules, as deploy_folder lints',
        ...(project && project.otherDependencies.length ? { notResolved: `the project's dependencies besides abap2UI5 (${project.otherDependencies.join(', ')}) are not resolved here - deploy their folders too (deploy_folder) when the lint misses their objects` } : {}),
        ...(project && sandbox().kind === 'corpus' ? { note: 'the samples-controls sandbox lints with the corpus\' config, not the project\'s' } : {}),
      };
      if (!lint.ok) {
        const removed = await explainRemoved(lint);
        if (removed) stages.lint.removed = removed;
        return done('lint');
      }
    } else {
      stages.lint = { skipped: 'no ABAP object in the folder' };
    }
    // 3. build
    const b = await stage('build_backend', { mode: 'auto' }, ctx);
    if (!result('build', b)) return done('build');
    // 4. unit - every class of the folder with a test include
    if (tested.length) {
      const u = await stage('run_unit_tests', { class_names: tested }, ctx);
      if (!result('unit', u) || stages.unit.ok === false) return done('unit');
    } else {
      stages.unit = { skipped: 'no class of the folder has a .clas.testclasses.abap' };
    }
    // 5. flows - the recorded walks through the folder's apps (lib/flow.mjs)
    stages.flows = await kept(ctx.signal, () => flowStage(scan.root, scan.objects.filter((o) => o.type === 'clas').map((o) => o.name), ctx.signal));
    if (stages.flows.ok === false) return done('flows');
    // 6. boot
    if (!boot) {
      stages.boot = { skipped: args.boot === false ? 'boot: false' : 'no class of the folder implements z2ui5_if_app' };
      return done(null);
    }
    const r = await stage('run_app', { class_name: boot, timeout_ms: args.timeout_ms, params: args.params, ui5: args.ui5, a11y: args.a11y }, ctx);
    const rok = result('boot', r);
    const reply = done(rok && stages.boot.ok !== false ? null : 'boot');
    for (const image of (r.content || []).filter((c) => c.type === 'image')) reply.content.push(image);
    return reply;
  },
};
