import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import {
  STATUS_BAR_PREFERENCE, readStatusBarPreference, writeStatusBarPreference, createStatusBarGesture
} from '../statusBarService.mjs';

const require = createRequire(import.meta.url);
const { parse } = require('@vue/compiler-sfc');
const babel = require('@babel/core');
function loadComponent(path, dependencies = {}, globals = {}) {
  const source = parse(readFileSync(new URL(path, import.meta.url), 'utf8')).descriptor.script.content;
  const { code } = babel.transformSync(source, {
    babelrc: false, configFile: false, plugins: ['@babel/plugin-transform-modules-commonjs']
  });
  const module = { exports: {} };
  runInNewContext(code, {
    module, exports: module.exports, require: name => dependencies[name] || {},
    process, ...globals
  });
  return module.exports.default;
}

test('status preference starts expanded, persists, and tolerates blocked storage', () => {
  const values = new Map();
  const storage = () => ({ getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) });
  assert.equal(readStatusBarPreference(storage), false);
  writeStatusBarPreference(storage, true);
  assert.equal(values.get(STATUS_BAR_PREFERENCE), 'true');
  assert.equal(readStatusBarPreference(storage), true);
  writeStatusBarPreference(storage, false);
  assert.equal(readStatusBarPreference(storage), false);
  const denied = () => { throw new Error('Storage disabled'); };
  assert.equal(readStatusBarPreference(denied), false);
  assert.doesNotThrow(() => writeStatusBarPreference(denied, true));
});

function gestureFixture() {
  let expansions = 0;
  const gesture = createStatusBarGesture(() => expansions++);
  const event = (x, y, time, overrides = {}) => ({
    pointerId: 1, pointerType: 'touch', isPrimary: true,
    clientX: x, clientY: y, timeStamp: time, ...overrides
  });
  return { gesture, event, get expansions() { return expansions; } };
}

test('upward bottom-bar swipe expands once even when pointer ends outside the bar', () => {
  const fixture = gestureFixture();
  const { gesture, event } = fixture;
  gesture.down(event(80, 790, 0));
  gesture.move(event(84, 735, 80));
  gesture.up(event(84, 730, 150));
  gesture.up(event(84, 730, 160));
  assert.equal(fixture.expansions, 1);
});

test('horizontal, downward, small, slow, and cancelled swipes do not expand', () => {
  for (const [x, y, duration, cancel] of [
    [170, 770, 100], [80, 850, 100], [80, 775, 100], [80, 720, 900], [80, 720, 100, true]
  ]) {
    const fixture = gestureFixture();
    fixture.gesture.down(fixture.event(80, 790, 0));
    if (cancel) fixture.gesture.reset();
    fixture.gesture.up(fixture.event(x, y, duration));
    assert.equal(fixture.expansions, 0);
  }
});

test('two nearby short taps expand; a single tap, distant taps, and held taps do not', () => {
  const fixture = gestureFixture();
  const { gesture, event } = fixture;
  gesture.down(event(80, 790, 0));
  gesture.up(event(80, 790, 60));
  assert.equal(fixture.expansions, 0);
  gesture.down(event(84, 789, 180));
  gesture.up(event(84, 789, 220));
  assert.equal(fixture.expansions, 1);
  gesture.reset();
  gesture.down(event(80, 790, 500));
  gesture.up(event(80, 790, 530));
  gesture.down(event(140, 790, 600));
  gesture.up(event(140, 790, 640));
  assert.equal(fixture.expansions, 1);
  gesture.reset();
  gesture.down(event(80, 790, 1000));
  gesture.up(event(80, 790, 1400));
  gesture.down(event(80, 790, 1500));
  gesture.up(event(80, 790, 1550));
  assert.equal(fixture.expansions, 1);
});

test('multitouch and a drag returning to its origin cannot become double taps', () => {
  const fixture = gestureFixture();
  const { gesture, event } = fixture;
  gesture.down(event(80, 790, 0));
  gesture.down(event(100, 790, 10, { pointerId: 2, isPrimary: false }));
  gesture.up(event(80, 720, 100));
  assert.equal(fixture.expansions, 0);
  gesture.down(event(80, 790, 200));
  gesture.move(event(130, 790, 210));
  gesture.up(event(80, 790, 240));
  gesture.down(event(80, 790, 280));
  gesture.up(event(80, 790, 320));
  assert.equal(fixture.expansions, 0);
});

test('wide layout does not use or overwrite a remembered compact preference', () => {
  const writes = [];
  const status = loadComponent('../../components/workspace/StatusBar.vue', {
    '@/services/statusBarService.mjs': {
      writeStatusBarPreference: (storage, value) => writes.push(value)
    }
  });
  const view = { narrow: false, collapsed: true };
  assert.equal(status.computed.compact.call(view), false);
  status.methods.setCollapsed.call(view, false);
  assert.equal(view.collapsed, true);
  assert.equal(writes.length, 0);
  view.narrow = true;
  assert.equal(status.computed.compact.call(view), true);
  status.methods.setCollapsed.call(view, false);
  assert.equal(view.collapsed, false);
  assert.deepEqual(writes, [false]);
});

test('empty-state creation reuses the drawer/sidebar draft action when a bucket exists', () => {
  const workspace = loadComponent('../../components/workspace/WorkspaceLayout.vue');
  let creations = 0;
  workspace.methods.onEmptyStateCreate.call({
    bucketId: 'selected', createNewNoteAndCloseNav() { creations++; }
  });
  assert.equal(creations, 1);
});

test('empty-state creation without a bucket prompts selection and opens the narrow drawer', () => {
  const messages = [];
  const workspace = loadComponent('../../components/workspace/WorkspaceLayout.vue', {
    '@/services/toastService': { toastService: { show: message => messages.push(message) } }
  }, { window: { matchMedia: () => ({ matches: true }) } });
  let opened = 0;
  workspace.methods.onEmptyStateCreate.call({
    bucketId: '', $t: key => key, openDrawer() { opened++; },
    createNewNoteAndCloseNav() { assert.fail('Cannot create a note without a bucket'); }
  });
  assert.equal(opened, 1);
  assert.deepEqual(messages, ['empty.chooseBucket']);
});

test('empty-state creation without a bucket focuses the desktop bucket selector', () => {
  let focused = 0;
  const workspace = loadComponent('../../components/workspace/WorkspaceLayout.vue', {
    '@/services/toastService': { toastService: { show() {} } }
  }, { window: { matchMedia: () => ({ matches: false }) } });
  workspace.methods.onEmptyStateCreate.call({
    bucketId: '', $t: key => key,
    $nextTick: callback => callback(),
    $el: { querySelector: () => ({ focus() { focused++; } }) }
  });
  assert.equal(focused, 1);
});

test('status discovery is eligible only in narrow editor layouts with a visible footer', () => {
  const app = loadComponent('../../App.vue');
  const view = {
    $store: { getters: { id: 'existing', editorTabs: [] } },
    $route: { path: '/' }, $t: key => key, narrowLayout: true, statsFooterVisible: true
  };
  const eligible = () => app.computed.featureDiscoveries.call(view).some(d => d.id === 'status_bar_discovery');
  assert.equal(eligible(), true);
  view.narrowLayout = false;
  assert.equal(eligible(), false);
  view.narrowLayout = true;
  view.statsFooterVisible = false;
  assert.equal(eligible(), false);
  view.statsFooterVisible = true;
  view.$route.path = '/about';
  assert.equal(eligible(), false);
});

function discoveryFixture() {
  const seen = new Map();
  const component = loadComponent('../../components/molecules/FeatureDiscovery.vue', {}, {
    window: { innerWidth: 320, innerHeight: 860 },
    localStorage: { getItem: key => seen.get(key), setItem: (key, value) => seen.set(key, value) }
  });
  const emitted = [];
  const view = {
    ...component.data(), discoveries: [{ id: 'editor' }, { id: 'status' }],
    $emit: event => emitted.push(event),
    $nextTick: callback => callback(),
    updateTargetRect() {}
  };
  for (const [name, getter] of Object.entries(component.computed)) {
    Object.defineProperty(view, name, { get: () => getter.call(view) });
  }
  view.markSeen = id => component.methods.markSeen.call(view, id);
  return { component, view, seen, emitted };
}

test('adding a newly eligible discovery cannot skip a hint after advancing the queue', () => {
  const { component, view, seen, emitted } = discoveryFixture();
  component.methods.handleNext.call(view);
  assert.equal(view.currentDiscovery.id, 'status');
  view.discoveries = [{ id: 'editor' }, { id: 'attachments' }, { id: 'status' }];
  assert.equal(view.currentDiscovery.id, 'attachments');
  component.methods.handleNext.call(view);
  assert.equal(view.currentDiscovery.id, 'status');
  assert.equal(seen.has('status'), false);
  component.methods.handleNext.call(view);
  assert.deepEqual(emitted, ['complete']);
  assert.equal(seen.get('status'), '1');
  assert.equal(view.currentDiscovery, null);
});

test('a footer hint removed by widening the layout is not marked seen on dismiss', () => {
  const { component, view, seen, emitted } = discoveryFixture();
  view.discoveries = [{ id: 'editor' }];
  component.methods.handleDismiss.call(view);
  assert.deepEqual(emitted, ['dismiss']);
  assert.equal(seen.has('status'), false);
  view.discoveries = [{ id: 'editor' }, { id: 'status' }];
  assert.equal(view.currentDiscovery.id, 'status');
});
