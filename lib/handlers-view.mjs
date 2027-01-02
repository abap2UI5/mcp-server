/*
 * handlers-view - the cheap half of the loop: the view judged and photographed
 * from SOURCE through the linter, no backend.
 *
 * One method per tool, named as the tool is (the TOOLS array in lib/tools.mjs);
 * lib/handlers.mjs collects every group into the one map the dispatch asks.
 */
import path from 'path';
import fs from 'fs';
import os from 'os';
import { parseSizes, screenshotSource } from './screenshot.mjs';
import { importViewCheck } from './repos.mjs';
import { fixSource } from './fixview.mjs';
import { lintOptionsFor } from './lintopts.mjs';
import { writeSourceFile } from './source-file.mjs';
import { withRenderFallback, renderSkippedNote, warmThenCold, validateHint, bySeverity, xmlProblem, noViewNote } from './validate.mjs';
import { ANSWER_BUDGET, sizeOf, fitFindings, fitRules, IMAGE_BUDGET } from './budget.mjs';
import { getRenderer, dropRenderer, rendererLooksDead, renderPages } from './renderer.mjs';
import {
  text,
  toolError,
  missingSibling,
  progressReporter,
  explainRules,
  flagFixable,
  pngSize,
  MAX_IMAGE_EDGE,
  readFrom,
} from './handler-helpers.mjs';

export const handlers = {
  async validate_view(args, ctx) {
    const miss = missingSibling('linter');
    if (miss) return miss;
    if (!args.abap_source && !args.xml) return toolError('pass file, abap_source or xml');
    const notXml = args.xml ? xmlProblem(args.xml) : null;
    if (notXml) return toolError(notXml);
    /* All through the linter's public surface (its package exports map):
     * checkFiles carries the render pool, the helper-method skip and the
     * render-error waivers; findings/config carry severity and project
     * config semantics. No internal file paths, no re-derived logic. */
    const lib = await importViewCheck('.');
    const { severityOf, severityRank, SEVERITIES } = await importViewCheck('./findings');
    const { opt, configFile, configFrom } = await lintOptionsFor(args, { roots: ctx.roots });

    /* Progress when the client asked for it: the linter's checkFiles emits
     * { phase, done, total } through onProgress. Feature-detected by
     * nothing at all - an older linter spreads options it does not know
     * into its defaults and ignores them, so this costs an old checkout
     * nothing and may not break it. */
    const report = progressReporter(ctx);
    if (report) opt.onProgress = (p) => report(`${p.phase} ${p.done}/${p.total}`);

    const check = async (options) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'a2ui5-validate-'));
      const file = path.join(dir, args.xml ? 'source.view.xml' : 'source.clas.abap');
      try {
        fs.writeFileSync(file, args.xml || args.abap_source);
        const [r] = await lib.checkFiles([file], options);
        return r;
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    };
    /* Warm renderer where the linter supports one (lib/renderer.mjs): the
     * render gate's Chromium cold start dominates this call, and one warm
     * browser serves every call (concurrent ones queue on its page pool).
     * An older linter gets exactly the cold path it always had; a warm
     * browser that died mid-call is dropped and the call retried cold.
     * The pool's size is `renderPages` (A2UI5_MCP_RENDER_PAGES, default 2). */
    const GATE_POOL = { pages: renderPages() };
    const checkWithRender = async () => {
      const renderer = opt.render === false ? null : await getRenderer(GATE_POOL);
      if (!renderer) return check(opt);
      // whatever threw or died, a fresh one next call - and this call cold
      return warmThenCold({
        warm: () => check({ ...opt, renderer }),
        cold: () => check(opt),
        drop: () => dropRenderer(GATE_POOL, renderer),
        looksDead: (r) => rendererLooksDead(r.renderErrors),
      });
    };
    /* A render gate that cannot START (no @abap2ui5/linter-render, a
     * Chromium that will not launch) throws out of the linter; that throw
     * used to be the whole answer and cost the property findings with it.
     * Now the property gate's answer comes back with the reason in the
     * notes (lib/validate.mjs). */
    const { result, renderSkipped } = await withRenderFallback({
      render: opt.render,
      withRender: checkWithRender,
      withoutRender: () => check({ ...opt, render: false }),
    });
    if (renderSkipped) result.notes = [...(result.notes || []), renderSkippedNote(renderSkipped)];
    const noView = noViewNote(result);
    if (noView) result.notes = [...(result.notes || []), noView];

    /* Every finding carries its severity, a ready-made message and (where
     * the gate could place it) line/column. ok follows the linter's failOn
     * threshold (project-configurable, default: errors AND warnings block).
     * A warning here means "not on the UI5 version you target" - and the
     * system the agent targets is the entire point of this gate, so it is
     * not advisory. Only hints are: nothing handling an event is a dead
     * control, unless the roundtrip alone was the intention. */
    const counts = { error: 0, warning: 0, hint: 0 };
    for (const f of result.findings) counts[severityOf(f)]++;
    counts[result.renderSeverity || 'error'] += result.renderErrors.length;
    const failOn = opt.failOn || 'warning';
    const ok = failOn === 'never' || SEVERITIES.slice(severityRank(failOn)).every((s) => counts[s] === 0);
    const explained = await explainRules(result.findings, args.explain === true);
    // additive: fixable: true per finding fix_view can clear (older linter
    // without ./fix: no flag, findings untouched)
    /* the counts stay whole; the findings are listed most severe first,
     * in source order within a severity (bySeverity), as many as fit one
     * answer (lib/budget.mjs fitFindings) - a cut list is the head of it */
    const rank = (f) => severityRank(severityOf(f));
    /* explain: true is a paragraph per rule (~1,000 characters each), and a
     * view that trips a dozen distinct rules carried them ALL - `rules`
     * alone could pass the budget. Capped to half of it, the rules the most
     * severe findings are about kept first (lib/budget.mjs fitRules); the
     * findings then get what is left. */
    const ruleOrder = [...new Set(bySeverity(result.findings, rank).map((f) => f.type).filter(Boolean))];
    const { rules, cut: rulesCut } = explained
      ? fitRules(explained, { budget: Math.floor((ANSWER_BUDGET - 10_000) / 2), order: ruleOrder })
      : { rules: null, cut: 0 };
    const room = Math.max(10_000, ANSWER_BUDGET - 10_000 - sizeOf(rules || {}, 1));
    const fitted = fitFindings(bySeverity(await flagFixable(result.findings), rank), { budget: room, rankOf: rank });
    const findings = fitted.findings;
    return text({
      ok,
      counts,
      findings,
      ...(fitted.cut ? { findingsCut: `${fitted.cut} more finding(s) did not fit one answer - the most severe are listed, counts has them all: fix these and validate again` } : {}),
      ...(rules ? { rules } : {}),
      ...(rulesCut ? { rulesCut: `${rulesCut} more rule explanation(s) left out to fit one answer - the kept ones are for the most severe findings; the rest are on the linter's rules page` } : {}),
      renderErrors: result.renderErrors,
      reconstructedDocs: result.docs.length,
      skippedRender: result.skippedRender ? `view parts in helper methods (${result.helperTokens} calls) — not statically reconstructable` : undefined,
      notes: result.notes,
      ...(renderSkipped ? { renderSkipped } : {}),
      config: configFile || undefined,
      ...(configFrom ? { configFrom } : {}),
      ...readFrom(ctx),
      hint: validateHint(counts, findings),
    });
  },

  async fix_view(args, ctx) {
    const miss = missingSibling('linter');
    if (miss) return miss;
    if (!args.abap_source && !args.xml) return toolError('pass file, abap_source or xml');
    const notXml = args.xml ? xmlProblem(args.xml) : null;
    if (notXml) return toolError(notXml);
    const wantsWrite = args.write === true;
    if (wantsWrite && !(ctx.sourceFile && ctx.sourceFile.path)) {
      return toolError('write: true puts the corrected source back into the file it was read from - pass file with it');
    }
    const lib = await importViewCheck('.');
    /* ./fix is newer than the linter's other exports; a checkout without it
     * gets an actionable sentence and validate_view stays untouched. */
    let fixLib;
    try {
      fixLib = await importViewCheck('./fix');
    } catch {
      return toolError('this linter checkout is too old for fix_view — its package exports no ./fix '
        + '(applyFixes); update it (git pull). validate_view keeps working on this checkout.');
    }
    if (typeof fixLib.applyFixes !== 'function') {
      return toolError('this linter checkout is too old for fix_view — ./fix exports no applyFixes; '
        + 'update it (git pull). validate_view keeps working on this checkout.');
    }
    const { opt, configFile, configFrom } = await lintOptionsFor(args, { forceNoRender: true, roots: ctx.roots });
    const res = await fixSource({
      checkFiles: lib.checkFiles,
      applyFixes: fixLib.applyFixes,
      abapSource: args.abap_source,
      xml: args.xml,
      opt,
    });
    /* `write` puts the corrected source back where `file` read it; the
     * answer then names the file instead of carrying the source */
    const written = wantsWrite && res.applied && typeof res.source === 'string'
      ? writeSourceFile(ctx.sourceFile.path, res.source, { bom: ctx.sourceFile.bom })
      : null;
    /* the corrected source is the answer's point and goes whole; the
     * findings around it get what room is left (lib/budget.mjs) */
    const room = Math.max(10_000, ANSWER_BUDGET - 10_000 - (written ? 0 : sizeOf(res.source || '')));
    const fixedFit = fitFindings(res.fixed, { budget: Math.floor(room / 3) });
    const { severityOf: sevOf, severityRank: sevRank } = await importViewCheck('./findings');
    const rank = (f) => sevRank(sevOf(f));
    const remainingFit = fitFindings(bySeverity(await flagFixable(res.remaining), rank), { budget: room - Math.floor(room / 3), rankOf: rank });
    const remaining = remainingFit.findings;
    return text({
      applied: res.applied,
      fixed: fixedFit.findings,
      ...(fixedFit.cut ? { fixedCut: `${fixedFit.cut} more fix(es) applied - all of them are in \`source\`` } : {}),
      remaining,
      ...(remainingFit.cut ? { remainingCut: `${remainingFit.cut} more remaining finding(s) did not fit one answer - validate_view the corrected source for them` } : {}),
      config: configFile || undefined,
      ...(configFrom ? { configFrom } : {}),
      ...readFrom(ctx),
      ...(written ? { written } : { source: res.source }),
      note: !res.applied
        ? (res.remaining.length
          ? 'no finding carried a mechanical fix — the findings under `remaining` need decisions, not renames'
          : 'nothing to fix: the property gate has no finding for this source')
        : written
          ? `the corrected source was written to ${written}; the remaining findings need decisions a mechanical fix cannot make`
          : 'nothing was written — the corrected source above is yours to place; the remaining findings need decisions a mechanical fix cannot make',
    });
  },

  async screenshot_view(args, ctx) {
    const miss = missingSibling('linter');
    if (miss) return miss;
    if (!args.abap_source && !args.xml) return toolError('pass file, abap_source or xml');
    const notXml = args.xml ? xmlProblem(args.xml) : null;
    if (notXml) return toolError(notXml);
    /* The linter's own `--screenshot` runtime, through the package exports
     * map like every other call into it: same reconstruction the gate
     * clears, same render harness, same theme compilation. Nothing about
     * taking the picture is re-implemented here — this tool writes the
     * source to a file, because that is the shape screenshotFiles takes. */
    const lib = await importViewCheck('.');
    if (typeof lib.screenshotFiles !== 'function') {
      return toolError('this linter checkout has no screenshotFiles export — update it (git pull); '
        + '--screenshot shipped after 0.2.1');
    }
    let sizes;
    try {
      sizes = parseSizes(args.sizes);
    } catch (e) {
      return toolError(String(e.message));
    }
    const reportShot = progressReporter(ctx);
    const doShots = (renderer) => screenshotSource({
      screenshotFiles: lib.screenshotFiles,
      abapSource: args.abap_source,
      xml: args.xml,
      sizes,
      theme: args.theme,
      model: args.model,
      ...(renderer ? { renderer } : {}),
      ...(reportShot ? { onProgress: (p) => reportShot(`${p.phase} ${p.done}/${p.total}`) } : {}),
    });
    /* Warm renderer per THEME (theme and css are baked in at open time —
     * lib/renderer.mjs): the browser launch and UI5 boot cost more than
     * every picture in the call put together. Cold path untouched on an
     * older linter; a dead warm browser is dropped and the call retried
     * cold, so a crashed Chromium costs one relaunch, never a wrong or
     * empty answer. */
    const shotPool = { theme: args.theme || 'sap_horizon', css: true };
    const warmShot = await getRenderer(shotPool);
    let shots;
    if (warmShot) {
      try {
        shots = await doShots(warmShot);
      } catch {
        await dropRenderer(shotPool, warmShot);
        shots = await doShots(null);
      }
      if (shots && rendererLooksDead(shots.flatMap((s) => s.errors || []))) {
        await dropRenderer(shotPool, warmShot);
        shots = await doShots(null);
      }
    } else {
      shots = await doShots(null);
    }

    /* One entry per view per viewport. A class can build more than one
     * document (a view and its popup fragment), and `index`/`kind` are what
     * tell them apart - so the report names them rather than leaving the
     * agent to guess which of three images is the popup. */
    /* The pictures are full-page: one follows the content, not the
     * viewport - 400 Texts were a 1280x7200 image, eight 4096 viewports
     * 20 MB of answer. A picture past what the Claude API takes (8000 px a
     * side) or past the answer's image budget is left out and named. */
    let imageChars = 0;
    const attached = new Set();
    const leftOut = new Map();
    for (const s of shots) {
      if (!s.png) continue;
      const dim = pngSize(s.png);
      const chars = Math.ceil(s.png.length / 3) * 4;
      if (dim && (dim.width > MAX_IMAGE_EDGE || dim.height > MAX_IMAGE_EDGE)) {
        leftOut.set(s, `the picture is ${dim.width}x${dim.height} - more than ${MAX_IMAGE_EDGE} px a side; a shorter view or a smaller size fits`);
      } else if (imageChars + chars > IMAGE_BUDGET) {
        leftOut.set(s, 'left out to keep the answer within its image budget - ask for fewer sizes');
      } else {
        imageChars += chars;
        attached.add(s);
      }
    }
    const report = shots.map((s) => ({
      index: s.index,
      kind: s.kind,
      size: s.size ? `${s.size.width}x${s.size.height}` : undefined,
      photographed: Boolean(s.png),
      ...(s.png && pngSize(s.png) ? { picture: `${pngSize(s.png).width}x${pngSize(s.png).height}` } : {}),
      ...(leftOut.has(s) ? { notAttached: leftOut.get(s) } : {}),
      errors: s.errors && s.errors.length ? s.errors : undefined,
    }));
    const taken = shots.filter((s) => attached.has(s));
    const content = [{
      type: 'text',
      text: JSON.stringify({
        images: taken.length,
        views: report,
        note: taken.length
          ? 'the images below follow `views` in order; render errors do not suppress a picture — '
            + 'the half that rendered is still worth looking at'
          : undefined,
        hint: taken.length ? undefined
          : 'nothing could be photographed — a view built in helper methods is not statically '
            + 'reconstructable (run_app sees it, after a build)',
      }, null, 2),
    }];
    // the image blocks, the way run_app returns its screenshot
    for (const s of taken) content.push({ type: 'image', data: s.png.toString('base64'), mimeType: 'image/png' });
    return { content, isError: !taken.length };
  },
};
