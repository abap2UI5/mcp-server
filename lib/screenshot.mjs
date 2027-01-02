/*
 * screenshot — photograph the view a source builds, without a system.
 *
 * The cheap half of "let me see it". The linter reconstructs the view from the
 * z2ui5_cl_ui5_view_builder calls, seeds it with a model derived from the
 * class's own TYPES/DATA and renders it in the same headless harness its render
 * gate already uses; `--screenshot` keeps that view standing and photographs it
 * instead of throwing it away. Seconds, no backend, no transpile.
 *
 * This server had no way to reach it. The only way for an agent to SEE anything
 * was `run_app`, which boots the REAL app and therefore needs a full transpile
 * of the framework first - tens of minutes, once, and a rebuild after every
 * edit. So the loop was: write ABAP, get a verdict in seconds, and then either
 * pay a build to look at it or never look at it at all.
 *
 * Nothing about taking the picture is implemented here. This is the file
 * handling the linter's API needs (it takes paths, because that is what the CLI
 * has) and the viewport parsing the MCP argument shape needs.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { writeNoFollow } from './contain.mjs';

/* `390x844` -> { width: 390, height: 844 }. Refused rather than guessed at: a
 * size that silently fell back to the default would produce a picture of the
 * WRONG viewport, which is worse than no picture when the viewport is the
 * question being asked.
 *
 * BOUNDED, because each entry is a browser viewport and a PNG that has to
 * travel back through the protocol: the pattern alone accepted `99999x99999`
 * (a ten-gigapixel full-page screenshot) and any number of viewports at once.
 * Both limits are far above any real device and are refused by name rather
 * than clamped - a picture at a viewport nobody asked for is the failure this
 * whole function exists to prevent. */
const MAX_EDGE = 4096;
const MAX_VIEWPORTS = 8;
/* The two digits the pattern asks for, as a value: `00x10` matched it, and a
 * zero edge is no viewport - Chromium reads a 0 in its device metrics
 * override as "no override" and photographs its default window instead. */
const MIN_EDGE = 10;

export function parseSizes(sizes) {
  if (!sizes || ![sizes].flat().length) return undefined;
  const list = [sizes].flat();
  if (list.length > MAX_VIEWPORTS) {
    throw new Error(`too many sizes (${list.length}) — at most ${MAX_VIEWPORTS} viewports per call`);
  }
  return list.map((s) => {
    const m = /^(\d{2,5})x(\d{2,5})$/.exec(String(s).trim().toLowerCase());
    if (!m) throw new Error(`invalid size '${String(s).slice(0, 80)}' — use WIDTHxHEIGHT, e.g. 390x844`);
    const width = Number(m[1]);
    const height = Number(m[2]);
    if (width > MAX_EDGE || height > MAX_EDGE || width < MIN_EDGE || height < MIN_EDGE) {
      throw new Error(`size '${s}' is out of range — from ${MIN_EDGE}x${MIN_EDGE} to ${MAX_EDGE}x${MAX_EDGE}`);
    }
    return { width, height };
  });
}

/*
 * Photograph one source. `screenshotFiles` is the linter's own export and takes
 * FILES, so the source is written to a temp directory and removed again - the
 * same shape validate_view uses, and for the same reason: an MCP client sends
 * source, never a path into a checkout this server can read.
 *
 * Returns the linter's entries untouched ({ file, index, kind, size, png,
 * errors }) - the caller decides what to say about them.
 */
export async function screenshotSource({ screenshotFiles, abapSource, xml, sizes, theme, model, onProgress, renderer }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'a2ui5-shot-'));
  const file = path.join(dir, xml ? 'source.view.xml' : 'source.clas.abap');
  try {
    fs.writeFileSync(file, xml || abapSource);
    // onProgress is the linter's own callback shape ({ phase, done, total });
    // an older linter ignores options it does not know, so passing it can
    // never break a checkout that predates it
    return await screenshotFiles([file], {
      ...(sizes ? { sizes } : {}),
      ...(theme ? { theme } : {}),
      ...(model ? { model } : {}),
      ...(onProgress ? { onProgress } : {}),
      // an already-open renderer (the warm path, lib/renderer.mjs) - the
      // linter uses it and does not close it; older linters ignore the option
      // and open their own, which is why the caller feature-detects first
      ...(renderer ? { renderer } : {}),
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * One viewport for a tool that boots an app (`size` of run_app and
 * interact_app): "390x844" as { width, height }, null when left out. The
 * same shape and bounds as `sizes`; a list is refused - the app is booted
 * once, in one window.
 */
export function parseSize(size) {
  if (size === undefined || size === null || size === '') return null;
  if (typeof size !== 'string') throw new Error('size is one viewport as WIDTHxHEIGHT, e.g. "390x844"');
  return parseSizes([size])[0];
}

/**
 * `save_to`: the pictures of an answer written into a folder the caller
 * names - the project, a place the person can open - beside the copy in the
 * screenshot dir, which is a temp folder nobody browses. `shots` are
 * { name, base64 }; a name is made of the characters this server gives its
 * own pictures, so nothing but a .png of that name is ever written. The
 * folder is created. Returns the paths written.
 */
export function saveShots(dir, shots) {
  if (typeof dir !== 'string' || !dir.trim()) throw new Error('save_to is a folder for the pictures, e.g. "screenshots"');
  const root = path.resolve(dir);
  const there = fs.statSync(root, { throwIfNoEntry: false });
  if (there && !there.isDirectory()) throw new Error(`save_to names ${root}, which is a file, not a folder`);
  fs.mkdirSync(root, { recursive: true });
  const written = [];
  for (const shot of shots) {
    if (!shot || !shot.base64) continue;
    const name = String(shot.name || '').replace(/[^A-Za-z0-9_.-]/g, '_').replace(/^\.+/, '') || `screenshot-${written.length + 1}`;
    const at = path.join(root, name.endsWith('.png') ? name : `${name}.png`);
    // the folder is usually one of a project, and a project can ship the picture's name as a link
    writeNoFollow(at, Buffer.from(shot.base64, 'base64'));
    written.push(at);
  }
  return written;
}
