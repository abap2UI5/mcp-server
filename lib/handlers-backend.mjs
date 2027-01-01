/*
 * handlers-backend - the backend: its state, its build, its log, its process,
 * the unit tests on it and the static site built from it.
 *
 * One method per tool, named as the tool is (the TOOLS array in lib/tools.mjs);
 * lib/handlers.mjs collects every group into the one map the dispatch asks.
 */
import path from 'path';
import fs from 'fs';
import { fitUnitResult } from './budget.mjs';
import { blockingDevObjects, blockingSentence, folderObjects } from './deploy.mjs';
import { buildStatic } from './static-build.mjs';
import { building, whileBuilding } from './build.mjs';
import { resolveKey, explicitEnv } from './repos.mjs';
import { oneOf, boundedInt, stringArray, optionalName } from './args.mjs';
import {
  listDevApps,
  buildBackend,
  buildLog,
  backendStatus,
  startBackend,
  stopBackend,
  runUnitTests,
  methodSelector,
  setupStatus,
  backendKind,
  npmModeProblem,
  npmPreferenceProblem,
  classNameOf,
} from './runtime.mjs';
import { toolsetNote } from './toolsets.mjs';
import { text, toolError, missingLocalSibling, missingBackend, progressReporter } from './handler-helpers.mjs';

/* one build_static at a time: it writes the runtime directory's static/ */
let staticBuilding = false;
export const handlers = {
  async setup_status(args, ctx) {
    // reads only: what resolves, what is built, what is missing and why
    const tools = toolsetNote();
    return text({ ...setupStatus(), ...(tools ? { tools } : {}) });
  },

  async build_backend(args, ctx) {
    /* Checked BEFORE the running backend is stopped and before a build is
     * started: an unrecognised mode used to fall through to the auto branch,
     * and a typo therefore cost a full build - tens of minutes - instead of
     * a sentence. */
    const mode = oneOf(args.mode, {
      name: 'mode', allowed: ['auto', 'npm', 'incremental', 'prebuilt', 'transpile', 'full'], dflt: 'auto',
    });
    /* Which checkout a build needs depends on the mode and on the backend
     * in use (lib/runtime.mjs backendKind): the npm backend needs none -
     * auto and incremental build on it whenever no framework checkout is
     * there; the full e2e-build is the corpus' script (and can bootstrap
     * the in-repo .abap2UI5 clone); prebuilt, transpile and incremental work
     * inside the abap2UI5 checkout, and prebuilt and transpile CLONE it when
     * nothing is there and nothing is configured - a set A2UI5_HOME that
     * points nowhere is reported instead. The build reports the rest (a
     * missing prior build, a failed download or install) in its tail. */
    const kind = backendKind();
    const a2 = resolveKey('a2ui5', { local: true });
    const onNpm = mode === 'npm' || ((mode === 'auto' || mode === 'incremental') && kind === 'npm');
    const cloneable = !a2 && !explicitEnv('a2ui5') && (mode === 'prebuilt' || mode === 'transpile' || (mode === 'auto' && kind === 'clone'));
    const needsCorpus = mode === 'full' || (mode === 'auto' && kind === 'missing');
    let miss = null;
    // refused before the running backend is stopped: a build nothing would serve
    const unserved = npmPreferenceProblem({ mode, a2 });
    if (unserved) miss = toolError(unserved);
    else if (needsCorpus) miss = missingLocalSibling('samples-controls');
    else if (onNpm) miss = npmModeProblem(kind) ? toolError(npmModeProblem(kind)) : null;
    else if (!cloneable) miss = missingLocalSibling('abap2UI5');
    if (miss) return miss;
    /* the running backend is stopped once the build really starts: a call
     * the in-flight build of another mode refuses leaves it running */
    const res = await buildBackend({ mode, onLine: progressReporter(ctx), signal: ctx.signal, beforeBuild: stopBackend });
    if (res.joined) return toolError(`build_backend cancelled by the client: ${res.tail}`);
    if (res.aborted) return toolError(`build cancelled by the client (mode ${res.mode || mode}):\n${res.tail}`);
    if (!res.ok) {
      return toolError(`build failed (exit ${res.code}, mode ${res.mode || mode}):\n${res.tail}`
        + blockingSentence(blockingDevObjects(res.tail, listDevApps())));
    }
    return text({
      built: true,
      mode: res.mode,
      ...(res.runtime ? { runtime: `@abap2ui5/node-runtime ${res.runtime}` } : {}),
      /* nothing changed since the last build: nothing was transpiled, the
       * running backend was not stopped, its app sessions still stand */
      ...(res.unchanged ? { unchanged: true } : {}),
      /* an explicit prebuilt/transpile builds the framework alone; auto
       * goes on into the dev apps' incremental build by itself */
      ...(res.devAppsNotBuilt ? { devAppsNotBuilt: res.devAppsNotBuilt } : {}),
      next: res.devAppsNotBuilt
        ? `the deployed dev app(s) ${res.devAppsNotBuilt.join(', ')} are not in this ${res.mode} build - build_backend (mode auto or incremental) transpiles them into it; then run_app { class_name }`
        : res.unchanged
          ? 'nothing changed since the last build - that build still stands and a running backend was left running; run_app { class_name } to boot and screenshot the app'
          : 'run_app { class_name } to boot and screenshot the app',
      tail: res.tail.split('\n').slice(-5).join('\n'),
    });
  },

  async build_log(args, ctx) {
    // no sibling needed: this reads the record the last build left behind
    const log = buildLog({
      tail: boundedInt(args.tail, { name: 'tail', dflt: 100, min: 1, max: 2000 }),
      offset: args.offset === undefined || args.offset === null
        ? undefined
        : boundedInt(args.offset, { name: 'offset', dflt: 0, min: 0, max: Number.MAX_SAFE_INTEGER }),
    });
    if (!log) {
      return toolError('no build log yet — build_backend writes it when it runs (and a log from an '
        + 'earlier server would be read from the screenshot/tmp dir)');
    }
    return text(log);
  },

  async backend(args, ctx) {
    /* An unknown action used to fall through to `status`, so a misspelled
     * `stop` answered with a report that the backend is running - which is
     * true, and not what was asked for. */
    const action = oneOf(args.action, {
      name: 'action', allowed: ['status', 'start', 'stop', 'restart'], dflt: 'status',
    });
    if (action === 'start' || action === 'restart') {
      // status/stop work without any checkout; starting needs the backend
      const miss = missingBackend();
      if (miss) return miss;
    }
    if (action === 'start') return text(await startBackend());
    if (action === 'stop') return text(await stopBackend());
    if (action === 'restart') {
      await stopBackend();
      return text(await startBackend());
    }
    return text(backendStatus());
  },

  async run_unit_tests(args, ctx) {
    /* What a red run asks of the agent: the first failure named when it
     * was a fixture (no test method of that class could run), and on the
     * runner that goes on, where every failure is. */
    const unitHint = (r) => {
      if (!r.failed) return 'the runner failed before or outside a test - the error is what it printed';
      const fixture = r.failed.fixture ? `${r.failed.object}'s test class failed in its ${r.failed.method}, before the test method it prepares ran` : '';
      if (!r.keepGoing) {
        return fixture
          ? `${fixture} - that stops the runner too; fix it, deploy, build, run again`
          : 'the first failing test stops the runner (this runner could not be made to go on); fix it, deploy, build, run again';
      }
      const n = Array.isArray(r.failures) ? r.failures.length : 1;
      return `${fixture ? `${fixture}. ` : ''}${n} failure(s) in all - \`failures\` has each with its error and, where the build has source maps, the \`line\` of the test include it failed on; every other test still ran. Fix them, deploy, build, run again (class_name with method reruns one test)`;
    };
    const miss = missingBackend();
    if (miss) return miss;
    const report = progressReporter(ctx);
    /* null is absent, as for every argument here (an empty list is refused
     * by stringArray); a blank class_name is refused rather than read as
     * "every test" - on a framework checkout that is minutes */
    const everything = 'to run every deployed app\'s tests (on a framework checkout: the whole transpiled tree, which takes minutes)';
    const className = optionalName(args.class_name, { name: 'class_name', absent: everything });
    const classNames = args.class_names === undefined || args.class_names === null ? undefined : stringArray(args.class_names, { name: 'class_names', example: '["zcl_my_app", "zcl_my_other_app"]' });
    /* One test method: of one class (runUnitTests refuses it beside
     * class_names or without a class, by name) */
    const method = args.method === undefined || args.method === null ? null : methodSelector(args.method);
    if (method && !className) return toolError('method runs one test method of one class - pass class_name with it');
    const ran = await runUnitTests({ className, classNames, method: args.method || null, signal: ctx.signal, onLine: report });
    if (ran.aborted || ran.timedOut) return toolError(ran.error);
    /* Past the budget the tests are counted per object (lib/budget.mjs) -
     * measured as text() writes the answer, indented: the compact size it
     * was measured by let a 600-test class through at 68,000 characters. */
    const res = fitUnitResult(ran);
    /* No test line at all is "no test class" only for a run that passed: a
     * class_setup that threw prints none either, and that hint sent an
     * agent to redeploy tests that were there all along. A run counted
     * per object has tests - and no `tests` array to read (it threw). */
    if (method && res.ok && Array.isArray(res.tests) && res.tests.length === 0) {
      return text({
        ...res,
        hint: `no test method ${res.method} in ${res.class}'s test classes in the built backend — check the name (a FOR TESTING method of a local test class), or deploy and build_backend after adding it`,
      });
    }
    if (res.class && res.ok && Array.isArray(res.tests) && res.tests.length === 0) {
      return text({
        ...res,
        hint: `no test class of ${res.class} in the built backend — deploy_app with \`testclasses\`, then build_backend (a deploy after the last build is not in it yet: read_app says so)`,
      });
    }
    return text({
      ...res,
      ...(res.ok ? {} : {
        hint: unitHint(res),
      }),
    });
  },

  async build_static(args, ctx) {
    if (typeof args.path !== 'string' || !args.path.trim()) {
      return toolError('path is required: the project folder to build, e.g. its src');
    }
    if (building) return toolError(whileBuilding('call build_static again', 'both install into and transpile in the same runtime directory'));
    if (staticBuilding) return toolError('a build_static is running - call again once it has finished');
    const scan = folderObjects(args.path);
    const appsOf = scan.objects.filter((o) => o.type === 'clas' && o.files.some((f) => f.name === `${o.name}.clas.abap`
      && /interfaces\s+z2ui5_if_app\b/i.test(fs.readFileSync(f.path, 'utf8')))).map((o) => o.name);
    let start = args.class_name ? classNameOf(args.class_name) : null;
    if (!start) {
      if (appsOf.length !== 1) {
        return toolError(appsOf.length
          ? `the folder holds ${appsOf.length} apps (${appsOf.slice(0, 10).join(', ')}) - pass class_name, the one the page starts`
          : `no class of ${scan.root} implements z2ui5_if_app - a static site needs an app to start`);
      }
      start = appsOf[0];
    }
    if (args.ui5 !== undefined && args.ui5 !== null && !/^\d+\.\d+\.\d+$/.test(String(args.ui5))) {
      return toolError(`ui5 must be a release like 1.136.11, not '${String(args.ui5).slice(0, 40)}'`);
    }
    const selfContained = args.self_contained === true;
    const named = (value, what, shape) => {
      if (value === undefined || value === null) return [];
      if (!Array.isArray(value) || value.length > 30 || value.some((v) => typeof v !== 'string' || !shape.test(v))) {
        throw new Error(`${what} - not ${JSON.stringify(value).slice(0, 80)}`);
      }
      return [...new Set(value)];
    };
    let libs;
    let languages;
    try {
      libs = named(args.libs, 'libs is a list of UI5 library names, e.g. ["sap.ui.table"]', /^sap(\.[a-z][A-Za-z0-9_]*){1,5}$/);
      languages = named(args.languages, 'languages is a list of language codes, e.g. ["en", "de"]', /^[a-z]{2}$/);
    } catch (e) {
      return toolError(e.message);
    }
    if (!selfContained && (libs.length || languages.length)) {
      return toolError('libs and languages name what a self-contained site carries - pass self_contained: true with them');
    }
    const out = args.out ? path.resolve(args.out) : path.join(path.dirname(scan.root), 'site');
    const report = progressReporter(ctx);
    staticBuilding = true;
    let res;
    try {
      res = await buildStatic({
        dir: scan.root, startClass: start, out, ui5: args.ui5 || null, minify: args.minify !== false,
        selfContained, libs, languages: languages.length ? languages : ['en'],
        onLine: report || (() => {}), signal: ctx.signal,
      });
    } finally {
      staticBuilding = false;
    }
    if (!res.ok) return toolError(`build_static stopped at ${res.stage}: ${res.reason}`);
    return text({
      ...res,
      next: `serve ${res.out} with any static server and open it (not as file://: the page fetches its wasm) - e.g. npx --yes http-server ${res.out}; `
        + 'for GitHub Pages commit the folder (its .nojekyll included) to the branch or folder Pages serves. '
        + `The page starts ${res.startClass}; ?app_start=<class> starts another class of the build.`
        + (res.selfContained
          ? ' The site loads nothing from another host: it can be published where a content security policy names no CDN - as a Claude artifact, '
            + 'publish the folder\'s files (index.html, app.js, the wasm, css/ and resources/; not the dot files).'
          : '')
        + (res.changes
          ? ' A copy published before needs only the files under `changes` again (and the removed ones taken away).'
          : ''),
    });
  },
};
