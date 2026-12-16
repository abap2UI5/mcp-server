/*
 * lintopts — the one option set validate_view and fix_view judge a source by.
 *
 * Explicit tool arguments win; the checked project's abap2ui5lint.jsonc
 * fills the rest — an agent must not report (or fix by) findings the
 * project's own CI has deliberately configured away. In lib/ rather than
 * server.mjs so the precedence is TESTABLE (server.mjs connects stdio at
 * module scope and may not be imported by a test).
 *
 * Which project's config applies, in order: the one named (project_dir), the
 * one above the file the source was read from (`file`, when it has one), the
 * client's workspace root (MCP roots, lib/roots.mjs - asked only when no
 * project_dir is given), the one the server was started in, the corpus. It
 * used to be the corpus and only the corpus, which is right for porting
 * samples and wrong for everyone else. The chosen file is reported back as
 * `configFile`, and which of them chose it as `configFrom`.
 *
 * `allow` is the one key with MERGE semantics rather than override: the
 * linter's applyConfig folds the config's allowances into the caller's
 * unconditionally ("a config allowance and a CLI allowance are both meant"),
 * so an explicit allow entry always survives — the project can only allow
 * MORE, never take a caller's allowance away. It is still marked as seen:
 * on the current linter that changes nothing (the allow branch never
 * consults `seen`), and on any linter whose applyConfig lacks that special
 * case it is what keeps the documented "explicit arguments win" true — the
 * sibling is unpinned, and this line is cheaper than the bug.
 */
import { importViewCheck, lintConfigOf, resolveSamplesControls } from './repos.mjs';
import path from 'path';
import { stringArray } from './args.mjs';

/**
 * `{ opt, configFile, configFrom }` for a validate_view/fix_view-shaped
 * `args` (min_ui5, allow, render, project_dir). `forceNoRender` is
 * fix_view's setting: fixes ride on the property gate, so the render pass
 * would cost seconds for findings that never carry one — forced off and
 * marked as decided so no config can switch it back on. `roots` is the
 * server's roots tracker (createRootsTracker); a throw or a null from it
 * falls through to the working directory - roots never fail a call.
 */
export async function lintOptionsFor(args, { forceNoRender = false, roots = null } = {}) {
  /* A version, checked the way the linter's CLI checks --ui5 - and before
   * anything else, so the refusal does not depend on the linter being there.
   * Anything else went through and was compared as if it were one:
   * `min_ui5: "abc"` answered "newer than the abc floor", and a typo such as
   * "1,120" judged against a floor nobody meant instead of saying so. */
  if (args.min_ui5 && !/^\d+\.\d+(\.\d+)?$/.test(args.min_ui5)) {
    throw new Error(`min_ui5 must be a UI5 version like "1.71" or "1.120.0", not '${String(args.min_ui5).slice(0, 40)}'`);
  }
  const { findConfigFrom, loadConfig, applyConfig } = await importViewCheck('./config');
  const opt = { minUi5: '1.71', allow: [], render: !forceNoRender, properties: true };
  const seen = new Set(['properties']);
  if (forceNoRender) seen.add('render');
  if (args.min_ui5) { opt.minUi5 = args.min_ui5; seen.add('minUi5'); }
  /* An array of strings, checked: the schema says so, a client need not. A
   * bare string used to go through as it was - the linter's applyConfig
   * spread it into its CHARACTERS beside a project config (the allowance
   * silently ignored), and without a config the gate failed on
   * `allow.map is not a function`. [] stays "no allowance of the caller's". */
  if (args.allow !== undefined && args.allow !== null) {
    opt.allow = Array.isArray(args.allow) && !args.allow.length
      ? []
      : stringArray(args.allow, { name: 'allow', maxItems: 500, example: '["sap.m.GenericTile.systemInfo"]' });
    seen.add('allow');
  }
  if (!forceNoRender && args.render === false) { opt.render = false; seen.add('render'); }
  let rootDir = null;
  if (!args.project_dir && roots) {
    try {
      rootDir = await roots.projectDir();
    } catch {
      rootDir = null;
    }
  }
  const { file: configFile, from: configFrom } = lintConfigOf(findConfigFrom, {
    projectDir: args.project_dir,
    fileDir: typeof args.file === 'string' && path.isAbsolute(args.file) ? path.dirname(args.file) : null,
    rootDir,
    cwd: process.cwd(),
    corpus: resolveSamplesControls(),
  });
  if (configFile) {
    const cfg = loadConfig(configFile);
    delete cfg.baseline; // baseline is a repo-workflow concern; new source has no baseline entry
    applyConfig(opt, seen, cfg);
  }
  return { opt, configFile, configFrom };
}
