/*
 * source-file - `file` instead of `abap_source`.
 *
 * The tools that judge one class took its whole source as an argument. The
 * agent had just written that class to a file, so every validate, lint,
 * screenshot and verify sent the same few hundred lines again - in tokens,
 * and in the time it takes a model to type them - and a class that was edited
 * on disk and pasted from memory was not always the same class. `file` names
 * the file; the source is read here, once, before the tool runs.
 *
 * What a path may name is narrow on purpose, because the argument is a
 * model's: a regular file whose name - the link's and its target's - ends in
 * .abap (or .xml for the tools that take a view), of at most FILE_MAX bytes.
 * The tools answer with findings about the source, never with the source of
 * a file that is not one.
 *
 * A class file brings its test include: beside <name>.clas.abap,
 * <name>.clas.testclasses.abap is read for the tools that take `testclasses`
 * unless the call passes its own - and its local classes and macros
 * (LOCAL_INCLUDES), which are as much a part of the class and which no
 * argument of those tools could carry: without them a correct class that
 * uses a local one linted clean and ended in "Void type: LCL_X" at the boot.
 * An include is held to the same rule as the file (readInclude): a link in a
 * checkout names any file of this machine, and what an include holds travels
 * on - into the sandbox, into a playground link.
 *
 * Pure over the file system. In lib/ so the rules are testable (server.mjs
 * connects stdio at module scope).
 */
import fs from 'fs';
import path from 'path';

/** The tools that take `file`, and what each does with it. */
export const FILE_TOOLS = {
  lint_abap: { testclasses: true },
  deploy_app: { testclasses: true },
  verify_app: { testclasses: true },
  validate_view: { xml: true },
  screenshot_view: { xml: true },
  fix_view: { xml: true },
  // the includes beside the class are the link's own to add (lib/playground-link.mjs)
  playground_link: {},
};

/** The largest source file read: a class is thousands of lines at most. */
export const FILE_MAX = 2_000_000;

/** The includes of a class beside its source and its tests. */
export const LOCAL_INCLUDES = ['locals_def', 'locals_imp', 'macros'];

const BOM = String.fromCharCode(0xFEFF);

const kindOf = (name, spec) => {
  if (/\.abap$/i.test(name)) return 'abap';
  if (spec.xml && /\.xml$/i.test(name)) return 'xml';
  return null;
};

/**
 * The file `file` names: itself when absolute, else the first of `bases` it
 * exists under (the working directory, then the client's workspace root).
 * null when it exists under none. Pure over the file system.
 */
export function resolveSourceFile(file, bases = [process.cwd()]) {
  const candidates = path.isAbsolute(file) ? [file] : bases.filter(Boolean).map((b) => path.resolve(b, file));
  return candidates.find((c) => fs.existsSync(c)) || null;
}

/**
 * The text of an include beside a class file, without its byte order mark:
 * null when there is none (or one past FILE_MAX). Throws for a link to a
 * file that is no .abap source.
 */
export function readInclude(at) {
  if (!fs.existsSync(at)) return null;
  const real = fs.realpathSync(at);
  if (!kindOf(real, {})) throw new Error(`${at} is a link to ${path.basename(real).slice(0, 80)}, which is not a .abap class file`);
  const stat = fs.statSync(real);
  if (!stat.isFile() || stat.size > FILE_MAX) return null;
  const text = fs.readFileSync(real, 'utf8');
  return text.startsWith(BOM) ? text.slice(1) : text;
}

/**
 * `args` with the source `args.file` names read into `abap_source` (or
 * `xml`), `file` replaced by the resolved path, and `testclasses` filled
 * from the include beside a class file. `args` unchanged when it names no
 * file. Throws a sentence for the agent otherwise. `info` (optional object)
 * receives { path, bom, kind, testclassesFrom } - and, for a class that has
 * local includes, { includes: { <include>: source }, includesFrom: [path] }.
 */
export function sourceFromFile(name, args, { bases = [process.cwd()], info = null } = {}) {
  const spec = FILE_TOOLS[name];
  if (!spec || !args || args.file === undefined || args.file === null) return args;
  if (typeof args.file !== 'string' || !args.file.trim()) throw new Error('file must be the path of a source file, e.g. src/zcl_my_app.clas.abap');
  const given = ['abap_source', 'xml'].filter((k) => args[k] !== undefined && args[k] !== null && args[k] !== '');
  if (given.length) throw new Error(`pass file or ${given[0]}, not both - file is read from disk and would be judged instead of what ${given[0]} holds`);
  const accepted = spec.xml ? 'a .abap class file or a .xml view' : 'a .abap class file';
  if (!kindOf(args.file, spec)) throw new Error(`file must name ${accepted}, not '${path.basename(args.file).slice(0, 80)}'`);
  const at = resolveSourceFile(args.file, bases);
  if (!at) {
    const where = path.isAbsolute(args.file) ? '' : ` (looked under ${bases.filter(Boolean).join(' and ')} - pass an absolute path)`;
    throw new Error(`no file ${args.file.slice(0, 200)}${where}`);
  }
  let real;
  let stat;
  try {
    real = fs.realpathSync(at);
    stat = fs.statSync(real);
  } catch (e) {
    throw new Error(`${at} cannot be read: ${String((e && e.message) || e)}`);
  }
  const kind = kindOf(real, spec);
  if (!kind) throw new Error(`${at} is a link to ${path.basename(real).slice(0, 80)}, which is not ${accepted}`);
  if (!stat.isFile()) throw new Error(`${at} is not a file`);
  if (stat.size > FILE_MAX) throw new Error(`${at} is ${stat.size} bytes - more than the ${FILE_MAX} a source file may have`);
  const raw = fs.readFileSync(real, 'utf8');
  const bom = raw.startsWith(BOM);
  const text = bom ? raw.slice(1) : raw;
  if (!text.trim()) throw new Error(`${at} is empty`);
  const out = { ...args, file: real, [kind === 'xml' ? 'xml' : 'abap_source']: text };
  let testclassesFrom = null;
  const m = spec.testclasses && kind === 'abap' ? /^(.*)\.clas\.abap$/i.exec(real) : null;
  // an include of the class: its source without a byte order mark, null when there is none
  const beside = (include) => {
    const at = `${m[1]}.clas.${include}.abap`;
    const source = readInclude(at);
    return source === null ? null : { at, source };
  };
  if (m && (args.testclasses === undefined || args.testclasses === null)) {
    const tests = beside('testclasses');
    if (tests) {
      out.testclasses = tests.source;
      testclassesFrom = tests.at;
    }
  }
  if (info) {
    Object.assign(info, { path: real, bom, kind, testclassesFrom });
    const locals = m ? LOCAL_INCLUDES.map((include) => [include, beside(include)]).filter(([, i]) => i && i.source.trim()) : [];
    if (locals.length) {
      info.includes = Object.fromEntries(locals.map(([include, i]) => [include, i.source]));
      info.includesFrom = locals.map(([, i]) => i.at);
    }
  }
  return out;
}

/**
 * Write the corrected source back to the file it was read from (fix_view
 * `write`): the byte order mark it had kept, the file replaced in one step.
 * Returns the path.
 */
export function writeSourceFile(file, text, { bom = false } = {}) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, (bom ? BOM : '') + text);
  fs.renameSync(tmp, file);
  return file;
}
