/*
 * roots - the client's workspace roots (MCP `roots/list`), asked for one
 * thing: which project's abap2ui5lint.jsonc validate_view and fix_view judge
 * a source by when the call names no project_dir.
 *
 * The working directory used to be the only other guess, and an MCP client
 * starts its servers wherever it likes - the home directory, its own install
 * directory, the repository the user opened first. The agent's findings were
 * then judged by whatever config sat there (or by the corpus fallback), not
 * by the project it was working in. A client that declares the `roots`
 * capability knows that project, so it is asked.
 *
 * Asking never fails a tool call: a client without the capability is not
 * asked at all, and an error or a timeout answers null - the caller then
 * goes on to the working directory, exactly as before roots existed. The
 * answer is kept until the client sends notifications/roots/list_changed
 * (a client that declares `listChanged`), or for ROOTS_TTL_MS (one that does
 * not, whose roots may change unannounced); a failed question is asked again
 * after ROOTS_RETRY_MS, so a client that never answers costs the timeout
 * once a minute, not on every call.
 *
 * Imported by server.mjs only: the SDK is a dependency of the server, and
 * nothing on abap2ui5-unit's path may import it.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { RootsListChangedNotificationSchema } from '@modelcontextprotocol/sdk/types.js';

/** How long a roots/list question may take before the tool goes on without it. */
export const ROOTS_TIMEOUT_MS = 3000;
/** How long an answer is kept for a client that announces no changes. */
export const ROOTS_TTL_MS = 30_000;
/** How long a failed question (an error, a timeout) is remembered. */
export const ROOTS_RETRY_MS = 60_000;

/* The linter's CONFIG_NAMES (lib/config.mjs there): written out rather than
 * imported, because the linter is an optional sibling and choosing a root
 * must not depend on it being installed. */
export const LINT_CONFIG_NAMES = ['abap2ui5lint.jsonc', 'abap2ui5lint.json'];

const isDir = (dir) => {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
};

const holdsLintConfig = (dir) => LINT_CONFIG_NAMES.some((name) => fs.existsSync(path.join(dir, name)));

/**
 * The directory a list of roots points the lint config at: the first
 * `file://` root that holds an abap2ui5lint.jsonc, else the first `file://`
 * root - each only when it is a directory on this machine (a client on
 * another host, or a root that was deleted, names a path that means nothing
 * here). null when no root qualifies. Never throws.
 */
export function pickRootDir(roots, { holdsConfig = holdsLintConfig, exists = isDir } = {}) {
  const dirs = [];
  for (const root of Array.isArray(roots) ? roots : []) {
    if (!root || typeof root.uri !== 'string' || !root.uri.startsWith('file://')) continue;
    let dir;
    try {
      dir = fileURLToPath(root.uri);
    } catch {
      continue; // a file URL with a host, or one this platform cannot read
    }
    if (exists(dir)) dirs.push(dir);
  }
  return dirs.find((dir) => holdsConfig(dir)) || dirs[0] || null;
}

/**
 * The roots of `server`'s client, as the one directory pickRootDir chooses.
 * Registers the handler for notifications/roots/list_changed on `server`
 * (an SDK Server); `projectDir()` resolves to a directory or null and never
 * rejects.
 */
export function createRootsTracker(server, {
  timeoutMs = ROOTS_TIMEOUT_MS,
  ttlMs = ROOTS_TTL_MS,
  retryMs = ROOTS_RETRY_MS,
  now = Date.now,
  pick = pickRootDir,
} = {}) {
  let cached = null; // { at, failed, promise }
  const stats = { asked: 0, failed: 0, changed: 0 };
  server.setNotificationHandler(RootsListChangedNotificationSchema, async () => {
    stats.changed += 1;
    cached = null;
  });
  const capability = () => {
    try {
      const caps = server.getClientCapabilities();
      return (caps && caps.roots) || null;
    } catch {
      return null;
    }
  };
  async function ask(entry) {
    stats.asked += 1;
    try {
      const res = await server.listRoots(undefined, { timeout: timeoutMs });
      return pick(res && res.roots);
    } catch {
      stats.failed += 1;
      entry.failed = true;
      return null;
    }
  }
  return {
    stats,
    async projectDir() {
      const cap = capability();
      if (!cap) return null;
      const t = now();
      const stale = cached && (cached.failed
        ? t - cached.at >= retryMs
        : !cap.listChanged && t - cached.at >= ttlMs);
      if (!cached || stale) {
        const entry = { at: t, failed: false, promise: null };
        entry.promise = ask(entry).catch(() => null);
        cached = entry;
      }
      return cached.promise;
    },
  };
}
