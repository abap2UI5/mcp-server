/*
 * handlers-deploy - the dev sandbox: what writes a class or a folder into it,
 * lints it, reads it back, removes it, and the rows of its tables.
 *
 * One method per tool, named as the tool is (the TOOLS array in lib/tools.mjs);
 * lib/handlers.mjs collects every group into the one map the dispatch asks.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { explainRemoved } from './removed-api.mjs';
import { classFacts } from './app-class.mjs';
import { classNameFromSource, snapshotClass, restoreClass } from './deploy.mjs';
import { sandboxTurn } from './lint.mjs';
import { writeTestData, ROWS_DEFAULT, ROWS_MAX } from './test-data.mjs';
import { registerBspRoot, bspNames, bspIndex } from './bsp.mjs';
import { boundedInt } from './args.mjs';
import {
  deployApp,
  deployFolder,
  objectsMatcher,
  removeObjects,
  readAppSource,
  listDevApps,
  listDevObjects,
  lintApp,
  backendStatus,
  sandbox,
} from './runtime.mjs';
import { text, toolError, missingSandbox, progressReporter, sourceLines, linePage, readFrom } from './handler-helpers.mjs';

/* The local includes beside the class file, for deployApp - undefined when the
 * source came as text, or from a file (zcl_x.abap) that has none beside it. */
const includesOf = (ctx) => (ctx && ctx.sourceFile && /\.clas\.abap$/i.test(ctx.sourceFile.path || '') ? ctx.sourceFile.includes || {} : undefined);

export const handlers = {
  async deploy_app(args, ctx) {
    const miss = missingSandbox();
    if (miss) return miss;
    if (typeof args.abap_source !== 'string' || !args.abap_source.trim()) {
      return toolError('pass file (the path of the class file) or abap_source (the full source of the class: CLASS ... DEFINITION + IMPLEMENTATION)');
    }
    // the name is in the source: taken from there when it was left out
    if ((args.class_name === undefined || args.class_name === null || args.class_name === '') && typeof args.abap_source === 'string') {
      const inferred = classNameFromSource(args.abap_source);
      if (!inferred) {
        return toolError('class_name is missing and the source defines no class (no `CLASS <name> DEFINITION`) - '
          + 'pass the whole class source, or class_name');
      }
      args = { ...args, class_name: inferred };
    }
    const res = await sandboxTurn(() => deployApp({
      className: args.class_name,
      source: args.abap_source,
      description: args.description,
      testclasses: args.testclasses,
      includes: includesOf(ctx),
    }));
    const reply = { deployed: res.class, file: res.abapPath, ...(res.testclassesPath ? { testclasses: res.testclassesPath } : {}), ...readFrom(ctx) };
    if (args.lint !== false) {
      /* Progress around the lint when the client asked for it: abaplint can
       * take a minute over the whole corpus and prints nothing until its
       * one JSON answer, so the forced start/end marks are the signal that
       * the call is alive; whatever lines it does print stream throttled in
       * between. */
      const report = progressReporter(ctx);
      const home = sandbox().kind;
      if (report) {
        report(`abaplint: linting ${res.class} with ${home === 'corpus' ? 'the corpus config' : 'app-template\'s config'}`
          + (home === 'npm' ? ' (the first lint on the npm backend installs @abap2ui5/node-runtime first)' : ''), true);
      }
      reply.lint = await lintApp(res.class, { signal: ctx.signal, onLine: report });
      if (report) report(`abaplint: finished (${reply.lint.ok ? 'clean' : `${reply.lint.issues.length} finding(s)`})`, true);
      if (reply.lint.aborted) {
        return toolError('deploy_app cancelled during the lint — the class was already written to the '
          + 'dev sandbox; deploy again to lint it, or remove_app to take it back out');
      }
      if (!reply.lint.ok) {
        const removed = await explainRemoved(reply.lint);
        reply.hint = 'fix the lint findings and deploy again; build_backend is only worth running on a clean lint'
          + ` - the class is in the dev sandbox as it is, and every deployed app is built together: a class that does not compile fails build_backend for all of them until it is fixed or taken out (remove_app { class_name: "${res.class}" })`
          + (removed ? ` - ${removed}` : '');
      }
    }
    if (!reply.lint || reply.lint.ok) {
      reply.next = res.testclassesPath
        ? 'run build_backend once, then run_app to see the app and run_unit_tests to run its tests'
        : 'run build_backend once, then run_app to see the app';
    }
    return text(reply);
  },

  async lint_abap(args, ctx) {
    const miss = missingSandbox();
    if (miss) return miss;
    if (typeof args.abap_source !== 'string' || !args.abap_source.trim()) {
      return toolError('pass file (the path of the class file) or abap_source (the full source of the class: CLASS ... DEFINITION + IMPLEMENTATION)');
    }
    const cls = args.class_name || classNameFromSource(args.abap_source);
    if (!cls) {
      return toolError('class_name is missing and the source defines no class (no `CLASS <name> DEFINITION`) - '
        + 'pass the whole class source, or class_name');
    }
    /* The files deploy_app would write go into a directory of this call, and
     * the warm lint reads the sandbox with them in place of the class's own.
     * In the sandbox itself, for the seconds of a cold lint, a build running
     * beside it read them too: it failed on the unfinished class, or on a
     * file the restore had removed between its listing and its read.
     * Only the abaplint CLI needs them on disk there (`onDisk`): put in for
     * the lint and the sandbox put back after it - a class of that name
     * already deployed exactly as it was, a new one gone again. In one turn
     * (sandboxTurn): no other lint or deploy between the write and the restore. */
    const files = { className: cls, source: args.abap_source, testclasses: args.testclasses, includes: includesOf(ctx), app: false };
    const lint = await sandboxTurn(async (turn) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'a2ui5-lint-'));
      try {
        /* over a copy of what the sandbox has of the class: a source that came
         * as text leaves the deployed local includes in place (deployApp) */
        for (const [f, bytes] of Object.entries(snapshotClass(cls))) fs.writeFileSync(path.join(dir, f), bytes);
        const res = deployApp({ ...files, into: dir });
        const onDisk = async (run) => {
          const before = snapshotClass(cls);
          try {
            deployApp(files);
            return await run();
          } finally {
            restoreClass(cls, before);
          }
        };
        return await turn.lint(res.class, { signal: ctx.signal, onLine: progressReporter(ctx), instead: { dir, onDisk } });
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });
    if (lint.aborted) return toolError('lint_abap cancelled during the lint - the sandbox is as it was');
    const reply = { class: cls, ...readFrom(ctx), ok: lint.ok, issues: lint.issues };
    if (!lint.ok) {
      const removed = await explainRemoved(reply);
      // one class is linted beside what the sandbox holds: a superclass of the same project is not there by itself
      const { parent } = classFacts(args.abap_source);
      const orphan = parent && lint.issues.some((i) => /^super class\b.*\bnot found/i.test(i.message) && i.message.toLowerCase().includes(`"${parent}"`));
      reply.hint = 'fix the findings and lint again' + (removed ? ` - ${removed}` : '')
        + (orphan ? ` - the superclass ${parent} is not in the dev sandbox: deploy_folder the folder that holds both (or verify_project), and the lint sees it` : '');
    } else {
      reply.next = classFacts(args.abap_source).implements
        ? 'deploy_app (or verify_app) to build and run it'
        : 'deploy_app takes a class that implements z2ui5_if_app itself: deploy_folder takes this one into the backend, with the app that uses it or the superclass it builds on';
    }
    reply.note = 'nothing was deployed: the dev sandbox is as it was before this call';
    return text(reply);
  },

  async deploy_folder(args, ctx) {
    const miss = missingSandbox();
    if (miss) return miss;
    if (typeof args.path !== 'string' || !args.path.trim()) {
      return toolError('path is required: the folder whose ABAP objects to deploy, e.g. the src of your project');
    }
    const res = await sandboxTurn(() => deployFolder({ dir: args.path }));
    const reply = {
      deployed: res.deployed.map((o) => `${o.name}.${o.type}`),
      apps: res.apps,
      from: res.root,
      into: res.dir,
      ...(res.skipped.length ? { skipped: res.skipped.slice(0, 50), ...(res.skipped.length > 50 ? { skippedMore: res.skipped.length - 50 } : {}) } : {}),
    };
    /* The BSP of the folder - an addon's own controls (lib/bsp.mjs): served
     * from here on at /sap/bc/ui5_ui5/sap/<bsp>/, by run_app's route and by
     * the npm host to any browser (from its next start - build_backend
     * restarts it after a deploy that changed something). */
    if (res.wapa) {
      registerBspRoot(res.root);
      const names = bspNames(bspIndex([res.root]));
      reply.bsp = {
        names,
        files: res.wapa,
        servedAt: names.map((n) => `/sap/bc/ui5_ui5/sap/${n}/`),
        note: 'served as a system serves them: the 255-character padding - and any blank at the end of a line - removed',
      };
      if (backendStatus().running) reply.bsp.restart = 'run_app and interact_app serve them now; the running backend serves them to other browsers from its next start - backend { action: "restart" }, or the restart of the next build_backend that builds something';
    }
    if (!res.deployed.length) {
      reply.next = 'no ABAP object in the folder - its BSP is served from now on; run_app / interact_app an app that uses it';
      return text(reply);
    }
    if (args.lint !== false) {
      const report = progressReporter(ctx);
      if (report) report(`abaplint: linting ${res.deployed.length} object(s)`, true);
      reply.lint = await lintApp(res.deployed[0].name, { signal: ctx.signal, onLine: report, match: objectsMatcher(res.deployed) });
      if (report) report(`abaplint: finished (${reply.lint.ok ? 'clean' : `${reply.lint.issues.length} finding(s)`})`, true);
      if (reply.lint.aborted) {
        return toolError('deploy_folder cancelled during the lint - the objects were already written to the dev sandbox; '
          + 'deploy the folder again to lint them');
      }
      if (!reply.lint.ok) {
        const removed = await explainRemoved(reply.lint);
        reply.hint = 'fix the lint findings and deploy the folder again; build_backend is only worth running on a clean lint'
          + (removed ? ` - ${removed}` : '');
      }
    }
    if (!reply.lint || reply.lint.ok) {
      reply.next = res.apps.length
        ? `run build_backend once, then run_app with one of the apps (${res.apps.slice(0, 5).join(', ')}) and run_unit_tests for the test classes`
        : 'run build_backend once, then run_unit_tests for the test classes - no class of the folder implements z2ui5_if_app';
    }
    return text(reply);
  },

  async read_app(args, ctx) {
    const miss = missingSandbox();
    if (miss) return miss;
    const res = readAppSource(args.class_name);
    if (!res.found) {
      return toolError(`no dev app '${res.class}' in the dev sandbox (looked for ${res.file}) — `
        + 'remove_app without arguments lists the deployed ones');
    }
    /* Paged by whole lines: a class of 1,500 lines (migrate_report
     * deploys them) answered 107,304 characters. Each line is measured
     * as the answer writes it - JSON-escaped, its line break a `\n` - not
     * raw: a class of JSON string templates went out ~35% over. */
    const { all, eol } = sourceLines(res.source);
    const { from, to, page, pastEnd } = linePage(all, args.from_line);
    const paged = from > 1 || to < all.length;
    return text({
      ...res,
      source: page.join('\n') + (eol && to === all.length ? '\n' : ''),
      ...(paged ? { lines: { from, to, total: all.length }, ...(to < all.length ? { next: { from_line: to + 1 } } : {}) } : {}),
      ...(pastEnd ? { pastEnd } : {}),
      ...(res.staleInBackend
        ? { hint: 'deployed after the last build — run_app still boots the older code; run build_backend' }
        : {}),
    });
  },

  async remove_app(args, ctx) {
    const miss = missingSandbox();
    if (miss) return miss;
    if (!args.class_name) {
      const others = listDevObjects();
      return text({ devApps: listDevApps(), ...(others.length ? { otherObjects: others } : {}) });
    }
    const { files, objects } = await sandboxTurn(() => removeObjects(args.class_name));
    return text({
      removed: files,
      ...(files ? { objects } : {}),
      note: files ? 'run build_backend to update the served backend' : 'no such dev app - remove_app without arguments lists what is deployed',
    });
  },

  async test_data(args, ctx) {
    if (typeof args.path !== 'string' || !args.path.trim()) return toolError('path is required: the project folder with the .tabl.xml files, e.g. src');
    const rows = boundedInt(args.rows, { name: 'rows', dflt: ROWS_DEFAULT, min: 1, max: ROWS_MAX });
    const res = writeTestData({ dir: args.path, table: args.table || null, rows, overwrite: args.overwrite === true });
    if (!res.written.length && !res.kept.length) {
      return toolError(`no transparent table under ${res.root}${res.skipped.length ? ` (skipped: ${res.skipped.join(', ')})` : ''} - test_data writes rows for the .tabl.xml of a project`);
    }
    return text({
      ...res,
      next: res.written.length
        ? 'the rows are data/<table>.tabu.json beside the project folder - outside the package abapGit pulls, so nothing of them goes to a system: '
          + 'deploy_folder (or verify_project) carries them into the local backend, which inserts them at every boot; playground_link { path } and build_static take them with the folder'
        : 'every table already has rows - overwrite: true writes new ones',
    });
  },
};
