import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { messages } from '../../i18n/messages.mjs';

const require = createRequire(import.meta.url);
const { parse, compileTemplate } = require('@vue/compiler-sfc');
const babel = require('@babel/core');
const vue = require('vue');

function component(path, render = false) {
  const { descriptor } = parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
  const module = { exports: {} };
  const script = babel.transformSync(descriptor.script.content, {
    babelrc: false, configFile: false, plugins: ['@babel/plugin-transform-modules-commonjs']
  }).code;
  runInNewContext(script, { module, exports: module.exports, require: () => ({}) });
  const options = module.exports.default;
  if (render) {
    const compiled = compileTemplate({ source: descriptor.template.content, filename: path, id: 'controls' });
    const { code } = babel.transformSync(compiled.code, {
      babelrc: false, configFile: false, plugins: ['@babel/plugin-transform-modules-commonjs']
    });
    runInNewContext(code, { exports: module.exports, require: () => vue });
    options.render = module.exports.render;
  }
  return options;
}

const workspace = component('../../components/workspace/WorkspaceLayout.vue');
const order = component('../../components/molecules/OrderSwitch.vue', true);

test('order labels describe the API timestamp ordering in each locale and retain the toggle action', () => {
  for (const locale of ['en', 'pl', 'uk']) {
    for (const value of [0, 1, '0', '1']) {
      let emitted;
      const key = value == 1 ? 'newestFirst' : 'oldestFirst';
      const view = {
        $store: { getters: { order: value } },
        $t: key => key.split('.').reduce((entry, part) => entry[part], messages[locale]),
        $emit: event => { emitted = event; }
      };
      const button = order.render.call(view, view, []);
      assert.equal(button.children[0].children, messages[locale].workspace[key]);
      assert.equal(button.children[1].children, 'swap_vert');
      assert.equal(button.children[1].props['aria-hidden'], 'true');
      button.props.onClick();
      assert.equal(emitted, 'orderChange');
    }
  }
});

test('note totals require explicit valid metadata, not page length or cached page size', () => {
  const view = {};
  for (const totalCount of [undefined, null, '', '12', -1, 1.5, Infinity, NaN]) {
    workspace.methods.onDataReceived.call(view, { payload: [{ id: 'loaded-note' }], totalCount });
    assert.equal(view.overallCount, null);
    assert.equal(view.actuallyLoaded, 1);
  }
  for (const totalCount of [0, 42]) {
    workspace.methods.onDataReceived.call(view, { payload: [], totalCount });
    assert.equal(view.overallCount, totalCount);
  }
  workspace.methods.onDataReceived.call(view, { payload: [] });
  assert.equal(view.overallCount, null);
});
