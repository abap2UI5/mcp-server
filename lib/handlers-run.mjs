/*
 * handlers-run - the running app in a real browser, and an HTTP handler called
 * on the backend.
 *
 * One method per tool, named as the tool is (the TOOLS array in lib/tools.mjs);
 * lib/handlers.mjs collects every group into the one map the dispatch asks.
 */
import { parseSize } from './screenshot.mjs';
import { parseUi5Choice, resolveRelease } from './ui5-release.mjs';
import { boundedInt, startParams } from './args.mjs';
import { backendBuilt, startBackend, runApp, interactApp, backendKind, backendBaseUrl } from './runtime.mjs';
import { callHandler, icfClassName } from './icf.mjs';
import { text, toolError, missingBackend, missingFromBuild, staleBuildNote, savedTo } from './handler-helpers.mjs';

export const handlers = {
  async run_app(args, ctx) {
    // the backend - a framework checkout or the npm one; samples-controls,
    // when it is there, serves the local @openui5 modules (the CDN otherwise)
    const miss = missingBackend();
    if (miss) return miss;
    /* Bounded: the boot timeout is how long this call holds a browser and a
     * backend open, and a client that sends 0, a string or a day's worth of
     * milliseconds must not decide that. */
    const viewport = parseSize(args.size);
    let choice;
    try {
      choice = parseUi5Choice(args.ui5);
    } catch (e) {
      return toolError(e.message);
    }
    const timeoutMs = boundedInt(args.timeout_ms, { name: 'timeout_ms', dflt: 60000, min: 5000, max: 600000 });
    const absent = missingFromBuild(args.class_name);
    if (absent) return absent;
    const stale = staleBuildNote(args.class_name);
    /* One run per release asked for: "both" is the oldest supported release and the newest, two
     * pictures - what fails to load on the old one is in its errors (lib/ui5-release.mjs). */
    const runs = [];
    for (const which of choice === 'both' ? ['oldest', 'newest'] : [choice]) {
      const resolved = await resolveRelease(which);
      if (resolved.error) return toolError(resolved.error);
      const res = await runApp({
        className: args.class_name,
        timeoutMs,
        signal: ctx.signal,
        query: startParams(args.params),
        viewport,
        release: resolved.release,
        a11y: args.a11y === true,
      });
      runs.push({ which, res });
    }
    const reportOf = ({ which, res }) => ({
      ...(which ? { ui5Asked: which } : {}),
      ...(res.ui5Version ? { ui5Version: res.ui5Version } : {}),
      class: res.class,
      booted: res.booted,
      ok: res.ok && !(res.a11y && res.a11y.ok === false),
      errors: res.errors,
      ...(res.errorsCut ? { errorsCut: res.errorsCut } : {}),
      // UI5 resources that did not load while the app booted (a theme, a library)
      ...(res.ui5 ? { ui5: res.ui5 } : {}),
      ...(res.a11y ? { a11y: res.a11y } : {}),
      screenshot: res.screenshotPath,
      ...(res.screenshotNotSaved ? { screenshotNotSaved: res.screenshotNotSaved } : {}),
      ...(res.screenshotCut ? { screenshotCut: res.screenshotCut } : {}),
    });
    const first = runs[0].res;
    const report = runs.length === 1 ? reportOf(runs[0]) : {
      class: first.class,
      booted: runs.every((r) => r.res.booted),
      ok: runs.every((r) => reportOf(r).ok),
      runs: runs.map(reportOf),
      note: 'the pictures follow `runs` in order. OpenUI5 from the CDN, not a system\'s SAPUI5: SAPUI5-only libraries, the system\'s patch level and theme are not shown',
    };
    Object.assign(report, {
      ...stale,
      ...(viewport ? { size: `${viewport.width}x${viewport.height}` } : {}),
      ...savedTo(args.save_to, first.class, runs.map((r) => ({ path: r.res.screenshotPath, base64: r.res.base64 }))),
    });
    const content = [{ type: 'text', text: JSON.stringify(report, null, 2) }];
    for (const { res } of runs) if (res.base64) content.push({ type: 'image', data: res.base64, mimeType: 'image/png' });
    return { content, isError: !runs.every((r) => r.res.booted) };
  },

  async interact_app(args, ctx) {
    const miss = missingBackend();
    if (miss) return miss;
    const session = args.browser_session;
    if (session && args.class_name) {
      return toolError('give class_name to boot an app, OR browser_session to go on in a kept one - not both');
    }
    if (!session && !args.class_name) {
      return toolError('class_name is required (the app to boot) - or browser_session, the `session` a call with keep_open: true answered');
    }
    if (session && (args.params || args.keep_open === false)) {
      return toolError('a kept browser session goes on as it is: params belong to the boot, and close: true (not keep_open: false) ends it');
    }
    if (!session && args.close) return toolError('close: true ends a kept browser session - pass its browser_session');
    const viewport = parseSize(args.size);
    const absent = session ? null : missingFromBuild(args.class_name);
    if (absent) return absent;
    const stale = session ? {} : staleBuildNote(args.class_name);
    let res;
    try {
      res = await interactApp({
        className: args.class_name,
        actions: session && (args.actions === undefined || args.actions === null) ? undefined : args.actions,
        timeoutMs: boundedInt(args.timeout_ms, { name: 'timeout_ms', dflt: 60000, min: 5000, max: 600000 }),
        actionTimeoutMs: boundedInt(args.action_timeout_ms, { name: 'action_timeout_ms', dflt: 10000, min: 500, max: 120000 }),
        signal: ctx.signal,
        query: startParams(args.params),
        keepOpen: args.keep_open === true,
        session,
        close: args.close === true,
        viewport,
      });
    } catch (e) {
      return toolError(String((e && e.message) || e));
    }
    if (res.closed && !res.actions.length && !res.base64) {
      return text({ closed: res.closed, class: res.class, next: 'the browser session is closed; interact_app with class_name boots the app afresh' });
    }
    const report = {
      class: res.class,
      booted: res.booted,
      ok: res.ok,
      ...stale,
      ...(res.session ? { browser_session: res.session, sessionNote: `kept open: pass browser_session "${res.session}" to go on from this screen, close: true to end it (closed by itself after 15 min idle, and by every backend stop - a build_backend that builds)` } : {}),
      ...(res.closed ? { closed: res.closed } : {}),
      actions: res.actions,
      ...(res.notPerformed ? { notPerformed: res.notPerformed } : {}),
      // what the app handed out (downloads) and what save steps wrote - check them with ordinary tools
      ...(res.files && res.files.length ? { files: res.files } : {}),
      ...(res.shots && res.shots.length ? { shots: res.shots.map((x) => ({ step: x.step, screenshot: x.screenshot, ...(x.screenshotNotSaved ? { screenshotNotSaved: x.screenshotNotSaved } : {}) })) } : {}),
      errors: res.errors,
      ...(res.errorsCut ? { errorsCut: res.errorsCut } : {}),
      // UI5 resources that did not load while the app booted (a theme, a library)
      ...(res.ui5 ? { ui5: res.ui5 } : {}),
      screenshot: res.screenshotPath,
      ...(res.screenshotNotSaved ? { screenshotNotSaved: res.screenshotNotSaved } : {}),
      ...(res.screenshotCut ? { screenshotCut: res.screenshotCut } : {}),
      ...(viewport ? { size: `${viewport.width}x${viewport.height}` } : {}),
      ...savedTo(args.save_to, res.class, [...(res.shots || []).map((x) => ({ path: x.screenshot, base64: x.base64, step: x.step })), { path: res.screenshotPath, base64: res.base64 }]),
      ...(res.booted ? {} : { hint: 'the app did not boot, so no action was performed - run_app shows the boot on its own' }),
    };
    const content = [{ type: 'text', text: JSON.stringify(report, null, 2) }];
    // the pictures of the screenshot steps in step order, then the final one
    for (const x of res.shots || []) content.push({ type: 'image', data: x.base64, mimeType: 'image/png' });
    if (res.base64) content.push({ type: 'image', data: res.base64, mimeType: 'image/png' });
    return { content, isError: !res.booted };
  },

  async call_handler(args, ctx) {
    const miss = missingBackend();
    if (miss) return miss;
    if (backendKind() !== 'npm') {
      return toolError('call_handler needs the npm backend - a framework checkout\'s express host has no /__a2ui5/icf route; unset A2UI5_HOME / A2UI5_MCP_BACKEND to run on @abap2ui5/node-runtime');
    }
    if (!icfClassName(args.class)) return toolError(`class must be an ABAP class name (letters, digits, _; at most 30), not ${JSON.stringify(args.class ?? null)}`);
    if (!backendBuilt()) return toolError('backend not built — deploy the handler class (deploy_app / deploy_folder), then build_backend');
    await startBackend();
    try {
      const answer = await callHandler({
        baseUrl: backendBaseUrl(), className: args.class, method: args.method, path: args.path,
        query: args.query, body: args.body, contentType: args.content_type, signal: ctx.signal,
      });
      return text({
        ...answer,
        ...(answer.status === 404 && /no deployed class/.test(answer.body)
          ? { hint: 'deploy the class (it must implement if_http_extension), then build_backend - a class deployed after the last build is not in the backend yet' }
          : {}),
      });
    } catch (e) {
      return toolError(String((e && e.message) || e));
    }
  },
};
