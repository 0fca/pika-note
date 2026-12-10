import test from 'node:test';
import assert from 'node:assert/strict';
import { viewportGeometry } from '../src/components/editor/mobileViewport.mjs';
const base = { layoutHeight: 800, innerHeight: 800, height: 800, width: 390, baseline: 800, mobile: true };
test('unresized layout viewport offsets dock above keyboard', () => {
  const state = viewportGeometry({ ...base, height: 480, top: 20 });
  assert.equal(state.bottom, 300); assert.equal(state.keyboard, true);
});
test('resized layout viewport does not double offset', () => {
  const state = viewportGeometry({ ...base, layoutHeight: 480, innerHeight: 480, height: 480 });
  assert.equal(state.bottom, 0); assert.equal(state.keyboard, true);
});
test('normal viewport and zoom are not keyboard', () => {
  assert.equal(viewportGeometry(base).keyboard, false);
  assert.equal(viewportGeometry({ ...base, height: 400, scale: 2 }).keyboard, false);
});
test('desktop does not enter keyboard mode', () => {
  assert.equal(viewportGeometry({ ...base, height: 400, mobile: false }).keyboard, false);
});
