/* scaffold_app — the files a new abap2UI5 project starts from, named after the
 * app the agent is actually writing.
 *
 * `app_guide` tells an agent how to write the CLASS. That is the half it can
 * do: the guide is self-contained and the class is ABAP. The half it cannot
 * invent is everything around the class — which abaplint release the framework
 * is pinned at and under which key, what `abap2ui5lint.jsonc` has to say for
 * the render gate to run rather than skip, the `.clas.xml` sidecar whose
 * CLSNAME must match the class or the object does not import at all, and the
 * `.abapgit.xml` that decides where abapGit puts any of it.
 *
 * Those live in abap2UI5/app-template, which the ecosystem already calls the
 * place to begin. Served from the checkout rather than embedded, for the same
 * reason nothing else here is embedded: a copy in this repository would be a
 * second answer to "what does a new project look like", and the template moves.
 *
 * Renaming is part of the answer, not a follow-up step. The template's own
 * scripts/rename.mjs exists because the class name lives in the ABAP *and* in
 * the sidecar's CLSNAME, and renaming half of it produces an object that looks
 * right and does not activate.
 *
 * WHICH FILES, AND WHICH NAMES IN THEM, IS NOT DECIDED HERE. The template
 * describes that itself, in `template.json`: the placeholder class, the files
 * a project takes, and the substitutions that make them the agent's. This
 * module is one of three executors of that description — the template's own
 * `npm run rename` is another, the VS Code extension's "New Project from
 * Template" the third. The execution differs (in place, in memory, through the
 * VS Code file API); the description must not.
 */
import fs from 'fs';
import path from 'path';
import { readInside, resolvedInside, OutsideRootError } from './contain.mjs';
import { safeRelPath } from './remote.mjs';
import { ANSWER_BUDGET, sizeOf } from './budget.mjs';

/** The file the template describes itself in. */
export const SPEC_FILE = 'template.json';

/**
 * Read the template's own description of itself out of `root`.
 *
 * Returns null when the checkout does not have it — an older revision, a
 * half-finished pull. Reported by the caller rather than papered over with a
 * copy of the list kept here, which is the duplication this file exists to
 * end.
 */
export function readSpec(root) {
  try {
    return JSON.parse(readInside(root, SPEC_FILE, 'utf8', 'the app-template checkout'));
  } catch (e) {
    if (e instanceof OutsideRootError) throw e; // said as what it is, not as "no template.json"
    return null;
  }
}

/** Every file a project takes from the template, in the template's own order:
 *  the project-independent ones, then the ones that carry a name. */
export function templateFiles(spec) {
  return [...spec.files.shared, ...spec.files.named];
}

/* The class-name rule this repository falls back to when it cannot read the
 * template's own. Kept in step with `substitutions.class.rule` in
 * template.json by a test, because it is a second copy of a rule and this file
 * exists to have only one.
 *
 * It used to read `^[zy]c[lx]_`, which admits `ycl_`/`ycx_` — and the
 * abaplint `object_naming.clas` that has to accept the scaffolded result is
 * `^ZCL_|^ZCX_`. So `scaffold_app` with `ycl_my_app` was accepted here and
 * produced a project that failed its own gate on the first run, which is the
 * one thing a scaffolding step must never do. */
const CLASS_NAME_FALLBACK = '^z(cl|cx)_[a-z0-9_]{1,26}$';
const MAX_LENGTH_FALLBACK = 30;

/**
 * Does `name` look like an ABAP class this template blesses?
 *
 * The rule belongs to the template, like the file list does — pass the spec
 * and it decides. Without one (an older checkout, a pull in flight) the
 * fallback above answers, so a missing template.json degrades to a stricter
 * check rather than to none.
 */
export function validClassName(name, spec = null) {
  const rule = spec?.substitutions?.class?.rule || CLASS_NAME_FALLBACK;
  const max = spec?.substitutions?.class?.maxLength || MAX_LENGTH_FALLBACK;
  return new RegExp(rule).test(name) && name.length <= max;
}

/** What `validClassName` is currently judging by — for the error message, so
 *  it names the rule that actually refused rather than a copy of it. */
export function classNameRule(spec = null) {
  return {
    rule: spec?.substitutions?.class?.rule || CLASS_NAME_FALLBACK,
    max: spec?.substitutions?.class?.maxLength || MAX_LENGTH_FALLBACK,
    fromSpec: Boolean(spec?.substitutions?.class?.rule),
  };
}

/* The substitution kinds template.json can ask for, executed over one file's
 * text. The class name is replaced in BOTH cases because the ABAP source
 * writes it lower case and the sidecar's CLSNAME upper case — that asymmetry
 * is the whole reason the template ships a script instead of an instruction.
 *
 * Exported for the tests. It is pure — spec in, text out, no file system — and
 * it used to be reachable only through `scaffold()`, i.e. only with an
 * app-template checkout beside this repository: all three scaffold tests
 * skipped themselves without one, so on a bare checkout a substitution bug was
 * invisible. A fixture spec exercises it now, and the checkout-dependent tests
 * still prove that the REAL template.json is a spec of this shape. */
export function rename(spec, file, text, { cls, packageText, repo }) {
  const subs = spec.substitutions;
  const old = spec.placeholderClass;
  let out = text;

  if (cls && cls !== old && subs.class.files.includes(file)) {
    out = out.split(old).join(cls).split(old.toUpperCase()).join(cls.toUpperCase());
  }
  /* The two free-text values are written ESCAPED for the format they land in
   * and through replacer FUNCTIONS. They used to be spliced in raw, as a
   * replacement STRING: `R&D <tools>` made the package sidecar unparseable
   * XML, `my"repo` made package.json unparseable JSON, and `$&` in either was
   * expanded by String.replace into the matched text. */
  if (packageText) {
    const value = escapeXml(packageText);
    for (const t of subs.packageText) {
      if (t.file === file) {
        out = out.replace(new RegExp(`<${t.element}>[^<]*</${t.element}>`), () => `<${t.element}>${value}</${t.element}>`);
      }
    }
  }
  if (repo) {
    for (const t of subs.repo) {
      if (t.file !== file) continue;
      out = t.element
        ? out.replace(new RegExp(`<${t.element}>[^<]*</${t.element}>`), () => `<${t.element}>${escapeXml(repo)}</${t.element}>`)
        : out.replace(new RegExp(`"${t.jsonKey}":\\s*"(?:[^"\\\\]|\\\\.)*"`), () => `"${t.jsonKey}": ${JSON.stringify(String(repo))}`);
    }
  }
  return out;
}

/** Text as XML character data / attribute content. Exported for the tests. */
export function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** The file a class ends up in, once it is not called by the template's
 *  placeholder name any more. */
const renamePath = (spec, file, cls) =>
  (cls && cls !== spec.placeholderClass && spec.substitutions.class.renamesPath
    ? file.split(spec.placeholderClass).join(cls)
    : file);

/**
 * Read the template out of `root` and return it as `{ file, path, text }`
 * entries - `file` the template's own name of it, `path` the project's.
 *
 * `noSpec` is set when the checkout has no `template.json` — there is nothing
 * to serve then, and saying so beats guessing at a file list.
 *
 * A file the template's own description lists and the checkout does not have
 * is reported rather than skipped: a silently shorter project is the failure
 * that would not be noticed until the first `npm run check`.
 */
export function scaffold(root, { cls, packageText, repo } = {}) {
  const spec = readSpec(root);
  if (!spec) return { files: [], missing: [], noSpec: true };

  const files = [];
  const missing = [];
  const refused = [];

  for (const file of templateFiles(spec)) {
    /* template.json is checkout content: a listed file that is not a plain
     * path inside the template (`../../.ssh/id_rsa`), or that resolves out of
     * it through a symbolic link, would be served to the agent as a project
     * file - and written into the project by it. Refused, by name. */
    if (safeRelPath(file) !== file) { refused.push(String(file).slice(0, 120)); continue; }
    const at = path.join(root, file);
    if (!fs.existsSync(at)) { missing.push(file); continue; }
    if (!resolvedInside(root, at)) { refused.push(file); continue; }
    files.push({
      file,
      path: renamePath(spec, file, cls),
      text: rename(spec, file, fs.readFileSync(at, 'utf8'), { cls, packageText, repo }),
    });
  }

  return { files, missing, refused, spec };
}

/** What the files of one answer may take together; the rest is the envelope's. */
export const PAGE = ANSWER_BUDGET - 5000;
/** What the first answer is filled to once the files that must be in it are. */
export const FIRST_PAGE = 40_000;

/** A file as the answer carries it. A byte order mark is invisible in a text
 *  an agent copies, and a sidecar without one fails abaplint's xml_bom. */
const asAnswered = ({ path: p, text }) => ({ path: p, ...(text.charCodeAt(0) === 0xFEFF ? { bom: true } : {}), text });

/**
 * One answer's worth of the scaffold: `{ taken, rest, tooLarge }`, all of them
 * entries of `files`.
 *
 * WHY the first page is chosen and not just filled: an agent pays for every
 * character twice, reading it and writing it, and the whole template was 13
 * answers and 570,000 characters. What only this tool can give - the files
 * that carry the project's names - comes first, then the configs of the
 * gates; a template with an `agentSetup` has add_agent_setup write the rest
 * from disk, so of the others only those that one leaves out are added, while
 * they fit FIRST_PAGE. Without that key (an older template) the page is
 * filled, smallest first.
 *
 * `tooLarge`: a file over a whole answer is in none. It used to be sent
 * anyway, and the answer guard cut it mid-sentence - the app-building guide
 * arrived with half its chapters and was written into the project like that.
 */
export function scaffoldPage(files, spec, { first = false } = {}) {
  const size = (f) => sizeOf(asAnswered(f), 2);
  const tooLarge = files.filter((f) => size(f) > PAGE);
  const left = files.filter((f) => !tooLarge.includes(f));
  const taken = [];
  let used = 0;
  const take = (list, limit) => {
    for (const f of list) {
      if (taken.includes(f) || used + size(f) > limit) continue;
      taken.push(f);
      used += size(f);
    }
  };
  if (first) {
    const setup = spec.agentSetup;
    const subs = spec.substitutions;
    const gates = new Set([
      ...(subs.packageText || []).map((t) => t.file),
      ...(subs.repo || []).map((t) => t.file),
      ...(setup?.sourceFolder?.edits || []).map((e) => e.file),
      ...Object.keys(setup?.merge || {}),
    ]);
    take(left.filter((f) => spec.files.named.includes(f.file)), PAGE);
    take(left.filter((f) => gates.has(f.file)), PAGE);
    const others = left.filter((f) => !setup?.files?.[f.file]).sort((a, b) => size(a) - size(b));
    take(others, setup?.files ? FIRST_PAGE : PAGE);
  } else {
    // in order, and up to the first that does not fit: the next call goes on there
    for (const f of left) {
      if (used + size(f) > PAGE) break;
      taken.push(f);
      used += size(f);
    }
  }
  return { taken: taken.map(asAnswered), rest: left.filter((f) => !taken.includes(f)), tooLarge };
}
