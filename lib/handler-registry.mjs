/*
 * handler-registry - the one map of tool name -> handler, and the dispatch
 * over it.
 *
 * A module of its own because a handler can be composed out of others:
 * verify_app runs validate_view, deploy_app, build_backend, run_unit_tests
 * and run_app through handle(), so a stage answers exactly what its tool
 * answers and there is one implementation of each. The group modules
 * (lib/handlers-*.mjs) import handle() from here and never the door
 * (lib/handlers.mjs), which imports them - that would be a cycle through
 * every group.
 *
 * The map is filled by lib/handlers.mjs. Import that file, not this one, to
 * call a handler: a map nobody filled answers "unknown tool" for every name.
 */

/** name -> async (args, ctx) => tool result. Filled by registerHandlers. */
export const HANDLERS = new Map();

/** Add a group's handlers. A name registered twice is a second
 *  implementation of one tool - refused, never the later one silently. */
export function registerHandlers(group) {
  for (const [name, fn] of Object.entries(group)) {
    if (HANDLERS.has(name)) throw new Error(`two handlers for the tool ${name}`);
    if (typeof fn !== 'function') throw new Error(`the handler of ${name} is not a function`);
    HANDLERS.set(name, fn);
  }
}

/**
 * One sandbox tool, called: the tool result its handler answers. `ctx`
 * carries what belongs to the request (the progress token and notification
 * sender, the abort signal, the roots tracker, the source file a `file`
 * argument was read from) - a handler reads nothing else of the server.
 * A throw is the caller's to turn into a tool error (server.mjs does).
 */
export async function handle(name, args = {}, ctx = {}) {
  const fn = HANDLERS.get(name);
  if (!fn) return { content: [{ type: 'text', text: `unknown tool: ${name}` }], isError: true };
  return fn(args, ctx);
}
