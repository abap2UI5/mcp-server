/*
 * ui5-release - run an app on a UI5 release of the caller's choice.
 *
 * The backend's page loads UI5 from the CDN without a version
 * (https://sdk.openui5.org/resources/sap-ui-cachebuster/sap-ui-core.js, the
 * framework's default bootstrap in z2ui5_cl_ui5_user_exit): the newest
 * release. The linter checks a view against UI5 1.71, the oldest release
 * abap2UI5 supports, but only by name - a view that loads fine on the newest
 * release and fails on 1.71 (a control 1.71 does not have: the page shows an
 * error dialog instead of the app) is not seen until a system on 1.71 runs
 * it. So run_app can point the page's UI5 requests at one release: every
 * request for sdk.openui5.org/resources/... is answered from
 * sdk.openui5.org/<release>/resources/..., the cachebuster prefix dropped.
 * The CDN serves only the newest patches of a minor (1.71.0 is gone, 1.71.82
 * is there), so "oldest" means the newest patch of 1.71, read from the
 * CDN's versionoverview.json.
 *
 * What this cannot show: a system's UI5 is SAPUI5, not OpenUI5 (sap.ushell,
 * sap.suite and the other SAPUI5-only libraries are not on this CDN at all),
 * a system's patch level and its theme, and anything of the system itself.
 * It shows the framework's frontend and the app's view on that OpenUI5
 * release - what loads, what renders and what fails to.
 */
export const OLDEST_MINOR = '1.71';
export const VERSION_OVERVIEW = 'https://sdk.openui5.org/versionoverview.json';
export const CHOICES = ['oldest', 'newest', 'both'];
const RELEASE = /^\d+\.\d+\.\d+$/;

/** The caller's `ui5`: null (as the page loads it), oldest, newest, both or a release. Throws a sentence otherwise. */
export function parseUi5Choice(value) {
  if (value === undefined || value === null || value === '') return null;
  const v = String(value).trim().toLowerCase();
  if (CHOICES.includes(v) || RELEASE.test(v)) return v;
  throw new Error(`ui5 is "oldest" (the newest patch of ${OLDEST_MINOR}), "newest", "both" (two runs, two pictures) or a release such as "1.120.30" - not "${String(value).slice(0, 40)}"`);
}

/** The newest patch of `minor` in the CDN's versionoverview.json (its `patches` list), or null. Pure. */
export function newestPatch(overview, minor = OLDEST_MINOR) {
  const patches = ((overview && overview.patches) || []).map((p) => String(p && p.version)).filter((v) => v.startsWith(`${minor}.`) && RELEASE.test(v));
  if (!patches.length) return null;
  return patches.sort((a, b) => Number(b.split('.')[2]) - Number(a.split('.')[2]))[0];
}

let overviewCache = null;
/** The release a choice runs on: { release } (null: as the page loads it) or { error }. */
export async function resolveRelease(choice, { fetchJson = defaultFetchJson } = {}) {
  if (!choice || choice === 'newest') return { release: null };
  if (RELEASE.test(choice)) return { release: choice };
  try {
    overviewCache = overviewCache || await fetchJson(VERSION_OVERVIEW);
  } catch (e) {
    return { error: `the oldest release could not be looked up (${VERSION_OVERVIEW}: ${String((e && e.message) || e).split('\n')[0]}) - pass a release, e.g. ui5: "${OLDEST_MINOR}.82"` };
  }
  const release = newestPatch(overviewCache);
  return release ? { release } : { error: `${VERSION_OVERVIEW} lists no patch of ${OLDEST_MINOR} - pass a release` };
}

async function defaultFetchJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** A request for the CDN's unversioned UI5, pointed at `release`; any other URL as it is. Pure. */
export function releaseUrl(url, release) {
  if (!release) return url;
  let u;
  try {
    u = new URL(String(url));
  } catch {
    return url;
  }
  if (u.hostname !== 'sdk.openui5.org' || !u.pathname.startsWith('/resources/')) return url;
  u.pathname = `/${release}${u.pathname.replace(/^\/resources\/(?:sap-ui-cachebuster\/|~[^/]+~\/)/, '/resources/')}`;
  return u.toString();
}

/* For the tests: forget the looked-up overview. */
export function resetOverview() {
  overviewCache = null;
}
