import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';

const require = createRequire(import.meta.url);
const { parse } = require('@vue/compiler-sfc');
const babel = require('@babel/core');
function load(source, dependencies = {}, globals = {}) {
  const { code } = babel.transformSync(source, {
    babelrc: false, configFile: false, plugins: ['@babel/plugin-transform-modules-commonjs']
  });
  const module = { exports: {} };
  runInNewContext(code, {
    module, exports: module.exports, require: name => dependencies[name] || {},
    process: { env: {} }, AbortController, setTimeout, clearTimeout,
    window: { matchMedia: () => ({ matches: true }) },
    localStorage: { getItem: () => null }, ...globals
  });
  return module.exports;
}
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const component = (path, dependencies = {}, globals = {}) =>
  load(parse(read(path)).descriptor.script.content, {
    '@/services/mobileDetectService': { isTouchScreen: () => false }, ...dependencies
  }, globals).default;
const service = (authFetch, globals) => load(read('../pdfExportService.js'), {
  '@/services/fetchClient': { authFetch }
}, globals);
const dialog = dependencies => component('../../components/editor/PdfExportDialog.vue', {
  '@/services/pdfExportService': dependencies
});
function instance(options, extra = {}) {
  const value = { ...options.data(), ...extra };
  for (const [name, method] of Object.entries(options.methods)) value[name] = method.bind(value);
  return value;
}
const envelope = payload => ({ ok: true, json: async () => ({ success: true, payload }) });
const artifact = { exportId: 'export', expiresAt: new Date(Date.now() + 60000).toISOString() };

test('PDF contract uses credentialed non-replayed POSTs and no content/bucket paths', async () => {
  const calls = [];
  const pdf = service(async (url, init) => { calls.push({ url, init }); return envelope(artifact); });
  await pdf.createPdfExport('note/id');
  await pdf.createPdfExport('note/id', 'confirmation');
  await pdf.storePdfExport('note/id', 'export/id', true);
  assert.equal(calls.length, 3);
  assert.match(calls[0].url, /\/notes\/note%2Fid\/pdf-exports$/);
  assert.match(calls[2].url, /\/export%2Fid\/store$/);
  for (const { init } of calls) {
    assert.equal(init.method, 'POST');
    assert.equal(init.credentials, 'include');
    assert.equal(init.retryOnUnauthorized, false);
    assert.equal(init.cache, 'no-store');
  }
  assert.equal(calls[0].init.body, '{}');
  assert.equal(calls[1].init.body, '{"confirmationToken":"confirmation"}');
  assert.equal(calls[2].init.body, '{"attachToNote":true}');
});

test('download uses PDF POST blob, safe filename and always disposes object URL', async () => {
  const calls = [];
  const link = { click() { calls.push('click'); }, remove() { calls.push('remove'); } };
  const pdf = service(async (url, init) => {
    assert.match(url, /\/download$/);
    assert.equal(init.body, '{}');
    return { ok: true, headers: new Map([['Content-Type', 'application/pdf']]),
      blob: async () => ({ pdf: true }) };
  }, {
    URL: { createObjectURL() { return 'blob:pdf'; }, revokeObjectURL(url) { calls.push(url); } },
    document: { createElement: () => link, body: { appendChild() {} } }
  });
  pdf.savePdfBlob(await pdf.downloadPdfExport('note', 'export'), '../saved:title');
  assert.equal(link.download, '_saved_title.pdf');
  assert.deepEqual(calls, ['click', 'remove', 'blob:pdf']);
  assert.equal(pdf.safePdfFilename('fallback', "attachment; filename*=UTF-8''%D0%A2%D0%B5%D1%81%D1%82.pdf"), 'Тест.pdf');
  assert.equal(pdf.safePdfFilename('saved', "attachment; filename*=UTF-8''%ZZ"), 'saved.pdf');
  assert.equal(pdf.safePdfFilename('CON'), '_CON.pdf');
});

test('masked challenge requires affirmative token submission; close never retries', async () => {
  const calls = [];
  const options = dialog({
    async createPdfExport(id, token) {
      calls.push(token);
      if (!token) throw { status: 409, payload: { code: 'masked_confirmation_required', confirmationToken: 'consent' } };
      return artifact;
    },
    async downloadPdfExport() { calls.push('download'); return {}; },
    savePdfBlob() { calls.push('saved'); }
  });
  const vm = instance(options, { note: { id: 'note' }, $emit: event => calls.push(event) });
  assert.equal(vm.destination, 'download');
  assert.equal(vm.attachToNote, false);
  await vm.run();
  assert.equal(vm.confirmationToken, 'consent');
  assert.equal(calls.length, 1);
  vm.close();
  assert.deepEqual(calls, [undefined, 'close']);
  await vm.run(vm.confirmationToken);
  assert.deepEqual(calls, [undefined, 'close']);
  const confirmed = instance(options, { note: { id: 'note' } });
  await confirmed.run();
  await confirmed.run(confirmed.confirmationToken);
  assert.deepEqual(calls, [undefined, 'close', undefined, 'consent', 'download', 'saved']);
});

test('pending attachment retries reuse the same artifact and never regenerate', async () => {
  let created = 0;
  const stores = [];
  const options = dialog({
    async createPdfExport() { created++; return artifact; },
    async storePdfExport(id, exportId, attach) {
      stores.push({ id, exportId, attach });
      return { stored: true, attached: stores.length > 1, attachmentPending: stores.length === 1 };
    }
  });
  const vm = instance(options, { note: { id: 'note' }, destination: 'store', attachToNote: true, $emit() {} });
  await vm.run();
  assert.equal(vm.resultKey, 'pdf.attachmentPending');
  assert.equal(vm.completed, false);
  await vm.run();
  assert.equal(created, 1);
  assert.equal(vm.completed, true);
  assert.equal(stores.length, 2);
  assert.equal(stores[0].exportId, stores[1].exportId);
  assert.equal(instance(options).attachToNote, false);
});

test('dirty editors, expiry, duplicate clicks and disposed dialogs do not consume artifacts', async () => {
  let resolve;
  let consumed = 0;
  const options = dialog({
    createPdfExport: () => new Promise(done => { resolve = done; }),
    async downloadPdfExport() { consumed++; }
  });
  const vm = instance(options, { note: { id: 'a' }, blocked: true });
  await vm.run();
  assert.equal(vm.errorKey, 'pdf.saveFirst');
  vm.blocked = false;
  const pending = vm.run();
  await vm.run();
  vm.disposed = true;
  resolve(artifact);
  await pending;
  assert.equal(consumed, 0);
  const expired = instance(options, {
    note: { id: 'a' }, artifact: { ...artifact, expiresAt: '2000-01-01' }
  });
  await expired.run();
  assert.equal(expired.errorKey, 'pdf.expired');
  assert.equal(consumed, 0);
});

test('capture Ctrl/Cmd+P suppresses native print and held repeats only for active editors', () => {
  const pdf = service();
  let opened = 0, suppressed = 0;
  const event = { key: 'P', ctrlKey: true,
    preventDefault() { suppressed++; }, stopImmediatePropagation() {} };
  pdf.captureEditorPrint(event, true, () => opened++);
  pdf.captureEditorPrint({ ...event, repeat: true }, true, () => opened++);
  pdf.captureEditorPrint(event, false, () => opened++);
  assert.equal(opened, 1);
  assert.equal(suppressed, 2);
});

test('both FABs share workspace handler; sheet flushes pending cell edits before dirty gating', async () => {
  for (const path of ['Editor.vue', 'SheetEditor.vue']) {
    const source = read(`../../components/editor/${path}`);
    assert.match(source, /\$emit\('open-pdf-export'\)/);
    assert.ok(component(`../../components/editor/${path}`).emits.includes('open-pdf-export'));
  }
  const sheet = component('../../components/editor/SheetEditor.vue');
  const order = [];
  await sheet.methods.preparePdfExport.call({
    ...sheet.methods,
    maskedCellAdapter: { close: () => order.push('masked') },
    $refs: { sheetEditor: { inputBoxShow: true, inputBoxComplete: () => order.push('grid') } },
    $nextTick: async () => order.push('tick')
  });
  assert.deepEqual(order, ['masked', 'grid', 'tick']);
  const workspace = component('../../components/workspace/WorkspaceLayout.vue');
  const messages = [];
  const vm = instance(workspace, {
    $refs: { sheetEditor: { isLoadingNote: false, hasUnsavedChanges: true, async preparePdfExport() {} } },
    showEditor: true, editorInstanceKey: 'sheet', pdfExportBlocked: true,
    $nextTick: async () => {}, $t: key => key
  });
  // Inject the toast dependency separately for the executable handler.
  const gated = component('../../components/workspace/WorkspaceLayout.vue', {
    '@/services/toastService': { toastService: { warning: key => messages.push(key) } }
  });
  await gated.methods.openPdfExport.call(vm);
  assert.equal(vm.pdfExportNote, null);
  assert.deepEqual(messages, ['pdf.saveFirst']);
});

test('switching tabs during sheet flush does not open a dialog for a stale note', async () => {
  const workspace = component('../../components/workspace/WorkspaceLayout.vue');
  let release;
  const vm = {
    pdfExportNote: null, openingPdfExport: false, showEditor: true, editorInstanceKey: 'a',
    $refs: { sheetEditor: { preparePdfExport: () => new Promise(resolve => { release = resolve; }) } },
    $nextTick: async () => {}
  };
  const pending = workspace.methods.openPdfExport.call(vm);
  vm.editorInstanceKey = 'b';
  release();
  await pending;
  assert.equal(vm.pdfExportNote, null);
  assert.equal(vm.openingPdfExport, false);
});

test('failed download requires an explicit retry of its existing artifact; 410 is terminal', async () => {
  let created = 0, downloads = 0;
  const options = dialog({
    async createPdfExport() { created++; return artifact; },
    async downloadPdfExport() { downloads++; throw { status: downloads === 1 ? 500 : 410 }; }
  });
  const vm = instance(options, { note: { id: 'a' } });
  await vm.run();
  assert.equal(downloads, 1);
  assert.equal(vm.errorKey, 'pdf.failed');
  await vm.run();
  await vm.run();
  assert.equal(downloads, 2);
  assert.equal(created, 1);
  assert.equal(vm.errorKey, 'pdf.expired');
});

test('final API busy and consumed errors distinguish explicit retry from terminal unavailability', async () => {
  for (const [status, code, errorKey, terminal] of [
    [429, 'export_busy', 'pdf.busy', false],
    [409, 'export_consumed', 'pdf.expired', true],
    [404, 'export_not_found', 'pdf.expired', true]
  ]) {
    let attempts = 0;
    const options = dialog({
      async downloadPdfExport() { attempts++; throw { status, payload: { code } }; }
    });
    const vm = instance(options, { note: { id: 'a' }, artifact });
    await vm.run();
    assert.equal(vm.errorKey, errorKey);
    assert.equal(vm.expired, terminal);
    await vm.run();
    assert.equal(attempts, terminal ? 1 : 2);
  }
});

test('late note loads from a closed session do not apply or cache responses after reopen', async () => {
  for (const filename of ['Editor.vue', 'SheetEditor.vue']) {
    let activeSession = 1, release;
    const options = component(`../../components/editor/${filename}`, {
      '@/services/noteCacheService': {
        getNoteSession: () => activeSession,
        isNoteSessionActive: (id, session) => session === activeSession,
        getCachedNote: () => null
      }
    });
    const applied = [];
    const vm = {
      id: 'a', editor: {}, loadRequestId: 0, isUnmounted: false,
      noteService: { getNote: () => new Promise(resolve => { release = resolve; }) },
      applyLoadedNote: note => applied.push(note),
      $store: { getters: { editorTabs: [] }, commit: value => applied.push(value) },
      $nextTick: callback => callback()
    };
    const pending = options.methods.loadNote.call(vm, 'a');
    activeSession = 2;
    release({ id: 'a', content: 'late sensitive content' });
    await pending;
    assert.deepEqual(applied, []);
  }
});

test('late save completion cannot update a closed note or another active editor', async () => {
  for (const filename of ['Editor.vue', 'SheetEditor.vue']) {
    let active = true, release;
    const options = component(`../../components/editor/${filename}`, {
      '@/services/noteCacheService': { getNoteSession: () => 1, isNoteSessionActive: () => active },
      '@/services/noteContentService': {
        sanitizeSheetRows: rows => rows, hasSheetContent: () => true,
        serializeSheetRows: () => 'saved', stringifySheetRows: () => 'saved'
      }
    });
    const commits = [];
    const vm = {
      ...options.methods,
      id: 'a', bucketId: 'secret', noteType: 'note', noteTitle: 'Title',
      isUnmounted: false, isLoadingNote: false, savePromise: null,
      mountedTabId: 'a', autoSaveJobId: null, editRevision: 0, autoSaveEnabled: false,
      atomAdapter: { serialize: () => 'saved', text: () => 'saved' },
      sheetRows: [{ A: 'saved' }], sheetColumns: [], maskedCells: {},
      $store: { getters: { id: 'a', activeTabId: 'a' }, commit: value => commits.push(value) },
      noteService: { saveNote: () => new Promise(resolve => { release = resolve; }) },
      $refs: {},
      $nextTick: async () => {}
    };
    vm.$store.getters.content = 'saved';
    const pending = vm.save();
    await new Promise(setImmediate);
    assert.equal(typeof release, 'function');
    active = false;
    release({ ok: true });
    assert.equal(await pending, false);
    assert.equal(commits.some(value => value.type === 'updateName' || value.type === 'updateContent'), false);
  }
});

test('icon imports stay alphabetical and PDF discovery follows attachments on the visible FAB', () => {
  const icons = read('../../../public/index.html').match(/icon_names=([^"]+)/)[1].split(',');
  assert.deepEqual(icons, [...icons].sort());
  const app = read('../../App.vue');
  assert.ok(app.indexOf("id: 'attachments_discovery'") < app.indexOf("id: 'pdf_export_discovery'"));
  assert.match(app, /id: 'pdf_export_discovery',\s+targetSelector: '#create_floating_btn'/);
});
