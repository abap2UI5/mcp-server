/*
 * handlers-app - the running app without a browser: the app_* tools over the
 * abap2UI5 protocol (lib/appclient.mjs), and the recorded flows.
 *
 * One method per tool, named as the tool is (the TOOLS array in lib/tools.mjs);
 * lib/handlers.mjs collects every group into the one map the dispatch asks.
 */
import path from 'path';
import fs from 'fs';
import { writeNoFollow } from './contain.mjs';
import { recordFlow, flowFiles, FLOW_SUFFIX } from './flow.mjs';
import { oneOf, boundedInt, startParams } from './args.mjs';
import { backendBuilt, startBackend, builtAppClasses, classNameOf } from './runtime.mjs';
import { defaultAppFormat, APP_FORMATS } from './adaptive-card.mjs';
import { text, toolError, missingBackend, missingFromBuild, staleBuildNote, agentClient, snapshotAnswer, replayFlows } from './handler-helpers.mjs';

export const handlers = {
  async app_list(args, ctx) {
    const miss = missingBackend();
    if (miss) return miss;
    const apps = builtAppClasses();
    if (!apps) return toolError('backend not built — call build_backend first; app_list reads the transpiled output it makes');
    const want = String(args.filter || '').toUpperCase();
    const hits = want ? apps.filter((a) => a.app.includes(want)) : apps;
    return text({
      count: hits.length,
      apps: hits,
      ...(hits.length ? { hint: 'app_start { app } starts one and answers with its agent snapshot' } : { hint: want ? `no built app class contains '${args.filter}'` : 'nothing built that implements z2ui5_if_app - deploy_app, then build_backend' }),
    });
  },

  async app_start(args, ctx) {
    const miss = missingBackend();
    if (miss) return miss;
    const cls = classNameOf(args.app);
    const format = oneOf(args.format, { name: 'format', allowed: APP_FORMATS, dflt: defaultAppFormat() });
    if (!backendBuilt()) return toolError('backend not built — call build_backend first (then app_start; app_list names what the build carries)');
    const maxRows = boundedInt(args.max_rows, { name: 'max_rows', dflt: 20, min: 0, max: 200 });
    const query = startParams(args.params);
    const absent = missingFromBuild(cls);
    if (absent) return absent;
    const { staleBuild } = staleBuildNote(cls);
    await startBackend();
    const client = await agentClient();
    const answer = await snapshotAnswer(() => client.start(cls, { values: args.values, maxRows, signal: ctx.signal, query }), { format, client });
    // beside the snapshot, not in it: the snapshot is a contract of its own
    if (staleBuild) answer.content.push({ type: 'text', text: staleBuild });
    return answer;
  },

  async app_describe(args, ctx) {
    const maxRows = boundedInt(args.max_rows, { name: 'max_rows', dflt: undefined, min: 0, max: 200 });
    const format = oneOf(args.format, { name: 'format', allowed: APP_FORMATS, dflt: defaultAppFormat() });
    const client = await agentClient();
    return snapshotAnswer(async () => client.describe(args.session, { maxRows }), { format, client });
  },

  async app_act(args, ctx) {
    const maxRows = boundedInt(args.max_rows, { name: 'max_rows', dflt: undefined, min: 0, max: 200 });
    const format = oneOf(args.format, { name: 'format', allowed: APP_FORMATS, dflt: defaultAppFormat() });
    // the client checks `row` (a non-negative integer) - Number() here made
    // "", false and [] row 0 and true row 1
    const client = await agentClient();
    return snapshotAnswer(() => client.act(args.session, {
      values: args.values, event: args.event, args: args.args, row: args.row, maxRows, signal: ctx.signal,
    }), { format, client });
  },

  async flow_record(args, ctx) {
    // a walk through the app, run three times, written down with what stayed the same (lib/flow.mjs)
    if (typeof args.file !== 'string' || !args.file.endsWith(FLOW_SUFFIX)) {
      return toolError(`file is required and ends in ${FLOW_SUFFIX}, e.g. flows/search-and-detail${FLOW_SUFFIX} at the project root - verify_app and verify_project replay the flows folder at or above the class`);
    }
    if (!Array.isArray(args.steps)) return toolError('steps is required: [{ values?, event?, row?, args? }, ...] - what you did with app_act, in order ([] for the start screen alone)');
    const miss = missingBackend();
    if (miss) return miss;
    if (!backendBuilt()) return toolError('backend not built - deploy the app and build_backend first');
    const cls = classNameOf(args.app);
    const query = startParams(args.params);
    const absent = missingFromBuild(cls);
    if (absent) return absent;
    const stale = staleBuildNote(cls);
    await startBackend();
    const client = await agentClient();
    let recorded;
    try {
      recorded = await recordFlow(client, {
        app: cls, name: args.name, params: args.params, query, start: args.values ? { values: args.values } : null,
        steps: args.steps, ignore: Array.isArray(args.ignore) ? args.ignore.map(String) : [],
      }, { signal: ctx.signal });
    } catch (e) {
      return toolError(`the flow did not run through, nothing was written: ${String((e && e.message) || e)}`);
    }
    const file = path.resolve(args.file);
    const replaced = fs.existsSync(file);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeNoFollow(file, `${JSON.stringify(recorded.flow, null, 2)}\n`); // never through a link the project ships
    return text({
      written: file, ...(replaced ? { replaced: true } : {}), app: recorded.flow.app, steps: recorded.flow.steps.length, ...stale,
      ...(recorded.dropped.length ? { notAsserted: recorded.dropped } : {}),
      next: 'commit the file; flow_run replays it, verify_app / verify_project replay the flows folder, abap2ui5-flow in CI. '
        + 'Facts that differ by nature and were not caught by the three runs go into the file\'s "ignore" list.',
    });
  },

  async flow_run(args, ctx) {
    const target = args.file || args.path;
    if (typeof target !== 'string' || !target.trim()) return toolError(`pass file (one *${FLOW_SUFFIX}) or path (a folder of them, e.g. flows)`);
    const at = path.resolve(target);
    let files;
    try {
      files = fs.statSync(at).isDirectory() ? flowFiles(at) : [at];
    } catch {
      return toolError(`${at} does not exist`);
    }
    if (!files.length) return toolError(`no *${FLOW_SUFFIX} in ${at}`);
    const miss = missingBackend();
    if (miss) return miss;
    if (!backendBuilt()) return toolError('backend not built - deploy the app (deploy_app / deploy_folder) and build_backend first');
    const res = await replayFlows(files, { signal: ctx.signal });
    return res.ok ? text(res) : { ...text(res), isError: true };
  },
};
