/*
 * handlers-system - the SYSTEM MODE's tools (lib/system.mjs): the app tools
 * against a real SAP system, and the write half behind its second opt-in
 * (lib/system-write.mjs).
 *
 * A surface of its own, not a group of lib/handlers.mjs: its tool names
 * (SYSTEM_TOOLS in lib/system-tools.mjs) overlap the sandbox's app tools, and
 * one server process serves either surface, never both. The handler is made
 * per configuration (createSystemHandler), so a test hands it a config and a
 * fake system instead of environment variables.
 */
import { TOOLS } from './tools.mjs';
import { oneOf, boundedInt, startParams } from './args.mjs';
import { AgentError } from './appclient.mjs';
import { defaultAppFormat, APP_FORMATS } from './adaptive-card.mjs';
import { createSystemHttp, createSystemClient, systemClassName, searchClasses, checkSystem } from './system.mjs';
import { describeWrite, writeDisabledMessage, writeClass, activateClass, runClassUnitTests } from './system-write.mjs';
import { text, toolError, loadUiMetadata, currentUiMetadata, snapshotAnswer } from './handler-helpers.mjs';

/**
 * The handler of one system configuration: `SYSTEM` is lib/system.mjs'
 * systemConfig, `SYSTEM_WRITE` lib/system-write.mjs' writeConfig. The HTTP
 * session and the protocol client are made at the first call and kept.
 */
export function createSystemHandler(SYSTEM, SYSTEM_WRITE) {
  let systemHttp = null;
  let systemClient = null;
  async function systemSide() {
    await loadUiMetadata();
    if (!systemHttp) systemHttp = createSystemHttp(SYSTEM);
    if (!systemClient) systemClient = createSystemClient(SYSTEM, systemHttp, { metadata: currentUiMetadata });
    return { sys: systemHttp, client: systemClient };
  }

  /* The system mode's tools. The app tools answer through snapshotAnswer like
   * the sandbox's (the same snapshot, the same Adaptive Card); a refusal of
   * the configuration or of the breaker comes back before anything is sent. */
  return async function handleSystem(name, args = {}, { signal } = {}) {
    const { sys, client } = await systemSide();
    switch (name) {
      case 'system_status':
        return text({ ...(await checkSystem(SYSTEM, sys)), write: describeWrite(SYSTEM_WRITE) });
      case 'system_write_class':
      case 'system_activate':
      case 'system_unit_tests': {
        /* The opt-in first: without it nothing below runs and nothing is
         * sent. A step's refusal or failure is an error result that still
         * carries what was written until then. */
        if (!SYSTEM_WRITE.enabled) return toolError(writeDisabledMessage(name));
        const step = { system_write_class: writeClass, system_activate: activateClass, system_unit_tests: runClassUnitTests }[name];
        let result;
        try {
          result = await step({
            className: args.class_name,
            source: args.source,
            testclasses: args.testclasses,
            xml: args.xml,
            description: args.description,
            packageName: args.package,
            transport: args.transport,
            overwrite: args.overwrite,
          }, { config: SYSTEM, sys, write: SYSTEM_WRITE, signal });
        } catch (e) {
          if (e instanceof AgentError) return toolError(e.message);
          throw e;
        }
        const answer = text({ ...result, system: sys.host, user: SYSTEM.user });
        return result.ok === false ? { ...answer, isError: true } : answer;
      }
      case 'app_list': {
        const filter = String(args.filter || '').trim();
        let refs;
        try {
          await sys.ready();
          refs = await searchClasses(sys, SYSTEM.endpoint, filter, { user: SYSTEM.user });
        } catch (e) {
          if (e instanceof AgentError) return toolError(e.message);
          throw e;
        }
        return text({
          count: refs.length,
          apps: refs.map((r) => ({ app: r.name, source: 'system', ...(r.description ? { description: r.description } : {}), ...(r.packageName ? { package: r.packageName } : {}) })),
          hint: refs.length
            ? 'app_start { app } starts one and answers with its agent snapshot; the names come from a class-name search, '
              + 'so a class that is no abap2UI5 app is refused by app_start with the backend\'s error'
            : `no class on ${sys.host} matches '${filter || 'Z'}*'`,
        });
      }
      case 'app_start': {
        const cls = systemClassName(args.app);
        const format = oneOf(args.format, { name: 'format', allowed: APP_FORMATS, dflt: defaultAppFormat() });
        const maxRows = boundedInt(args.max_rows, { name: 'max_rows', dflt: 20, min: 0, max: 200 });
        const query = startParams(args.params);
        return snapshotAnswer(async () => {
          await sys.ready();
          return client.start(cls, { values: args.values, maxRows, signal, query });
        }, { format, client });
      }
      case 'app_describe': {
        const maxRows = boundedInt(args.max_rows, { name: 'max_rows', dflt: undefined, min: 0, max: 200 });
        const format = oneOf(args.format, { name: 'format', allowed: APP_FORMATS, dflt: defaultAppFormat() });
        return snapshotAnswer(async () => client.describe(args.session, { maxRows }), { format, client });
      }
      case 'app_act': {
        const maxRows = boundedInt(args.max_rows, { name: 'max_rows', dflt: undefined, min: 0, max: 200 });
        const format = oneOf(args.format, { name: 'format', allowed: APP_FORMATS, dflt: defaultAppFormat() });
        return snapshotAnswer(async () => {
          /* a pending-only act sends nothing, so it needs no logon either */
          if (args.event !== undefined && args.event !== null && args.event !== '') await sys.ready();
          // `row` as given: the client checks it (as the sandbox's app_act does)
          return client.act(args.session, { values: args.values, event: args.event, args: args.args, row: args.row, maxRows, signal });
        }, { format, client });
      }
      default:
        return toolError(`unknown tool: ${name}${TOOLS.some((t) => t.name === name) ? ' - this server runs in system mode (A2UI5_MCP_SYSTEM_URL is set), '
          + 'which serves the app tools against the SAP system only; the sandbox tools are a second registration of the server without that variable' : ''}`);
    }
  }
}
