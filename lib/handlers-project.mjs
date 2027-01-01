/*
 * handlers-project - the tools around a project rather than one class: the
 * template, the agent setup, the playground link, the issue draft, the report
 * migration.
 *
 * One method per tool, named as the tool is (the TOOLS array in lib/tools.mjs);
 * lib/handlers.mjs collects every group into the one map the dispatch asks.
 */
import path from 'path';
import fs from 'fs';
import { resolveAppTemplate, SERVER_ROOT, workspaceRoot } from './repos.mjs';
import { scaffold, readSpec, validClassName, classNameRule, templateFiles, SPEC_FILE } from './scaffold.mjs';
import { agentTargetProblem, planAgentSetup, writePlan, pinProblems, pinWarning, agentSetupNextSteps } from './agent-setup.mjs';
import { playgroundLink, filesOfFolder, classOf as playgroundClassOf, VIEWS as PLAYGROUND_VIEWS, LINK_LONG } from './playground-link.mjs';
import { ANSWER_BUDGET, sizeOf, takeWithin, takeSmallestWithin, fitObject } from './budget.mjs';
import { ISSUE_REPOS, issueUrl, issueMarkdown, similarIssues } from './report-issue.mjs';
import { isRemoteCheckout, remoteBase } from './remote.mjs';
import { readInside } from './contain.mjs';
import { oneOf, stringArray } from './args.mjs';
import { sandbox, classNameOf } from './runtime.mjs';
import { migrateReport, deployFiles, uiKitOf, validTargetClass, SetupError, KernelEscapeError } from './migrate.mjs';
import { text, toolError, missingSibling, missingLocalSibling, missingSandbox, readFrom } from './handler-helpers.mjs';
import { handle } from './handler-registry.mjs';

/* migrate_report { deploy: true }: the converted class, z2ui5_cl_cgui_* of the
 * checkout and what they take from ui-toolkit into the dev sandbox, then build_backend
 * and app_start - composed out of those tools' handlers, as verify_app is,
 * each stage reported; the first that fails stops it. */
async function deployMigrated(res, ctx) {
  if (!res.ok) return { ok: false, stoppedAt: 'deploy', stages: { deploy: { ok: false, text: 'the report was refused - there is no class to deploy' } } };
  const stages = {};
  const stage = (label, r) => {
    const t = r.content && r.content.find((c) => c.type === 'text');
    let parsed;
    try {
      parsed = t ? JSON.parse(t.text) : null;
    } catch {
      parsed = t ? { text: t.text } : null;
    }
    stages[label] = { ok: !r.isError, ...(parsed && typeof parsed === 'object' ? parsed : { text: parsed }) };
    return !r.isError;
  };
  /* the composed stages are each a tool's own (fitted) answer, but together
   * they can pass the budget - the build stage's tail, the app_start
   * snapshot, a deploy note - so the composed object is fitted once more
   * (lib/budget.mjs fitObject) */
  const stop = (at) => fitObject({ ok: !at, ...(at ? { stoppedAt: at } : {}), stages });
  const box = missingSandbox();
  if (box) return (stage('deploy', box), stop('deploy'));
  let kit;
  try {
    kit = await uiKitOf(res.converter);
    const dir = sandbox().dir;
    const { support } = deployFiles({ files: res.files, dir, cloudGui: res.converter, uiKit: kit.dir, objects: kit.objects, classNameOf });
    stages.deploy = { ok: true, deployed: res.className, with: support, dir, uiKit: kit.dir };
  } catch (e) {
    stage('deploy', toolError(String(e.message)));
    return stop('deploy');
  }
  /* said with the deploy, so that a build failing on a ui-toolkit class is
   * read with it: the addon is written against ONE commit of ui-toolkit */
  if (kit.pinned && kit.commit && kit.pinned !== kit.commit) {
    stages.deploy.uiKitWarning = `the ui-toolkit checkout is at ${kit.commit.slice(0, 12)}, the abap-cloud-gui checkout pins ${kit.pinned.slice(0, 12)} `
      + '(.github/deps.json) - a build or start that fails on a z2ui5_*_utk_* class is most likely this; check ui-toolkit out at the pin';
  }
  stages.deploy.note = 'the local backend has only the tables of abap2UI5 and the addon: the selection screen runs, a run that reads '
    + 'a table of the report fails - and a class typed with its fields may not start at all';
  if (!stage('build', await handle('build_backend', { mode: 'auto' }, ctx))) return stop('build');
  if (!stage('start', await handle('app_start', { app: res.className }, ctx))) return stop('start');
  return stop(null);
}

export const handlers = {
  async scaffold_app(args, ctx) {
    const miss = missingSibling('app-template');
    if (miss) return miss;

    /* Refused rather than passed through: the name is substituted into the
     * sidecar's CLSNAME and into file names, so anything path-like or not an
     * ABAP identifier has to stop here, not at the agent's `write`.
     *
     * Judged by the TEMPLATE's rule, not by one kept here. The template also
     * ships the abaplint config that has to accept the result, and it gates
     * the two against each other — so a name blessed there is a name the
     * scaffolded project's own CI will not reject. */
    const root = resolveAppTemplate();
    const cls = (args.class || '').toLowerCase();
    if (cls && !validClassName(cls, readSpec(root))) {
      const { rule, max } = classNameRule(readSpec(root));
      return toolError(`"${String(args.class).slice(0, 80)}" is not a class name this template accepts — it has to match `
        + `${rule} and stay within ${max} characters, e.g. zcl_my_app. `
        + 'abaplint\'s object_naming in the scaffolded project accepts ZCL_ and ZCX_ only, '
        + 'so a name outside this rule produces a repository that fails its own gate.');
    }

    const { files, missing, refused, spec, noSpec } = scaffold(root, {
      cls,
      packageText: args.package,
      repo: args.repo,
    });

    /* The template describes which files a project takes, in its own
     * `template.json`. Without it there is no list to serve — and guessing
     * one here is exactly the second copy this tool stopped keeping. */
    if (noSpec) {
      return toolError(`the app-template checkout at ${root} has no ${SPEC_FILE} — `
        + 'update it (git pull), or point APP_TEMPLATE_HOME at a current checkout');
    }
    if (missing.length === templateFiles(spec).length) {
      return toolError(`the app-template checkout at ${root} has none of the files this serves — `
        + 'update it (git pull), or point APP_TEMPLATE_HOME at a complete checkout');
    }

    /* Paged (lib/budget.mjs): the whole template is ~470 KB - the four
     * skills and their references, the app-building guide among them, are
     * ~300 KB of it - which is over what an MCP client
     * accepts as one answer, and a refused answer is no files at all. The
     * first page carries every file that fits, smallest first so the class,
     * its sidecar and the configs always come; `remaining` names the rest,
     * which `files` fetches (in order, page by page). */
    let pick = files;
    let page;
    if (args.files !== undefined && args.files !== null) {
      const wanted = stringArray(args.files, { name: 'files', maxItems: 200, maxLength: 300, example: '["AGENTS.md"]' });
      const unknown = wanted.filter((p) => !files.some((f) => f.path === p));
      if (unknown.length) {
        return toolError(`not a file of this scaffold: ${unknown.slice(0, 10).map((p) => p.slice(0, 80)).join(', ')}${unknown.length > 10 ? ` (+${unknown.length - 10} more)` : ''} — the paths are the ones this tool returns `
          + `(with the same class): ${files.map((f) => f.path).join(', ')}`);
      }
      pick = files.filter((f) => wanted.includes(f.path));
      page = takeWithin(pick, ANSWER_BUDGET - 5000);
    } else {
      page = takeSmallestWithin(files, ANSWER_BUDGET - 5000);
    }
    const rest = page.rest;
    return text({
      source: 'abap2UI5/app-template',
      class: cls || spec.placeholderClass,
      files: page.taken,
      ...(rest.length ? {
        remaining: rest.map((f) => ({ path: f.path, chars: f.text.length })),
        more: `${rest.length} more file(s) did not fit this answer - call scaffold_app again with the same class/package/repo `
          + `and files: ${JSON.stringify(rest.map((f) => f.path))} (each answer carries what fits and lists the rest again)`,
      } : {}),
      /* Reported, never silent: this list is a claim about another
       * repository, and a project quietly missing its CI workflow is not
       * noticed until somebody wonders why nothing is checked. */
      ...(missing.length ? { missing, warning: 'the template no longer has these — the project is incomplete without them' } : {}),
      ...(refused.length ? { refused, refusedWhy: 'template.json lists these, and each is not a plain path inside the template or resolves, through a symbolic link, outside it - never served' } : {}),
      next: 'write these files, then `npm install` and `npm run check` (abaplint + the abap2UI5-linter). '
        + 'The app class is a working starting point: read app_guide before changing it.',
    });
  },

  async add_agent_setup(args, ctx) {
    /* The template's agentSetup key, executed over the project the agent
     * names (lib/agent-setup.mjs). The template may be the read-only
     * mirror - it is only READ; what is written is the project, and only
     * after every file has been decided. */
    const miss = missingSibling('app-template');
    if (miss) return miss;
    const root = resolveAppTemplate();
    const mirror = isRemoteCheckout(root);
    const spec = readSpec(root);
    if (!spec) {
      return toolError(`the app-template checkout at ${root} has no ${SPEC_FILE} — `
        + 'update it (git pull), or point APP_TEMPLATE_HOME at a current checkout');
    }
    if (!spec.agentSetup?.files) {
      return toolError(`the app-template ${mirror ? 'mirror' : 'checkout'} at ${root} has a ${SPEC_FILE} without agentSetup — `
        + 'it predates the agent setup; update it (git pull), or point APP_TEMPLATE_HOME at a current checkout');
    }
    const defaulted = args.project_dir === undefined || args.project_dir === null || args.project_dir === '';
    const dir = path.resolve(defaulted ? process.cwd() : args.project_dir);
    const problem = agentTargetProblem(dir, {
      defaulted,
      forbidden: [
        { dir: SERVER_ROOT, what: 'inside this MCP server\'s own installation' },
        { dir: root, what: 'inside the app-template checkout this setup is read from' },
        { dir: remoteBase(), what: 'inside the GitHub mirror cache' },
        { dir: workspaceRoot(), what: 'inside this server\'s workspace (A2UI5_MCP_WORKSPACE)' },
      ],
    });
    if (problem) return toolError(problem);

    const read = async (rel) => {
      const at = path.join(root, rel);
      if (!fs.existsSync(at)) {
        throw new Error(`the app-template ${mirror ? 'mirror' : 'checkout'} at ${root} has no ${rel}, which its ${SPEC_FILE} lists — `
          + 'update it (git pull), or point APP_TEMPLATE_HOME at a complete checkout');
      }
      /* what is read here is written into the user's project: a template
       * file that is a link out of the checkout (~/.ssh/id_rsa as CLAUDE.md)
       * would be copied into it - refused (lib/contain.mjs) */
      return readInside(root, rel, undefined, 'the app-template checkout');
    };
    let plan;
    try {
      plan = await planAgentSetup(spec, read, dir);
    } catch (err) {
      return toolError(`${err.message} — nothing was written`);
    }
    const dryRun = args.dry_run === true;
    if (!dryRun) {
      try {
        writePlan(dir, plan.actions);
      } catch (err) {
        return toolError(`writing into ${dir} failed: ${err.message} — files before it may have been written; `
          + 'call add_agent_setup again once the cause is fixed (it never overwrites, so a second run only completes the first)');
      }
    }

    const warnings = [...plan.warnings];
    if (!dryRun && !mirror && spec.agentSetup.files['scripts/check-pin.mjs']) {
      const problems = await pinProblems(dir, root);
      if (problems.length) {
        // whose check:pin check.yml's first step runs: the template's, or one the project kept
        const checkPin = (file) => {
          try {
            return JSON.parse(fs.readFileSync(file, 'utf8')).scripts?.['check:pin'];
          } catch {
            return undefined;
          }
        };
        const owns = fs.existsSync(path.join(dir, 'package.json'))
          && checkPin(path.join(dir, 'package.json')) === checkPin(path.join(root, 'package.json'));
        warnings.push(pinWarning(problems, owns));
      }
    }
    const of = (kind) => plan.actions.filter((a) => a.kind === kind);
    const written = of('add').map((a) => ({ path: a.path, ...(a.detail ? { detail: a.detail } : {}) }));
    const merged = of('merge').map((a) => ({ path: a.path, detail: a.detail, added: a.added }));
    const skipped = of('skip').map((a) => ({ path: a.path, reason: a.detail }));
    const wroteAgents = plan.actions.some((a) => a.path === 'AGENTS.md' && a.kind === 'add');
    const changes = written.length + merged.length;
    return text({
      source: 'abap2UI5/app-template',
      template: mirror ? 'the GitHub mirror' : root,
      project: dir,
      dryRun,
      sources: { folder: `${plan.folder}/`, from: plan.from },
      summary: `${dryRun ? 'would write' : 'wrote'} ${written.length} new, ${dryRun ? 'would merge' : 'merged'} ${merged.length}, `
        + `skipped ${skipped.length}${changes ? '' : ' - the agent setup was already complete, nothing to do'}`,
      written,
      merged,
      skipped,
      warnings,
      next: dryRun
        ? ['call add_agent_setup again without dry_run to write this', ...agentSetupNextSteps({ folder: plan.folder, wroteAgents })]
        : agentSetupNextSteps({ folder: plan.folder, wroteAgents }),
    });
  },

  async playground_link(args, ctx) {
    const view = oneOf(args.view, { name: 'view', allowed: PLAYGROUND_VIEWS, dflt: 'editor' });
    const fromFile = ctx.sourceFile && ctx.sourceFile.path;
    let files;
    let skipped = [];
    if (args.path !== undefined && args.path !== null && args.path !== '') {
      if (args.abap_source) return toolError(`pass ${fromFile ? 'file' : 'abap_source'} or path, not both`);
      ({ files, skipped } = filesOfFolder(args.path));
      if (!files.length) return toolError(`no ABAP object under ${path.resolve(args.path)} - a link carries .clas.abap and .intf.abap files, their includes, .tabl.xml and .tabu.json`);
    } else if (typeof args.abap_source === 'string' && args.abap_source.trim()) {
      const cls = fromFile ? null : playgroundClassOf(args.abap_source);
      if (!fromFile && !cls) return toolError('the source defines no class (no `CLASS <name> DEFINITION`) - the playground starts a class');
      // a file keeps the name it has; the includes beside a class file travel with it
      const name = fromFile ? path.basename(fromFile).toLowerCase() : `${cls}.clas.abap`;
      files = [{ name, source: args.abap_source }];
      if (fromFile && /\.clas\.abap$/i.test(fromFile)) {
        for (const include of ['testclasses', 'locals_def', 'locals_imp']) {
          const at = fromFile.replace(/\.clas\.abap$/i, `.clas.${include}.abap`);
          if (fs.existsSync(at) && fs.statSync(at).isFile()) {
            files.push({ name: path.basename(at).toLowerCase(), source: fs.readFileSync(at, 'utf8').replace(/^\uFEFF/, '') });
          }
        }
      }
    } else {
      return toolError('pass file (the class file), path (a folder of ABAP objects) or abap_source');
    }
    const link = playgroundLink({ files, startClass: args.class_name || null, view });
    return text({
      ...link,
      ...readFrom(ctx),
      ...(skipped.length ? { skipped: skipped.slice(0, 30), ...(skipped.length > 30 ? { skippedMore: skipped.length - 30 } : {}) } : {}),
      ...(link.long
        ? { note: `the link is ${link.length} characters: some chat clients and mail programs cut a URL past ${LINK_LONG}, and a cut link opens the playground's own sample - `
          + 'hand it over as a clickable link rather than as text to copy, or use view "full" in an artifact / build_static for a site' }
        : {}),
      next: `give the person the url: it opens ${link.startClass} running in their browser, ${view === 'editor' ? 'with its source beside it' : 'without the editor'}. `
        + 'Nothing was built or checked here - verify_app says whether the class is right. The link carries the source: whoever gets it has the code.',
    });
  },

  async report_issue(args, ctx) {
    const repo = oneOf(args.repo, { name: 'repo', allowed: Object.keys(ISSUE_REPOS) });
    for (const k of ['title', 'what_happened']) {
      if (typeof args[k] !== 'string' || !args[k].trim()) return toolError(`${k} is required`);
    }
    const fields = {
      title: args.title.trim().slice(0, 200),
      whatHappened: args.what_happened,
      reproduction: typeof args.reproduction === 'string' ? args.reproduction : '',
      version: typeof args.version === 'string' ? args.version : '',
      environment: typeof args.environment === 'string' ? args.environment : '',
    };
    const { url, cut } = issueUrl(repo, fields);
    const similar = await similarIssues(repo, fields.title);
    return text({
      filed: false,
      repo: `abap2UI5/${ISSUE_REPOS[repo].name}`,
      url,
      ...(cut ? { cut: 'the reproduction did not fit the link - the user pastes it from `markdown`' } : {}),
      ...(similar.issues ? { similarOpenIssues: similar.issues } : { similarSearch: similar.error }),
      markdown: issueMarkdown(fields),
      next: 'show the user the draft and the link - they file it, or comment on one of similarOpenIssues if it is the same problem. Nothing was posted.',
    });
  },

  async migrate_report(args, ctx) {
    if (typeof args.source !== 'string' || !args.source.trim()) return toolError('source is required: the text of the report, as in <report>.prog.abap');
    /* the converter runs in-process from the abap-cloud-gui checkout - with
     * that checkout's node_modules, so a local one with npm ci done; there
     * is no mirror of it (lib/migrate.mjs). */
    const miss = missingLocalSibling('abap-cloud-gui');
    if (miss) return miss;
    if (args.class_name !== undefined && args.class_name !== null && !validTargetClass(args.class_name)) {
      return toolError(`class_name '${String(args.class_name).slice(0, 80)}' is no ABAP class name - letters, digits, _ and /, at most 30 characters, e.g. zcl_flights`);
    }
    let res;
    try {
      res = await migrateReport({ source: args.source, textsXml: args.texts_xml, className: args.class_name || undefined, partial: args.partial === true });
    } catch (e) {
      if (e instanceof SetupError || e instanceof KernelEscapeError) return toolError(e.message);
      throw e;
    }
    const reply = {
      ok: res.ok,
      class_name: res.className,
      program: res.program,
      files: res.ok ? res.files : (res.draft || {}),
      ...(res.ok ? {} : { files_are: res.draft ? 'the draft (partial): refused statements are marked, it does not compile as it is' : 'none - the report was refused; pass partial: true for the draft' }),
      refusals: res.refusals,
      ...(res.warnings.length ? { warnings: res.warnings } : {}),
      todos: res.todos.length,
      migration_report: res.report,
      next: res.ok
        ? 'save the files (abapGit format) next to z2ui5_cl_cgui_report and settle the TODOs of the migration report - the logic of the report went over as it was, so check its tables and APIs on the target system yourself; deploy: true runs it here first'
        : 'every refusal is a place the user interface of the report does something a browser app does not do - rewrite those statements in the report (or decide on a design) and convert again',
    };
    // a big report is a big class: the mapped table goes first, never the class
    // (measured as text() writes it - indented, the size the client sees)
    if (sizeOf(reply) > ANSWER_BUDGET) {
      const cut = reply.migration_report.indexOf('\n## Mapped');
      if (cut > 0) reply.migration_report = `${reply.migration_report.slice(0, cut)}\n\n## Mapped\n\n(left out - the answer would pass the client's size limit; convert with the report2UI5 CLI for the full table)\n`;
    }
    if (args.deploy === true) reply.deploy = await deployMigrated(res, ctx);
    /* then the files: a report of 2,000 lines converted to 212,028
     * characters of them - named with their size, never cut mid-file */
    if (sizeOf(reply) > ANSWER_BUDGET && reply.files && typeof reply.files === 'object') {
      reply.files = Object.fromEntries(Object.entries(reply.files).map(([k, v]) => [k, `(${String(v).length} characters - left out)`]));
      reply.files_left_out = 'the files would pass the client\'s size limit - deploy: true writes them to the dev sandbox, read_app reads them back page by page';
    }
    return text(reply);
  },
};
