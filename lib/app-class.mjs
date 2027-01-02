/*
 * app-class - which ABAP classes are abap2UI5 apps, judged by their sources:
 * deploy_folder, verify_project and build_static (lib/deploy.mjs
 * appClassesOf) and the pull-request preview (lib/pr-preview.mjs) ask here.
 *
 * It imports nothing, and has to stay that way: lib/pr-preview.mjs is also
 * loaded by the preview's comment job, which holds a write token and is kept
 * to code that reads strings.
 */

/** What the source of a global class says about being an app: its superclass,
 *  whether it is abstract, whether one of its INTERFACES statements names
 *  z2ui5_if_app - alone or in a chained list. Comments are taken out first.
 *  Pure. */
export function classFacts(source) {
  const code = String(source || '').replace(/^\*.*$/gm, '').replace(/"[^\n]*$/gm, '');
  const head = (/\bCLASS\s+\S+\s+DEFINITION\b([^.]*)\./i.exec(code) || ['', ''])[1];
  const parent = /\bINHERITING\s+FROM\s+([^\s.]+)/i.exec(head);
  return {
    parent: parent ? parent[1].toLowerCase() : null,
    abstract: /\bABSTRACT\b/i.test(head),
    implements: [...code.matchAll(/(?<=^|\.)[ \t]*INTERFACES\b\s*:?([^.]*)\./gim)].some((m) => /(?:^|[\s,])z2ui5_if_app(?![\w~])/i.test(m[1])),
  };
}

/** The superclasses of `name` among `sources`, nearest first: what an app on a
 *  base class needs beside it to run. Pure. */
export function superclassesOf(sources, name) {
  const out = [];
  for (let at = name; sources.has(at);) {
    at = classFacts(sources.get(at)).parent;
    if (!sources.has(at) || at === name || out.includes(at)) break;
    out.push(at);
  }
  return out;
}

/**
 * The names among `sources` (a Map: lower-case class name to source) that can
 * be started: they implement z2ui5_if_app, themselves or through a superclass
 * among them, and are not abstract. One regular expression for `INTERFACES
 * z2ui5_if_app` used to decide it, which missed a chained `INTERFACES:` and
 * every app built on a base class - and took the abstract base class itself
 * for the app to boot. Pure.
 */
export function appsAmong(sources) {
  const facts = new Map([...sources].map(([name, source]) => [name, classFacts(source)]));
  const isApp = (name) => {
    const seen = new Set();
    for (let at = name; facts.has(at) && !seen.has(at); at = facts.get(at).parent) {
      if (facts.get(at).implements) return true;
      seen.add(at);
    }
    return false;
  };
  return [...facts.keys()].filter((name) => !facts.get(name).abstract && isApp(name));
}
