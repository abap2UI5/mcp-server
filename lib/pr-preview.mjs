/*
 * pr-preview - the pure half of the pull-request preview: which changed
 * files are apps, what the untrusted job may hand the trusted one, and the
 * comment the trusted one posts. scripts/pr-preview.mjs is the I/O half,
 * .github/workflows/pr-preview-*.yml run it.
 *
 * THE SPLIT, and why it is two workflows: a pull request from a fork gets a
 * read-only token and no secrets, and `pull_request_target` - which has
 * both - must never build the pull request's code (it would run untrusted
 * ABAP-turned-JavaScript, and its npm scripts, with a write token). So:
 *   1. pr-preview-build (on pull_request, read-only): checks out the base
 *      and the head, deploys, builds and photographs each changed app at
 *      both, writes the playground link, and uploads it all as an artifact
 *      - a manifest and PNGs;
 *   2. pr-preview-comment (on workflow_run, after 1): never checks out or
 *      runs the pull request's code. It reads the artifact as DATA - every
 *      field checked here (checkManifest), every picture checked for being a
 *      PNG of bounded size - confirms through the API that the pull request
 *      it names is the one whose head the run built, pushes the pictures to
 *      a branch of the repository (a comment can only show a picture by
 *      URL), and writes one comment, updated on every push.
 *
 * A playground link carries the class source in its fragment. On a public
 * repository that is what the repository shows anyway; on a private one it
 * puts the source into a comment that may be forwarded, so links are left
 * out there unless the caller says `links: always` - and the comment says
 * which it was (linkPolicy).
 */
import path from 'path';
import { appsAmong } from './app-class.mjs';

export const MARKER = '<!-- abap2ui5-preview -->';
export const MANIFEST_VERSION = 1;
export const MAX_APPS = 10;
export const MAX_PNG_BYTES = 3 * 1024 * 1024;
const CLASS = /^[yz][a-z0-9_]{1,29}$/i; // the customer namespace, as deploy_folder takes it
const PLAYGROUND = /^https:\/\/abap2ui5\.github\.io\/browser-playground\/(\?view=(app|full))?#2[A-Za-z0-9_-]+$/;

/** The app class files among a pull request's changed paths: `*.clas.abap` (not an include), under the paths. Pure. */
export function changedClassFiles(changed, roots = ['src']) {
  const under = (f) => roots.some((r) => {
    const root = r.replace(/\/+$/, '');
    return root === '.' || root === '' || f === root || f.startsWith(`${root}/`);
  });
  return [...new Set(changed.map((f) => String(f).trim().replace(/\\/g, '/')).filter(Boolean))]
    .filter((f) => /\.clas\.abap$/i.test(f) && !/\.clas\.[a-z_]+\.abap$/i.test(f) && under(f))
    .sort();
}

/** The line of a failed build that says why: the first error among its last lines, else the last of them. Pure. */
export function buildReason(tail) {
  const lines = String(tail || '').split('\n').map((l) => l.trim()).filter(Boolean);
  return lines.find((l) => /^(?:.*:\s*)?Error:/.test(l)) || lines[lines.length - 1] || 'no reason given';
}

/**
 * The changed class files that are apps, before or after the change. `sides`
 * are the sources of every class under the paths, one Map (class name to
 * source) per side: an app that inherits z2ui5_if_app from a base class shows
 * only beside that class, which the pull request need not have touched. Pure.
 */
export function changedApps(files, sides) {
  const apps = new Set(sides.flatMap((sources) => appsAmong(sources)));
  return files.filter((f) => apps.has(classOfFile(f)));
}

/** The class name of a class file path. Pure. */
export const classOfFile = (file) => path.basename(String(file)).replace(/\.clas\.abap$/i, '').toLowerCase();

/** Whether the comment carries playground links: 'always', 'never', or 'auto' (public repositories only). Pure. */
export function linkPolicy(setting, isPrivate) {
  const s = String(setting || 'auto').toLowerCase();
  if (s === 'always') return { links: true, note: isPrivate ? 'The links carry the source of the classes in their fragment - this repository is private, and whoever gets a link reads the code.' : null };
  if (s === 'never') return { links: false, note: null };
  return isPrivate
    ? { links: false, note: 'No playground links: a link carries the source of the class, and this repository is private (`links: always` turns them on).' }
    : { links: true, note: null };
}

const isPng = (buf) => Buffer.isBuffer(buf) && buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));

/**
 * The manifest the untrusted job wrote, checked field by field; throws on
 * anything outside the shape. `readPicture(name)` answers the bytes of a
 * picture of the artifact (or null). Answers the manifest with only checked
 * values in it.
 */
export function checkManifest(manifest, readPicture) {
  const m = manifest || {};
  if (m.manifestVersion !== MANIFEST_VERSION) throw new Error(`manifestVersion ${JSON.stringify(m.manifestVersion)}`);
  if (!Number.isInteger(m.pr) || m.pr < 1) throw new Error('pr is no pull request number');
  for (const k of ['headSha', 'baseSha']) if (!/^[0-9a-f]{40}$/.test(String(m[k]))) throw new Error(`${k} is no commit`);
  if (!Array.isArray(m.apps) || m.apps.length > MAX_APPS) throw new Error(`apps: at most ${MAX_APPS}`);
  const apps = m.apps.map((a, i) => {
    if (!CLASS.test(String(a.class))) throw new Error(`apps[${i}].class is no class name`);
    const cls = a.class.toLowerCase();
    if (!/^[A-Za-z0-9_./-]{1,200}\.clas\.abap$/.test(String(a.file)) || a.file.split('/').includes('..')) throw new Error(`apps[${i}].file`);
    const side = (s, which) => {
      if (!s) return null;
      const out = {};
      if (s.picture !== undefined) {
        if (s.picture !== `${cls}-${which}.png`) throw new Error(`apps[${i}].${which}.picture`);
        const png = readPicture(s.picture);
        if (!isPng(png) || png.length > MAX_PNG_BYTES) throw new Error(`apps[${i}].${which}.picture is no PNG under ${MAX_PNG_BYTES} bytes`);
        out.picture = s.picture;
      }
      /* free text of the pull request's own code: what would end the table
       * cell or the code span commentBody sets it in is taken out */
      // eslint-disable-next-line no-control-regex
      if (s.error !== undefined) out.error = String(s.error).replace(/[\u0000-\u001f`<>|]/g, ' ').slice(0, 300);
      if (s.missing === true) out.missing = true;
      return out;
    };
    const link = a.link === undefined || a.link === null ? null : String(a.link);
    if (link !== null && (!PLAYGROUND.test(link) || link.length > 200_000)) throw new Error(`apps[${i}].link is no playground link`);
    return { class: cls, file: a.file, link, before: side(a.before, 'before'), after: side(a.after, 'after') };
  });
  const omitted = m.omitted === undefined ? 0 : m.omitted;
  if (!Number.isInteger(omitted) || omitted < 0 || omitted > 100_000) throw new Error('omitted is no count');
  return { manifestVersion: 1, pr: m.pr, headSha: m.headSha, baseSha: m.baseSha, apps, omitted };
}

/** The comment's markdown. `imageUrl(name)` answers where a picture was put. Pure. */
export function commentBody(manifest, { imageUrl, links, note = null, runUrl = null }) {
  const lines = [MARKER, `### abap2UI5 preview`, '', `Head ${manifest.headSha.slice(0, 7)} against base ${manifest.baseSha.slice(0, 7)}.`];
  if (!manifest.apps.length) lines.push('', 'No app class (implementing `z2ui5_if_app`) changed in this pull request.');
  for (const a of manifest.apps) {
    lines.push('', `#### \`${a.class}\``, `\`${a.file}\``);
    if (links && a.link) {
      lines.push('', a.link.length > 2000
        ? `[Open in the browser playground](${a.link}) (a long link - some clients cut it)`
        : `[Open in the browser playground](${a.link})`);
    }
    /* An error is the pull request's own text in a comment the repository's
     * bot posts: as code it links nowhere and mentions nobody. (checkManifest
     * took out what would end the code span or the table's cell.) */
    const code = (text) => `\`${String(text).trim()}\``;
    const cell = (s, which) => {
      if (!s) return '-';
      if (s.missing) return which === 'before' ? 'new in this pull request' : 'removed';
      // an app that failed has a picture too - of the error dialog, or of a page that looks right
      if (s.picture) return `<img src="${imageUrl(s.picture)}" width="400" alt="${a.class} ${which}">${s.error && s.error.trim() ? `<br>with an error: ${code(s.error)}` : ''}`;
      return `did not boot: ${s.error && s.error.trim() ? code(s.error) : 'no picture'}`;
    };
    lines.push('', '| Before | After |', '| --- | --- |', `| ${cell(a.before, 'before')} | ${cell(a.after, 'after')} |`);
  }
  if (manifest.omitted) lines.push('', `${manifest.omitted} more changed app${manifest.omitted === 1 ? '' : 's'} not shown: a preview takes the first ${MAX_APPS}.`);
  if (note) lines.push('', note);
  lines.push('', `<sub>Built without an SAP system by the abap2UI5 MCP server${runUrl ? ` - [run](${runUrl})` : ''}. The pictures are the start screen of each app.</sub>`);
  return lines.join('\n');
}
