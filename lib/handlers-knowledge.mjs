/*
 * handlers-knowledge - the knowledge tools: what reads a committed document of
 * a sibling checkout (or its mirror) and answers a slice of it.
 *
 * One method per tool, named as the tool is (the TOOLS array in lib/tools.mjs);
 * lib/handlers.mjs collects every group into the one map the dispatch asks.
 */
import path from 'path';
import fs from 'fs';
import { searchCapabilities, capabilitySummary, closestCapabilities } from './capabilities.mjs';
import { searchExamples, exampleSummary, catalogueFiles, findExample, closestExamples } from './examples.mjs';
import { searchPitfalls } from './pitfalls.mjs';
import { readGuide, sliceGuide, guideChapters, guideFile, GUIDE_PATH } from './guide.mjs';
import { readApiParsed, searchApi, apiSummary, apiFile, API_PATH, splitByName, closestApi } from './api.mjs';
import { resolveSamplesControls, resolveKey } from './repos.mjs';
import { searchDocs, docsRoot, closestDocs } from './docs.mjs';
import { closestAnswer } from './query.mjs';
import { removedApiEntries, removedInQuery } from './removed-api.mjs';
import { readAddons, findAddon, addonsOverview, addonsSearchAnswer, addonDetail } from './addons.mjs';
import { ANSWER_BUDGET, sizeOf, takeWithin } from './budget.mjs';
import { TOOL_HELP, toolHelp } from './tool-help.mjs';
import { fetchRemoteFile, isRemoteCheckout, resolvedInside } from './remote.mjs';
import { readInside } from './contain.mjs';
import { oneOf, boundedInt, stringArray } from './args.mjs';
import { runScopeOf, scopeOfNote } from './runtime.mjs';
import {
  text,
  toolError,
  missingSibling,
  missingLocalSibling,
  hydrateRepos,
  sourceLines,
  linePage,
  pageWithin,
} from './handler-helpers.mjs';

/* A search for a name that LEFT abap2UI5 - _bind_edit, z2ui5_cl_xml_view, the
 * z2ui5_cl_pop_ classes, what a model remembers best - found nothing and said
 * nothing of why; the replacement is known (lib/removed-api.mjs). Asked on a
 * miss only, and only when the query carries a name: without a docs checkout
 * the list is fetched. Spread LAST, its hint is the one that helps; `{}` when
 * nothing in the query was removed. */
async function removedNames(query) {
  if (!/_/.test(String(query ?? ''))) return {};
  const removed = removedInQuery(await removedApiEntries().catch(() => null), query);
  return removed.length ? {
    removed,
    hint: `${removed.map((r) => r.name).join(', ')} left abap2UI5 - write \`replacement\` instead (where it is empty, \`note\` says where it went), and search for that`,
  } : {};
}

export const handlers = {
  async capabilities(args, ctx) {
    const miss = missingSibling('samples-controls');
    if (miss) return miss;
    if (!args.query && !args.status) {
      const s = capabilitySummary();
      return text({
        summary: s,
        hint: 'pass `query` (keywords) and/or `status` to get the matching entries; statuses: direct, workaround, needs-live-test, not-expressible',
      });
    }
    /* An unknown status used to filter every entry away and answer
     * "0 matches" - which reads as "nothing does that" rather than as
     * "that is not one of the four statuses". */
    const status = oneOf(args.status, {
      name: 'status',
      allowed: ['direct', 'workaround', 'needs-live-test', 'not-expressible'],
    });
    const hits = searchCapabilities({ query: args.query, status });
    if (!hits.length) {
      /* A bare `matches: 0` was read as "abap2UI5 cannot do that" - for a
       * file upload, or any control the map has no reason to mention. */
      const near = args.query ? closestCapabilities({ query: args.query, status }) : null;
      return text({
        matches: 0,
        ...(near ? closestAnswer(near, { what: 'entry', query: args.query }) : {}),
        notANo: 'no entry is not a "no": the map lists the features that need an explanation, and every control of an XML view '
          + 'can be built without one - `examples` finds the sample of a control; what really cannot be built is listed under status: "not-expressible"',
      });
    }
    /* Paged against the answer budget (lib/budget.mjs): a one-letter query
     * matched most of the map, ~61,000 characters. */
    const { taken, notes } = pageWithin(hits, args, '(same query and status)');
    return text({ matches: hits.length, ...notes, entries: taken });
  },

  async examples(args, ctx) {
    /* Not `missingSibling`: one catalogue out of three being absent is not a
     * reason to refuse the other two. What was searched and what was not is
     * reported instead, so a thin answer is never mistaken for "nobody has
     * built this". All three absent IS an error - there is nothing to say. */
    const { found, missing } = catalogueFiles();
    if (!found.length) {
      return toolError(
        'no sample catalogue found — clone at least one of them as a sibling of mcp-server:\n'
        + missing.map((m) => `  ${m.repo}: ${m.why}`).join('\n'),
      );
    }
    const searched = found.map((c) => c.repo + (isRemoteCheckout(c.root) ? ' (GitHub mirror)' : ''));
    const notSearched = missing.map((m) => `${m.repo}: ${m.why}`);
    /* Both filters are checked before anything is read: an unknown repo or
     * area filters every entry away, and the empty result that produces is
     * indistinguishable from "nobody has built this" - the one answer this
     * tool must never give by accident. */
    const repo = oneOf(args.repo, {
      name: 'repo', allowed: ['samples', 'samples-controls', 'samples-stack'],
    });
    const area = oneOf(args.area, {
      name: 'area', allowed: ['samples', 'experimental-or-test'],
    });
    if (!args.query && !area && !repo) {
      return text({
        summary: exampleSummary(),
        hint: 'pass `query` (keywords) to get matching apps; each entry names a class to READ in its repository',
      });
    }
    const limit = boundedInt(args.limit, { name: 'limit', dflt: 20, min: 1, max: 200 });
    const offset = boundedInt(args.offset, { name: 'offset', dflt: 0, min: 0 });
    const all = searchExamples({ query: args.query, area, repo, limit: Number.MAX_SAFE_INTEGER });
    if (!all.length) {
      /* Every term has to match, so one word the catalogues do not use took
       * the other three down with it - and the empty list read as "nobody
       * has built this", under a `next` about "the closest match". */
      const near = args.query ? closestExamples({ query: args.query, area, repo }) : null;
      return text({
        matches: 0,
        ...(near
          ? closestAnswer(near, { what: 'sample', query: args.query })
          : { hint: `no sample ${args.query ? `matches "${args.query}"` : 'is in that repo and area'} - the catalogues are in English: try the UI5 control name (sap.m.Wizard) or the pattern in one or two words ("value help", "file upload")` }),
        ...await removedNames(args.query),
        searched,
        ...(notSearched.length ? { notSearched } : {}),
        entries: [],
      });
    }
    /* Paged against the answer budget too (lib/budget.mjs): 200 entries
     * were ~135 KB, over what a client accepts as one answer. */
    const page = takeWithin(all.slice(offset, offset + limit), ANSWER_BUDGET - 5000, { depth: 2 });
    const nextOffset = offset + page.taken.length;
    /* A generic word matches most of a catalogue through the controls the
     * views build ("button": 424 matches, 135 of them only because the
     * view has a Button) - said, so `matches` is not read as that many
     * samples ABOUT the word. They are ranked after the others. */
    const byBuilds = all.filter((e) => e.builds).length;
    return text({
      matches: all.length,
      ...(offset ? { offset } : {}),
      returned: page.taken.length,
      ...(nextOffset < all.length ? { more: `${all.length - nextOffset} more - call again with offset: ${nextOffset}` } : {}),
      ...(byBuilds ? { foundByBuilds: `${byBuilds} of the ${all.length} matches needed a control their view builds to match (named under \`builds\`) - they come after the ${all.length - byBuilds} that match in the catalogues' own words; a sample that only builds a control is seldom about it` } : {}),
      searched,
      ...(notSearched.length ? { notSearched } : {}),
      repositories: Object.fromEntries(found.map((c) => [c.repo, c.url])),
      next: 'read the `path` of the closest match, in the repository its `repo` names — it is a complete, gated app, not a fragment',
      entries: page.taken,
    });
  },

  async read_example(args, ctx) {
    const KEY_OF = { samples: 'samples', 'samples-controls': 'corpus', 'samples-stack': 'samplesStack' };
    let repo = args.repo;
    let file = args.path;
    if (args.class) {
      await hydrateRepos(['samples', 'corpus', 'samplesStack']);
      const hit = findExample(args.class);
      if (!hit) {
        return toolError(`no sample class '${args.class}' in the catalogues that could be read`
          + ' — `examples` answers with the class names it knows; pass repo + path for a file the catalogues do not list');
      }
      repo = hit.repo;
      file = hit.path;
    }
    repo = oneOf(repo, { name: 'repo', allowed: Object.keys(KEY_OF) });
    if (!repo || !file) return toolError('pass `class` (a sample class name from `examples`), or `repo` and `path`');
    if (typeof file !== 'string' || !/^src\/[A-Za-z0-9_./-]+\.(abap|xml|json|md)$/.test(file) || file.includes('..')) {
      return toolError(`refusing path '${file}' — a sample lives under src/ of its repository (an .abap, .xml, .json or .md file), e.g. src/01/z2ui5_cl_smp_app_493.clas.abap`);
    }
    const key = KEY_OF[repo];
    await hydrateRepos([key]);
    const root = resolveKey(key);
    let at;
    let from;
    if (root && !isRemoteCheckout(root) && fs.existsSync(path.join(root, file))) {
      /* The path passed safeRelPath's string checks, but a checkout is
       * untrusted content - a sample repo can ship src/.../x.clas.abap as a
       * symbolic link to /etc/passwd or out of the tree, and reading through
       * it would hand the client a file the repository does not contain.
       * Refuse when the resolved path leaves the checkout (lib/remote.mjs). */
      if (!resolvedInside(root, path.join(root, file))) {
        return toolError(`refusing ${repo}/${file} — it resolves, through a symbolic link, outside the checkout at ${root}; `
          + 'read_example reads files a repository actually contains');
      }
      at = path.join(root, file);
      from = root;
    } else {
      try {
        at = await fetchRemoteFile(key, file);
        from = 'GitHub (read-only mirror)';
      } catch (e) {
        return toolError(`${repo}/${file} could not be read — ${String(e.message)}`
          + (root ? `; the checkout at ${root} does not have it either (git pull?)` : ''));
      }
    }
    /* Paged by whole lines, like read_app: samples-controls' largest
     * ports answered 84,000 characters, past what a client accepts as
     * one answer - and the agent then read none of it. */
    const { all, eol } = sourceLines(fs.readFileSync(at, 'utf8'));
    const page = linePage(all, args.from_line);
    const paged = page.from > 1 || page.to < all.length;
    const pastEnd = page.pastEnd ? { pastEnd: page.pastEnd } : {};
    return text({
      repo,
      path: file,
      from,
      lines: all.length,
      ...(paged ? { page: { from_line: page.from, to_line: page.to }, ...(page.to < all.length ? { nextPage: { from_line: page.to + 1 } } : {}) } : {}),
      ...pastEnd,
      source: page.page.join('\n') + (eol && page.to === all.length ? '\n' : ''),
      next: 'take the pattern, not the file: an app of your own keeps its own class name, package and events (app_guide chapter 2)',
    });
  },

  async app_guide(args, ctx) {
    // the guide is maintained beside the framework sources, not in the corpus
    const miss = missingSibling('abap2UI5');
    if (miss) return miss;
    const md = readGuide();
    if (md === null) {
      return toolError(`the abap2UI5 checkout has no ${GUIDE_PATH.join('/')} (looked in ${guideFile()}) — `
        + 'update it (git pull); the app-building guide lives there');
    }
    const chapters = guideChapters(md);
    const sections = sliceGuide(md, { section: args.section, query: args.query });
    if (!sections.length) {
      return text({
        matches: 0,
        chapters,
        hint: `nothing in the guide matches ${args.section ? `section '${args.section}'` : ''}`
          + `${args.section && args.query ? ' and ' : ''}${args.query ? `"${args.query}"` : ''}`
          + ' — the chapters are listed above, or call it without arguments to read the whole guide',
      });
    }
    /* Paged by CHAPTER, like pitfalls (lib/budget.mjs): the whole guide was
     * 48,000 characters as written and grows with every chapter upstream -
     * a few more and the default call, the one the description tells an
     * agent to make first, would answer past the client's cap and show
     * nothing. A chapter is never cut. */
    const { taken, notes } = pageWithin(sections, args, '(same section and query)');
    return text({
      source: 'abap2UI5/' + GUIDE_PATH.join('/'),
      about: 'building an app WITH abap2UI5 (for porting a demo-kit sample, call generation_rules)',
      chapters,
      matches: sections.length,
      ...notes,
      sections: taken,
      next: 'write the class, then validate_view + screenshot_view — both answer in seconds, before any build',
    });
  },

  async api_reference(args, ctx) {
    // the client API is an interface in the framework sources
    const miss = missingSibling('abap2UI5');
    if (miss) return miss;
    const api = readApiParsed();
    if (api === null) {
      return toolError(`the abap2UI5 checkout has no ${API_PATH.join('/')} (looked in ${apiFile()}) — `
        + 'update it (git pull); the client API lives there');
    }
    /* the singular names the same filter - `kind: "method"` is what an
     * agent asking for one method types, and a refusal of it was a
     * roundtrip for nothing. Anything else stays strict (lib/args.mjs). */
    const SINGULAR = { method: 'methods', constant: 'constants', type: 'types' };
    const kind = oneOf(Object.hasOwn(SINGULAR, args.kind ?? '') ? SINGULAR[args.kind] : args.kind, {
      name: 'kind', allowed: ['methods', 'constants', 'types', 'all'], dflt: 'all',
    });
    const parsed = api.parsed;
    // empty groups are omitted rather than sent as [], so a narrowed answer
    // is exactly as wide as what it found
    const pick = (r) => ({
      ...(kind !== 'constants' && kind !== 'types' && r.methods.length ? { methods: r.methods } : {}),
      ...(kind !== 'methods' && kind !== 'types' && r.constants.length ? { constants: r.constants } : {}),
      ...(kind !== 'methods' && kind !== 'constants' && r.types.length ? { types: r.types } : {}),
    });
    /* Both lists page the same way, by ENTRY - a method, a constant group,
     * a type, in that order. The compact list ignored offset and limit and
     * answered the whole surface to a call that asked for its second page. */
    const paged = (found, same) => {
      const flat = ['methods', 'constants', 'types'].flatMap((group) => (found[group] || []).map((entry) => ({ group, entry })));
      const { taken, notes } = pageWithin(flat, args, same);
      const groups = {};
      for (const { group, entry } of taken) (groups[group] ||= []).push(entry);
      return { total: flat.length, notes, groups };
    };
    if (!args.query) {
      const { total, notes, groups } = paged(pick(apiSummary(parsed)), '(same kind, no query)');
      return text({
        source: 'abap2UI5/' + API_PATH.join('/'),
        about: 'z2ui5_if_client — the complete API an app may call on `client`',
        entries: total,
        ...notes,
        ...groups,
        hint: 'pass `query` (keywords) for the matching methods/constants/types in full — signature, defaults, documentation',
      });
    }
    const found = pick(searchApi(parsed, args.query));
    const total = (found.methods?.length || 0) + (found.constants?.length || 0) + (found.types?.length || 0);
    if (!total) {
      const removed = await removedNames(args.query);
      const near = removed.removed ? null : closestApi(pick(parsed), args.query);
      return text({
        matches: 0,
        ...(near ? closestAnswer(near, { what: 'entry of z2ui5_if_client', query: args.query }) : {
          hint: `nothing in z2ui5_if_client matches "${args.query}" — call without arguments for the compact list of every method and constant group`,
        }),
        ...removed,
      });
    }
    /* Paged by ENTRY - a method, a constant group, a type, in that order -
     * against the answer budget: "e" matched almost the whole interface,
     * ~75,000 characters. An entry is never cut (a signature belongs with
     * its documentation). */
    /* What the NAME answers comes whole; what only mentions the query in
     * its docs comes as one line each (lib/api.mjs splitByName). */
    const { named, mentioned } = splitByName(found, args.query);
    const { notes, groups } = paged(named, '(same query and kind)');
    return text({
      matches: total,
      ...notes,
      source: 'abap2UI5/' + API_PATH.join('/'),
      ...groups,
      ...(mentioned.length ? {
        mentionedIn: mentioned,
        mentionedHint: 'these only mention the query in their documentation - ask for one by its name for the whole entry',
      } : {}),
    });
  },

  async generation_rules(args, ctx) {
    const miss = missingSibling('samples-controls');
    if (miss) return miss;
    const p = path.join(resolveSamplesControls(), 'scripts', 'generation-prompt.txt');
    // the checkout can be there and the file not: an older revision, a
    // half-finished pull, a rename upstream. Say which file and what to do,
    // the way `pitfalls` does - a raw ENOENT reaches the agent as a stack
    // trace it cannot act on.
    if (!fs.existsSync(p)) {
      return toolError(`the samples-controls checkout has no scripts/generation-prompt.txt (looked in ${p}) — `
        + 'update it (git pull); the rulebook lives there');
    }
    const rules = readInside(resolveSamplesControls(), ['scripts', 'generation-prompt.txt'], 'utf8', 'the samples-controls checkout');
    return text(
      rules +
        '\n\n---\nThis is the PORTING brief. Building an app of your own instead? Call `app_guide`.\n' +
        'More depth: AGENTS.md (conventions, gates), CAPABILITIES.md via the capabilities tool, ' +
        'and https://abap2ui5.github.io/docs/cookbook/index.html for the cookbook.',
    );
  },

  async docs_search(args, ctx) {
    const miss = missingSibling('docs');
    if (miss) return miss;
    // a blank query is no query: it searched for nothing and answered a hint about its terms
    if (!String(args.query ?? '').trim()) return toolError('pass `query` — keywords to search the documentation for, e.g. "value help" or "launchpad"');
    const limit = boundedInt(args.limit, { name: 'limit', dflt: 10, min: 1, max: 50 });
    const offset = boundedInt(args.offset, { name: 'offset', dflt: 0, min: 0 });
    /* Every hit, then the page: `matches` said how many were RETURNED - 10
     * for a query 37 pages answer - so a narrow answer read as the whole
     * site's, and nothing said where the rest was. */
    const all = searchDocs({ query: args.query, limit: Number.MAX_SAFE_INTEGER });
    // the checkout can be there and the tree not: a half-finished pull, a
    // layout change upstream. Name the directory, the way app_guide does.
    if (all === null || !fs.existsSync(docsRoot())) {
      return toolError(`the docs checkout has no docs/ page tree (looked in ${docsRoot()}) — `
        + 'update it (git pull); the site sources live there');
    }
    if (!all.length) {
      const near = closestDocs(args.query);
      return text({
        matches: 0,
        ...(near
          ? closestAnswer(near, { what: 'documentation page', query: args.query })
          : { hint: `no documentation page carries "${args.query}" — the site is in English, and other words may find it; `
            + 'app_guide covers building an app, api_reference the client API' }),
      });
    }
    const entries = all.slice(offset, offset + limit);
    const next = offset + entries.length;
    return text({
      matches: all.length,
      ...(offset ? { offset } : {}),
      returned: entries.length,
      ...(next < all.length ? { more: `${all.length - next} more - call again with offset: ${next} (same query), or add terms` } : {}),
      entries,
      next: 'fetch the `markdown` URL of the best hit for the whole page — or read docs/<path>.md in the checkout',
    });
  },

  async addons(args, ctx) {
    const miss = missingSibling('abap2ui5-addons.github.io');
    if (miss) return miss;
    const catalogue = readAddons();
    // the checkout can be there and the catalogue not what this server reads:
    // a layout change upstream. Named by path, never answered as "no addons".
    if (!catalogue || catalogue.problem) {
      return toolError(`the addons catalogue checkout at ${catalogue && catalogue.root} cannot be read: ${catalogue && catalogue.problem} — update it (git pull)`);
    }
    const source = isRemoteCheckout(catalogue.root) ? 'abap2UI5-addons/abap2ui5-addons.github.io (GitHub mirror)' : catalogue.root;
    const repo = String(args.repo ?? '').trim();
    if (repo) {
      const addon = findAddon(catalogue.addons, repo);
      if (!addon) {
        return toolError(`no addon '${repo.slice(0, 80)}' in the catalogue — it has: ${catalogue.addons.map((a) => a.repo).join(', ')}`);
      }
      return text({ ...addonDetail(catalogue, addon), source });
    }
    const query = String(args.query ?? '').trim();
    if (query) {
      const answer = addonsSearchAnswer(catalogue, query);
      if (!answer.entries) return text({ ...answer, ...await removedNames(query), source });
      const { taken, notes } = pageWithin(answer.entries, args, '(same query)');
      return text({ matches: answer.matches, ...notes, source, entries: taken, next: answer.next });
    }
    /* One line per addon fits one answer many times over today; should the
     * catalogue ever outgrow it, the class lists go first and the answer
     * says so - `repo` and `query` still carry them. */
    const overview = addonsOverview(catalogue);
    if (sizeOf({ ...overview, source }) > ANSWER_BUDGET - 5000) {
      for (const g of overview.groups) g.addons = g.addons.map(({ entryPoints, ...rest }) => rest);
      overview.entryPointsCut = 'the catalogue is past one answer, so the entry points (the classes app code calls) were left out - addons { repo } or { query } carries them';
    }
    return text({ ...overview, source });
  },

  async pitfalls(args, ctx) {
    // the catalogues live in the abap2UI5 checkout, not in the corpus
    const miss = missingSibling('abap2UI5');
    if (miss) return miss;
    const area = oneOf(args.area, { name: 'area', allowed: ['abap', 'view', 'all'], dflt: 'all' });
    const found = searchPitfalls({ area, query: args.query });
    if (!found) {
      return toolError('the abap2UI5 checkout has no .claude/skills/{abap-check,ui5-check}/SKILL.md — '
        + 'update it (git pull); the catalogues live there');
    }
    const total = found.reduce((n, c) => n + c.sections.length, 0);
    if (args.query && !total) {
      return text({
        matches: 0,
        hint: `nothing in ${area === 'all' ? 'either catalogue' : `the ${area} catalogue`} matches "${args.query}" — `
          + 'call it without a query to read the whole thing (it is meant to be read once per task)',
      });
    }
    /* Paged by SECTION (lib/budget.mjs): both catalogues whole are ~120 KB,
     * over what a client accepts as one answer - and a section is the unit
     * that must not be cut (symptom, evidence and fix belong together).
     * `offset` counts sections across the catalogues, in order. */
    const offset = boundedInt(args.offset, { name: 'offset', dflt: 0, min: 0 });
    const flat = found.flatMap((c) => c.sections.map((sec) => ({ area: c.area, sec })));
    // a section sits four levels deep: { catalogues: [ { sections: [ ... ] } ] }
    const page = takeWithin(flat.slice(offset), ANSWER_BUDGET - 5000, { depth: 4 });
    const nextOffset = offset + page.taken.length;
    const catalogues = found
      .map((c) => ({ ...c, sections: page.taken.filter((x) => x.area === c.area).map((x) => x.sec) }))
      .filter((c) => c.sections.length);
    return text({
      matches: total,
      ...(offset ? { offset } : {}),
      returned: page.taken.length,
      ...(nextOffset < total ? { more: `${total - nextOffset} more section(s) - call again with offset: ${nextOffset} (same area and query)` } : {}),
      catalogues,
    });
  },

  async scope_of(args, ctx) {
    const miss = missingLocalSibling('samples-controls');
    if (miss) return miss;
    if (args.entities === undefined || args.entities === null) {
      return toolError('pass at least one entity, e.g. ["sap.m.Wizard"]');
    }
    /* Checked HERE because these entries become spawn argv (lib/args.mjs
     * explains the contract): a bare string passes a length check and then
     * shatters into one argument per character, a number throws inside
     * spawn as a TypeError nobody can act on. */
    const entities = stringArray(args.entities, { name: 'entities' });
    const { code, out } = await runScopeOf(entities, { signal: ctx.signal });
    const note = scopeOfNote(out);
    return text(`${out}\n\n(exit ${code}: 0 = all in scope, 1 = at least one out of scope or unresolved)${note ? `\n\n${note}` : ''}`);
  },

  async tool_help(args, ctx) {
    // the long text lib/tools.mjs keeps out of tools/list (lib/tool-help.mjs)
    const help = toolHelp(args.tool);
    return help ? text(help) : toolError(`unknown tool: ${args.tool} - one of ${Object.keys(TOOL_HELP).join(', ')}`);
  },
};
