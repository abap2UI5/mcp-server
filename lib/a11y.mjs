/*
 * a11y - what a screen reader or a keyboard user cannot do on the running
 * app, limited to what the developer can change from the ABAP.
 *
 * Why not a general engine (axe-core) on the page: an abap2UI5 screen is
 * UI5's DOM, and most of what a DOM rule engine finds there is UI5's own -
 * a role on an inner element, an ARIA attribute of a control's internals,
 * a contrast of the theme. None of it is in the app's hands: its view is
 * XML of controls and properties, nothing more. A finding the developer
 * cannot act on from ABAP is noise, and a report full of noise is not read.
 * UI5's own Support Assistant rules know the controls, but they need its
 * library loaded into the page and judge far more than accessibility
 * (performance, deprecations, bindings) - most of it not this question.
 *
 * So the checks run on the CONTROL TREE of the rendered app (sap.ui.core
 * Element registry) and every finding names a control the view declared,
 * with the property or association that fixes it:
 *
 *   label     an input-like control (sap.m.InputBase and its kin: Input,
 *             TextArea, DatePicker, ...; Select, ComboBox, MultiComboBox,
 *             StepInput, Switch, Slider, RatingIndicator) that no Label
 *             refers to (LabelEnablement - a Form's label counts) and that
 *             has no ariaLabelledBy. Not reported inside a table row: a
 *             cell is announced with its column header.
 *   name      a Button with an icon and no text, no tooltip and no
 *             ariaLabelledBy - a screen reader says "button"; an Image with
 *             decorative=false and no alt.
 *   contrast  text below 4.5:1 (3:1 at 18.66px bold / 24px) against its
 *             background - ONLY where the app styled it (a custom style
 *             class on the control or one above it in the app, or inline
 *             style in core:HTML). A theme's own contrast is SAP's, and is
 *             counted, not listed (`themeContrast`).
 *   keyboard  an enabled, visible control a user operates (Button, Link,
 *             an input-like control, CheckBox, RadioButton) that Tab never
 *             reaches from the top of the page. A control inside a list or
 *             table row is reached by the arrow keys of its row, and not
 *             counted; nor are the further options of a RadioButtonGroup
 *             and the further links of a Breadcrumbs, which the arrow keys
 *             reach. With a modal dialog open only what is in it is asked:
 *             the page behind it is out of reach on purpose.
 *
 * A control that another one made for itself (the input inside a StepInput,
 * the button of a FacetFilter) is not the view's and is left out of all but
 * the contrast.
 *
 * What it cannot show: what a screen reader actually says, the reading
 * order, focus handling in popups, keyboard traps, a missing heading
 * structure, and every rule of WCAG not listed above. It is a check of the
 * mistakes an app makes, not an audit.
 */

/* Runs in the page (page.evaluate): the control tree, as data. Self-contained. */
export const PROBE = () => {
  const sap = window.sap;
  if (!sap || !sap.ui || !sap.ui.require) return { error: 'UI5 is not on the page' };
  const req = (m) => { try { return sap.ui.require(m); } catch (e) { return null; } };
  const Element = req('sap/ui/core/Element');
  const LabelEnablement = req('sap/ui/core/LabelEnablement');
  const all = Element && Element.registry ? Element.registry.all() : (sap.ui.getCore().mElements || {});
  const isA = (c, names) => names.some((n) => c.isA && c.isA(n));
  const visible = (c) => {
    const d = c.getDomRef && c.getDomRef();
    if (!d) return false;
    const r = d.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(d).visibility !== 'hidden';
  };
  const inRow = (c) => {
    for (let p = c.getParent && c.getParent(); p; p = p.getParent && p.getParent()) {
      if (isA(p, ['sap.m.ListItemBase', 'sap.ui.table.Row', 'sap.m.SegmentedButton'])) return true;
    }
    return false;
  };
  // made by its parent for itself: held in an aggregation the parent does not publish
  const internal = (c) => {
    const p = c.getParent && c.getParent();
    if (!p || !p.isA || !p.isA('sap.ui.core.Element')) return false;
    return !p.getMetadata().getAggregation(c.sParentAggregationName);
  };
  // one Tab stop for the group, the arrow keys inside it
  const roving = (c) => {
    const p = c.getParent && c.getParent();
    return Boolean(p) && isA(p, ['sap.m.RadioButtonGroup', 'sap.m.Breadcrumbs']);
  };
  const bound = (c) => {
    for (const prop of ['value', 'selectedKey', 'selected', 'state', 'dateValue', 'text']) {
      const b = c.getBindingPath && c.getBindingPath(prop);
      if (b) return `${prop} -> ${b}`;
    }
    return null;
  };
  const describe = (c) => ({
    control: c.getMetadata().getName(),
    id: c.getId(),
    // the view's own id is the last segment (__component0---mainView--city): generated when that starts with __
    generatedId: /^__/.test(c.getId().split('--').pop()),
    bound: bound(c),
    text: (c.getText && typeof c.getText === 'function' ? String(c.getText() || '') : '').slice(0, 60) || undefined,
    icon: c.getIcon && typeof c.getIcon === 'function' ? (c.getIcon() || undefined) : undefined,
  });
  const customClass = (c) => {
    for (let p = c; p; p = p.getParent && p.getParent()) {
      const cls = (p.aCustomStyleClasses || []).filter((x) => !/^sap/.test(x));
      if (cls.length) return cls.join(' ');
      if (isA(p, ['sap.ui.core.mvc.View'])) break;
    }
    return null;
  };
  const INPUTS = ['sap.m.InputBase', 'sap.m.Select', 'sap.m.ComboBoxBase', 'sap.m.StepInput', 'sap.m.Switch', 'sap.m.Slider', 'sap.m.RatingIndicator'];
  const OPERATED = [...INPUTS, 'sap.m.Button', 'sap.m.Link', 'sap.m.CheckBox', 'sap.m.RadioButton'];
  const controls = Object.values(all).filter((c) => c && c.getMetadata && !(c.bIsDestroyed));
  /* An open dialog keeps the focus inside it: every control of the page
   * behind it was reported as out of Tab's reach. The topmost one counts. */
  const modal = controls.filter((c) => isA(c, ['sap.m.Dialog']) && c.isOpen && c.isOpen() && visible(c))
    .sort((a, b) => Number(getComputedStyle(b.getDomRef()).zIndex) - Number(getComputedStyle(a.getDomRef()).zIndex))[0];
  const findings = [];
  const keyboard = [];
  let themeContrast = 0;
  let checked = 0;
  for (const c of controls) {
    if (!visible(c)) continue;
    // the framework's own shell around the app is not the app's
    if (/^z2ui5--|^__component\d+---/.test(c.getId()) && !c.getId().includes('--')) continue;
    checked += 1;
    const enabled = !(c.getEnabled && c.getEnabled() === false);
    const own = !internal(c);
    if (own && isA(c, INPUTS) && !inRow(c)) {
      const labels = LabelEnablement && LabelEnablement.getReferencingLabels ? LabelEnablement.getReferencingLabels(c) : [];
      const by = c.getAriaLabelledBy ? c.getAriaLabelledBy() : [];
      if (!labels.length && !by.length) findings.push({ rule: 'label', ...describe(c) });
    }
    if (own && isA(c, ['sap.m.Button']) && c.getIcon && c.getIcon() && !c.getText() && !c.getTooltip_AsString() && !(c.getAriaLabelledBy && c.getAriaLabelledBy().length)) {
      findings.push({ rule: 'name', ...describe(c) });
    }
    if (own && isA(c, ['sap.m.Image']) && c.getDecorative && c.getDecorative() === false && !c.getAlt()) {
      findings.push({ rule: 'name', ...describe(c) });
    }
    if (own && enabled && isA(c, OPERATED) && !inRow(c) && !roving(c) && (!modal || modal.getDomRef().contains(c.getDomRef()))) keyboard.push(c.getId());
    // contrast of the control's own text
    const d = c.getDomRef();
    const text = d && Array.from(d.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim());
    if (text) {
      const parse = (s) => (/rgba?\(([^)]+)\)/.exec(s) || [null, '0,0,0,0'])[1].split(',').map((x) => Number(x.trim()));
      const lum = ([r, g, b]) => [r, g, b].map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; })
        .reduce((a, x, i) => a + x * [0.2126, 0.7152, 0.0722][i], 0);
      const st = getComputedStyle(d);
      const fg = parse(st.color);
      let bg = null;
      for (let e = d; e; e = e.parentElement) {
        const b = parse(getComputedStyle(e).backgroundColor);
        if ((b[3] === undefined ? 1 : b[3]) > 0.5) { bg = b; break; }
      }
      bg = bg || [255, 255, 255];
      const [l1, l2] = [lum(fg), lum(bg)].sort((a, b) => b - a);
      const ratio = (l1 + 0.05) / (l2 + 0.05);
      const px = parseFloat(st.fontSize) || 14;
      const large = px >= 24 || (px >= 18.66 && Number(st.fontWeight) >= 700);
      if (ratio < (large ? 3 : 4.5)) {
        const cls = customClass(c);
        if (cls) findings.push({ rule: 'contrast', ...describe(c), ratio: Math.round(ratio * 100) / 100, styleClass: cls, color: st.color, background: `rgb(${bg.slice(0, 3).join(', ')})` });
        else themeContrast += 1;
      }
    }
  }
  return { version: sap.ui.version, checked, findings, keyboard, themeContrast, ...(modal ? { modal: modal.getId() } : {}) };
};

/* Runs in the page after each Tab: { id } the control the focus is in, or
 * null; `stuck` - the focus did not move; `round` - it is back where the
 * walk began. Asked of the ELEMENT, not of the control: a Calendar has more
 * than three Tab stops of its own, and a walk that took the same id for the
 * same place ended there - every control after it was "never reached". */
export const FOCUSED = () => {
  let e = document.activeElement;
  const nowhere = !e || e === document.body;
  const walk = window.__a2ui5Tab || (window.__a2ui5Tab = { first: null, last: null });
  const stuck = e === walk.last;
  const round = !nowhere && !stuck && e === walk.first;
  if (!nowhere && !walk.first) walk.first = e;
  walk.last = e;
  let id = null;
  for (; e && e !== document.body; e = e.parentElement) if (e.hasAttribute && e.hasAttribute('data-sap-ui')) { id = e.id; break; }
  return { id, stuck, round };
};

/** What the fix is, by rule. */
export const FIX = {
  label: 'add a Label with labelFor = the control\'s id (or put it in a Form with its label), or set ariaLabelledBy',
  name: 'give the button a text or a tooltip (an Image: alt, or decorative true)',
  contrast: 'the custom style class sets a colour that does not reach 4.5:1 (3:1 for large text) - change it, or use a theme parameter',
  keyboard: 'the control cannot be reached with Tab - is it disabled for a reason, or put on an element that takes no focus?',
};

/**
 * The report from the probe and the Tab walk: the findings with their fix,
 * the keyboard ones added. `reached` is the set of control ids Tab focused
 * (a control counts when the focus was inside it); `cut` - the walk ended
 * at its limit, so a control it did not reach is unknown, not a finding. Pure.
 */
export function a11yReport(probe, reached, { tabs = 0, cut = false } = {}) {
  if (!probe || probe.error) return { ok: false, error: (probe && probe.error) || 'no probe result' };
  const hit = (id) => [...reached].some((r) => r === id || r.startsWith(`${id}-`));
  const findings = [...probe.findings];
  const unreached = probe.keyboard.filter((id) => !hit(id));
  if (!cut) for (const id of unreached) findings.push({ rule: 'keyboard', id });
  const withFix = findings.map((f) => ({ ...f, fix: FIX[f.rule] }));
  const out = {
    ok: withFix.length === 0,
    ui5: probe.version,
    checked: probe.checked,
    findings: withFix.slice(0, 40),
    ...(withFix.length > 40 ? { findingsCut: `${withFix.length - 40} more not listed` } : {}),
    tabStops: tabs,
    ...(cut && unreached.length ? { keyboardUnchecked: `the Tab walk ended after ${tabs} stops - ${unreached.length} control(s) further down were not checked for Tab reach` } : {}),
    ...(probe.modal ? { dialogOpen: `${probe.modal} is open - Tab reach was checked inside it, not on the page behind it` } : {}),
    ...(probe.themeContrast ? { themeContrast: `${probe.themeContrast} text(s) of the theme below the contrast threshold - not listed: the theme's, not the app's` } : {}),
    notChecked: 'what a screen reader says, reading order, focus in popups, keyboard traps, headings - this is a check of the mistakes an app makes, not an audit',
  };
  if (withFix.some((f) => f.generatedId)) out.hint = 'a control without an id of its own is named by its generated id (__...) - give it one with a( n = `id` ... ) to find it again';
  return out;
}

/** Run the checks on a booted page (Playwright). The Tab walk moves the focus: take the picture first. */
export async function checkA11y(page, { maxTabs = 300 } = {}) {
  const probe = await page.evaluate(PROBE).catch((e) => ({ error: `the probe failed: ${String((e && e.message) || e).split('\n')[0]}` }));
  if (!probe || probe.error) return a11yReport(probe, new Set());
  const reached = new Set();
  let tabs = 0;
  let over = true;
  if (probe.keyboard.length) {
    await page.evaluate(() => { delete window.__a2ui5Tab; if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); window.focus(); }).catch(() => {});
    /* Until every control was reached, the focus is back where the walk
     * began, or it does not move any more. What is left then is a finding;
     * what is left at the limit is not. */
    over = false;
    let still = 0;
    while (!over && tabs < maxTabs) {
      await page.keyboard.press('Tab');
      tabs += 1;
      const at = await page.evaluate(FOCUSED).catch(() => null);
      if (at && at.id) reached.add(at.id);
      still = !at || at.stuck ? still + 1 : 0;
      over = still >= 3 || Boolean(at && at.round)
        || probe.keyboard.every((k) => [...reached].some((r) => r === k || r.startsWith(`${k}-`)));
    }
  }
  return a11yReport(probe, reached, { tabs, cut: !over });
}
