import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import * as localization from '../../i18n/index.js';
import * as editorLabels from '../../i18n/editorLabels.js';

const serviceSource = readFileSync(new URL('../sheetMaskService.js', import.meta.url), 'utf8');
const serviceUrl = `data:text/javascript;base64,${Buffer.from(serviceSource).toString('base64')}`;
const masks = await import(serviceUrl);
const contentSource = readFileSync(new URL('../noteContentService.js', import.meta.url), 'utf8')
  .replace("'./sheetMaskService'", JSON.stringify(serviceUrl));
const content = await import(`data:text/javascript;base64,${Buffer.from(contentSource).toString('base64')}`);
const adapterSource = readFileSync(new URL('../../components/editor/adapters/sheetMaskedCellAdapter.js', import.meta.url), 'utf8')
  .replace("'@/services/sheetMaskService'", JSON.stringify(serviceUrl));
const { default: Adapter, resolveRenderedSheetCell } = await import(`data:text/javascript;base64,${Buffer.from(adapterSource).toString('base64')}`);
const columns = [{ field: 'column_1', label: 'Value' }, { field: 'column_2', label: 'Other' }];
const require = createRequire(import.meta.url);
const { parse } = require('@vue/compiler-sfc');
const babel = require('@babel/core');

function loadComponent(relativePath) {
  const source = parse(readFileSync(new URL(relativePath, import.meta.url), 'utf8')).descriptor.script.content;
  const { code } = babel.transformSync(source, {
    babelrc: false, configFile: false, plugins: ['@babel/plugin-transform-modules-commonjs']
  });
  const module = { exports: {} };
  runInNewContext(code, {
    module, exports: module.exports,
    require: name => name === '@/i18n' ? localization
      : name === '@/i18n/editorLabels' ? editorLabels
      : name.includes('noteContentService') ? content
      : name.includes('sheetMaskService') ? masks
        : name.includes('sheetMaskedCellAdapter') ? { __esModule: true, default: Adapter, resolveRenderedSheetCell }
          : {},
    localStorage: { getItem: () => null }, setTimeout, clearTimeout
  });
  return module.exports.default;
}

const sheetComponent = loadComponent('../../components/editor/SheetEditor.vue');
const maskedComponent = loadComponent('../../components/editor/components/SheetMaskedCellComponent.vue');

test('sheet mask metadata round-trips separately from real values and editor identities', () => {
  const rows = masks.ensureSheetRowIds([{ column_1: 'p"a<&ss', column_2: 'visible', $id: 'grid-temporary' }]);
  const state = {};
  masks.setSheetCellMask(state, rows[0], 'column_1', true);
  const encoded = content.serializeSheetRows(rows, columns, state);
  const saved = JSON.parse(encoded);
  assert.deepEqual(Object.keys(saved.rows[0]), ['column_1', 'column_2']);
  assert.equal(saved.rows[0].column_1, rows[0].column_1);
  assert.equal(encoded.includes('grid-temporary'), false);
  const restored = content.extractSheetState(encoded);
  assert.equal(masks.isSheetCellMasked(restored.maskedCells, restored.rows[0], 'column_1'), true);
  assert.equal(restored.rows[0][masks.SHEET_ROW_ID], rows[0][masks.SHEET_ROW_ID]);
  assert.equal(content.countSheetCellCharacters(rows, columns), rows[0].column_1.length + 7);
  assert.equal(content.stringifySheetRows(rows, columns).includes('row-'), false);
});

test('mask identity follows records through row rebuilding and reordering', () => {
  const rows = masks.ensureSheetRowIds([{ column_1: 'first' }, { column_1: 'second' }]);
  const state = {};
  masks.setSheetCellMask(state, rows[1], 'column_1', true);
  const rebuilt = content.sanitizeSheetRows([...rows].reverse(), columns);
  const loaded = content.extractSheetState(content.serializeSheetRows(rebuilt, columns, state));
  assert.equal(loaded.rows[0].column_1, 'second');
  assert.equal(masks.isSheetCellMasked(loaded.maskedCells, loaded.rows[0], 'column_1'), true);
  assert.equal(masks.isSheetCellMasked(loaded.maskedCells, loaded.rows[1], 'column_1'), false);
});

test('empty cells and removed rows/columns cannot retain stale mask metadata', () => {
  const rows = masks.ensureSheetRowIds([{ column_1: 'secret', column_2: 'other' }, { column_1: 'gone' }]);
  const state = {};
  rows.forEach(row => masks.setSheetCellMask(state, row, 'column_1', true));
  masks.setSheetCellMask(state, rows[0], 'column_2', true);
  rows[0].column_1 = '';
  const cleaned = masks.normalizeSheetMasks([rows[0]], [columns[0]], state);
  assert.equal(Object.keys(cleaned).length, 0);
  assert.equal(JSON.parse(content.serializeSheetRows([rows[0]], [columns[0]], state)).presentation, undefined);
  masks.setSheetCellMask(state, rows[0], 'column_1', true);
  assert.equal(masks.isSheetCellMasked(state, rows[0], 'column_1'), false);
});

test('multiline cells cannot be converted to single-line password inputs or lose their content', () => {
  const rows = masks.ensureSheetRowIds([{ column_1: 'first\nsecond' }]);
  const state = {};
  masks.setSheetCellMask(state, rows[0], 'column_1', true);
  assert.equal(masks.isSheetCellMasked(state, rows[0], 'column_1'), false);
  const loaded = content.extractSheetState(content.serializeSheetRows(rows, columns, state));
  assert.equal(loaded.rows[0].column_1, 'first\nsecond');
  assert.equal(Object.keys(loaded.maskedCells).length, 0);
});

test('legacy CSV, array and structured notes remain unmasked without extra data columns', () => {
  for (const payload of ['Value,Other\nsecret,plain', [{ Value: 'secret', Other: 'plain' }], { columns, rows: [{ column_1: 'secret' }] }]) {
    const state = content.extractSheetState(payload);
    assert.equal(state.rows[0].column_1, 'secret');
    assert.equal(Object.keys(state.maskedCells).length, 0);
    assert.equal(state.columns.some(column => column.field.startsWith('$')), false);
  }
});

test('malformed or unsupported metadata is ignored, including dangling cells', () => {
  const raw = {
    columns, rows: [{ column_1: '' }],
    presentation: { version: 1, rowIds: ['row-valid'], maskedCells: { 'row-valid': ['column_1', 'missing'], 'row-gone': ['column_1'] } }
  };
  assert.equal(Object.keys(content.extractSheetState(raw).maskedCells).length, 0);
  raw.presentation.version = 2;
  assert.equal(Object.keys(content.extractSheetState(raw).maskedCells).length, 0);
});

function renderedCell() {
  const row = { children: [] };
  const first = {};
  const cell = { parentElement: row, closest() { return this; } };
  row.children = [first, cell];
  row.parentElement = { children: [row] };
  return cell;
}

test('adapter resolves visible sorted/filtered rows through record identity, not model position', () => {
  const cell = renderedCell();
  const record = { column_1: 'sorted record' };
  const target = resolveRenderedSheetCell({ table: [{ column_1: 'not visible' }, record], pageTop: 1, fields: [{ name: 'column_1' }] }, cell);
  assert.equal(target.record, record);
  assert.equal(target.field, 'column_1');
});

test('partially visible masked cells open a usable overlay inside the responsive frame', () => {
  const record = masks.ensureSheetRowIds([{ column_1: 'secret' }])[0];
  const state = {};
  masks.setSheetCellMask(state, record, 'column_1', true);
  for (const frameWidth of [300, 100]) {
    const adapter = Object.create(Adapter.prototype);
    adapter.frame = {
      scrollLeft: 0, scrollTop: 0,
      getBoundingClientRect: () => ({ left: 100, top: 0, width: frameWidth })
    };
    adapter.view = { maskedCells: state, $nextTick() {} };
    adapter.open({
      record, field: 'column_1', rowPosition: 0, columnPosition: 0,
      cell: { getBoundingClientRect: () => ({ left: 350, top: 50, width: 180 }) }
    });
    const style = adapter.view.maskedCellTarget.style;
    assert.ok(parseFloat(style.left) >= 0);
    assert.ok(parseFloat(style.left) + parseFloat(style.width) <= frameWidth);
  }
});

test('masked native textarea editing is intercepted before placeholder text can be written', () => {
  const cell = renderedCell();
  const record = masks.ensureSheetRowIds([{ column_1: 'real secret' }])[0];
  const state = {};
  masks.setSheetCellMask(state, record, 'column_1', true);
  const adapter = Object.create(Adapter.prototype);
  const component = { draft: 'real secret', focus() {} };
  adapter.frame = { contains: () => true };
  adapter.view = {
    maskedCells: state,
    $refs: { sheetEditor: { focused: true, currentCell: cell, table: [record], fields: [{ name: 'column_1' }] }, maskedCell: component },
    $nextTick: callback => callback()
  };
  let opened = false;
  adapter.open = () => { opened = true; };
  let prevented = false;
  const handled = adapter.handleKeydown({
    target: { closest: () => null }, key: 'a', preventDefault() { prevented = true; }, stopImmediatePropagation() {}
  });
  assert.equal(handled, true);
  assert.equal(opened, true);
  assert.equal(prevented, true);
  assert.equal(component.draft, 'a');
  assert.equal(record.column_1, 'real secret');
});

test('native grid clipboard events use raw cell values instead of rendered bullets', () => {
  const adapter = Object.create(Adapter.prototype);
  const clipboard = new Map();
  adapter.view = {
    multiSelectRange: null,
    $refs: { sheetEditor: { currentCell: renderedCell(), table: [{ column_1: 'actual secret' }], fields: [{ name: 'column_1' }] } }
  };
  let prevented = false;
  adapter.onCopy({
    type: 'copy', target: { closest: () => null },
    clipboardData: { setData: (type, value) => clipboard.set(type, value) },
    preventDefault() { prevented = true; }, stopPropagation() {}
  });
  assert.equal(clipboard.get('text/plain'), 'actual secret');
  assert.equal(prevented, true);
});

test('sheet overlay leaves Tab and Enter available to the keyboard reveal button', () => {
  const actions = [];
  const view = { commit: () => actions.push('commit'), $emit: name => actions.push(name) };
  function key(key, button, shiftKey = false) {
    return { key, shiftKey, target: { closest: () => button ? {} : null }, preventDefault: () => actions.push('prevent') };
  }
  maskedComponent.methods.onKeydown.call(view, key('Tab', false));
  maskedComponent.methods.onKeydown.call(view, key('Enter', true));
  maskedComponent.methods.onKeydown.call(view, key('Tab', true, true));
  assert.deepEqual(actions, []);
  maskedComponent.methods.onKeydown.call(view, key('Tab', true));
  assert.deepEqual(actions, ['prevent', 'commit', 'navigate']);
});

function sortedSheet() {
  const rows = masks.ensureSheetRowIds([{ column_1: 'first' }, { column_1: 'second' }, { column_1: 'third' }]);
  const view = {
    ...sheetComponent.methods,
    sheetRows: rows,
    sheetColumns: columns,
    maskedCells: Object.create(null),
    $refs: { sheetEditor: { table: [rows[2], rows[0], rows[1]], pageTop: 0 } },
    finalizeSheetMutation() {},
    focusSheetCell() {},
    clearMultiSelectStyles() {},
    applyMultiSelectStyles() {}
  };
  return view;
}

test('range copy and fill use visible record order and copy mask formatting', () => {
  const view = sortedSheet();
  masks.setSheetCellMask(view.maskedCells, view.sheetRows[2], 'column_1', true);
  view.multiSelectRange = { startRow: 0, endRow: 1, startCol: 0, endCol: 0 };
  assert.equal(view.copyMultiSelection(), 'third\nfirst');
  view.fillHandleAnchor = { row: 0, col: 0 };
  view.fillDragEnd = { row: 1, col: 0 };
  view.finalizeFillDrag();
  assert.equal(view.sheetRows[0].column_1, 'third');
  assert.equal(masks.isSheetCellMasked(view.maskedCells, view.sheetRows[0], 'column_1'), true);
  assert.equal(view.sheetRows[1].column_1, 'second');
});

test('range paste follows sorted records and preserves destination masks', () => {
  const view = sortedSheet();
  masks.setSheetCellMask(view.maskedCells, view.sheetRows[2], 'column_1', true);
  view.pasteMatrixIntoSheet([['new third'], ['new first']], { rowIndex: 2, field: 'column_1' });
  assert.equal(view.sheetRows.length, 3);
  assert.equal(view.sheetRows[2].column_1, 'new third');
  assert.equal(view.sheetRows[0].column_1, 'new first');
  assert.equal(view.sheetRows[1].column_1, 'second');
  assert.equal(masks.isSheetCellMasked(view.maskedCells, view.sheetRows[2], 'column_1'), true);
});
