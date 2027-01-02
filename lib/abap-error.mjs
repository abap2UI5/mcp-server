/*
 * abap-error - what an ABAP exception of the transpiled runtime says, in
 * words: shared by the unit-test runner (lib/unit.mjs) and the HTTP handlers
 * of the npm backend (lib/icf.mjs). A leaf: the backend's host process
 * imports it.
 */

/** An ABAP exception as `<class>: <its text>` and the stack; anything else
 *  (no ABAP exception, or one that does not answer get_text) as it is.
 *
 *  Printed as it is, an exception is an object of 30 to 50 lines - textid,
 *  kernel_errid, the friends' instance - with the one line a reader needs
 *  (the assertion's message) near its end, where a long `actual` or a deep
 *  stack pushed it past what an answer carries; the text of any other
 *  exception was not in it at all.
 *
 *  lib/unit.mjs writes this function's SOURCE into the runner: it refers to
 *  nothing of this module. */
export async function exceptionReport(e) {
  const plain = (v) => {
    const s = v && typeof v.get === 'function' ? v.get() : v;
    return typeof s === 'string' ? s.trim() : '';
  };
  const cut = (s) => (s.length > 300 ? `${s.slice(0, 300)}... (${s.length} characters)` : s);
  const one = async (x) => {
    const said = plain(x.msg);
    if ('actual' in x && 'expected' in x) {
      const [exp, act] = [plain(x.expected), plain(x.actual)];
      if (!exp && !act) return `${x.constructor.name}: ${cut(said)}`; // fail( ), assert_bound( ): nothing compared
      const own = said.includes(`'${exp}'`) && said.includes(`'${act}'`); // "Expected '2', got '1'": no msg was given
      if (own && said.length <= 300) return `${x.constructor.name}: ${said}`;
      /* two long values - a view's XML - differ somewhere past what is shown of them: shown from there */
      let same = 0;
      while (same < exp.length && exp[same] === act[same]) same++;
      const from = same > 200 ? same - 40 : 0;
      const part = (v) => `'${from ? '...' : ''}${cut(v.slice(from))}'`;
      return `${x.constructor.name}: ${own ? '' : `${cut(said)} `}(expected ${part(exp)}, got ${part(act)}${from ? `; the same up to character ${same}` : ''})`;
    }
    const at = x.EXTRA_CX && x.EXTRA_CX.INTERNAL_FILENAME ? ` (raised at ${x.EXTRA_CX.INTERNAL_FILENAME}:${x.EXTRA_CX.INTERNAL_LINE})` : '';
    // what the project's own exception class carries (MV_ORDER), beside what the runtime hangs on every one
    const runtime = ['me', 'INTERNAL_ID', 'FRIENDS_ACCESS_INSTANCE', 'textid', 'kernel_errid', 'previous', 'get_text', 'get_longtext', 'EXTRA_CX'];
    const own = Object.entries(x).filter(([k, v]) => !runtime.includes(k) && v && typeof v.get === 'function' && ['string', 'number'].includes(typeof v.get()))
      .slice(0, 10).map(([k, v]) => `${k} = '${cut(String(v.get()).trim())}'`);
    return `${x.constructor.name}: ${cut(plain(await x.get_text()))}${own.length ? ` [${own.join(', ')}]` : ''}${at}`;
  };
  try {
    if (!e || typeof e.get_text !== 'function' || typeof e.stack !== 'string') return e;
    const lines = [await one(e)];
    let p = e.previous && e.previous.get && e.previous.get();
    for (let i = 0; i < 3 && p && typeof p.get_text === 'function'; i++) {
      lines.push(`  previous: ${await one(p)}`);
      p = p.previous && p.previous.get && p.previous.get();
    }
    return [...lines, ...e.stack.split('\n').filter((l) => /^\s+at /.test(l))].join('\n');
  } catch {
    return e;
  }
}
