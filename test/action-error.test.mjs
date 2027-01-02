// interact_app's failed action: a timeout says which element and why, and an
// app_start snapshot id is named as one. Sibling-free: actionError is pure.
import test from 'node:test';
import assert from 'node:assert/strict';
import { actionError } from '../lib/browser.mjs';

const timeout = Object.assign(new Error('locator.evaluate: Timeout 10000ms exceeded.\nCall log: ...'), { name: 'TimeoutError' });

test('a snapshot id is named as one, with the two ways that work', () => {
  const msg = actionError({ action: 'fill', id: 'f1', value: 'x' }, timeout, 10000);
  assert.match(msg, /no element with the id 'f1' could be acted on within 10000 ms/);
  assert.match(msg, /app_start's snapshot/);
  assert.match(msg, /app_act/);
  assert.match(msg, /Timeout 10000ms exceeded\.\)$/, 'the original line stays, at the end');
});

test('a view id, a text, and errors that are no timeout', () => {
  assert.match(actionError({ action: 'click', id: 'btn_add' }, timeout, 10000), /the view has to give the control that id/);
  assert.match(actionError({ action: 'click', text: 'Add' }, timeout, 5000), /^no element with the text 'Add' could be acted on within 5000 ms/);
  assert.equal(actionError({ action: 'click', id: 'f1' }, new Error('element is not enabled\nmore'), 10000), 'element is not enabled');
});

// what Playwright throws, colour codes and all
const logged = (...lines) => Object.assign(new Error(['locator.click: Timeout 900ms exceeded.', 'Call log:', ...lines.map((l) => `\u001b[2m  - ${l}\u001b[22m`)].join('\n')), { name: 'TimeoutError' });

test('an element that is there is not reported as missing: disabled, hidden, covered', () => {
  const there = 'locator resolved to <button id="x--dis" disabled>Go</button>';
  const msg = actionError({ action: 'click', id: 'dis' }, logged("waiting for locator('#x')", there, 'element is not enabled', 'retrying click action'), 900);
  assert.match(msg, /^the element with the id 'dis' is in the page and could not be acted on within 900 ms: it is not enabled \(/);
  assert.doesNotMatch(msg, /the view has to give/);
  // a snapshot-like id that does exist is the control's own
  assert.doesNotMatch(actionError({ action: 'click', id: 'b1' }, logged(there, 'element is not visible'), 900), /snapshot/);
  assert.match(actionError({ action: 'click', text: 'Save' }, logged(there, 'element is visible, enabled and stable',
    '<div id="sap-ui-blocklayer-popup" class="sapUiBLy"></div> intercepts pointer events'), 900), /an open dialog \(or the busy indicator\) blocks the page/);
  assert.match(actionError({ action: 'click', text: 'Save' }, logged(there, '<span id="cover">x</span> from <div>y</div> subtree intercepts pointer events'), 900),
    /another element covers it: <span id="cover">/);
  assert.match(actionError({ action: 'wait', id: 'h', ms: 400 }, logged('7 × locator resolved to hidden <button id="h">h</button>'), 900), /within 400 ms: it is not visible/);
  // the log of an element that never came has nothing to say
  assert.match(actionError({ action: 'click', id: 'nix' }, logged("waiting for locator('#nix')"), 900), /^no element with the id 'nix'/);
});

test('a drag whose target is missing names the target, not the element it starts on', () => {
  const e = Object.assign(logged("waiting for locator('#nix')"), { missed: { id: 'nix' } });
  assert.match(actionError({ action: 'drag', id: 'save', toId: 'nix' }, e, 900), /^no element with the id 'nix'/);
});
