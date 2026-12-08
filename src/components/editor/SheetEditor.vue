<template>
  <div class="editor sticky-section sheet-editor-shell" v-on:keydown.ctrl.s.prevent="save" @input.capture="markPendingCellEdit">
    <transition name="note-loading-fade">
      <div v-if="isLoadingNote" class="note-loading-overlay">
        <Preloader :message="$t('editor.loading')" />
      </div>
    </transition>

    <div v-if="isNewNoteDraft" id="new-note-type-discovery" class="note-type-section">
      <label class="note-type-label" for="new-sheet-note-type">{{ $t('editor.type') }}</label>
      <select
        id="new-sheet-note-type"
        class="browser-default note-type-select"
        :value="noteType"
        @change="onNewNoteTypeChange($event.target.value)"
      >
        <option value="note">{{ $t('common.note') }}</option>
        <option value="sheet">{{ $t('common.sheet') }}</option>
      </select>
    </div>

    <div class="title-input-section">
      <div class="input-field">
        <input
          id="sheet-title-input"
          v-model="noteTitle"
          type="text"
          class="title-input"
          :placeholder="$t('editor.sheetTitlePlaceholder')"
          :aria-label="$t('editor.sheetTitle')"
        />
      </div>
    </div>

    <div class="row">
      <div class="fixed-action-btn" ref="fab">
        <a id="create_floating_btn" :aria-label="$t('editor.tools')" class="btn-floating btn-large floating-btn-orange toolbar-icon" @click.stop="fabOpen = !fabOpen">
          <span class="material-symbols-outlined fab-icon">table</span>
        </a>
        <ul :class="{ 'fab-open': fabOpen }">
          <li>
            <button @click.stop="save" :aria-label="$t('editor.save')" class="btn-floating floating-btn-orange toolbar-icon">
              <span class="material-symbols-outlined fab-icon">save</span>
            </button>
          </li>
          <li v-if="id">
            <button @click.stop="reloadNote" class="btn-floating floating-btn-orange toolbar-icon" :title="$t('common.reload')">
              <span class="material-symbols-outlined fab-icon">refresh</span>
            </button>
          </li>
          <li v-if="id">
            <button id="attachment-fab-action" @click.stop="$emit('open-attachments')" class="btn-floating floating-btn-orange toolbar-icon" :title="$t('editor.openAttachments')">
              <span class="material-symbols-outlined fab-icon">link</span>
            </button>
          </li>
          <li>
            <button @click.stop="$emit('open-pdf-export')" :disabled="isLoadingNote || $store.getters.errorLoadingNote || $store.getters.isSaving"
              :aria-label="$t('pdf.title')" :title="$t('pdf.title')" class="btn-floating floating-btn-orange toolbar-icon">
              <span class="material-symbols-outlined fab-icon">print</span>
            </button>
          </li>
          <li>
            <button
              @click.stop="toggleAutoSave"
              class="btn-floating toolbar-icon"
              :class="autoSaveEnabled ? 'floating-btn-orange' : 'grey'"
              :title="$t(autoSaveEnabled ? 'editor.autoSaveOn' : 'editor.autoSaveOff')"
            >
              <span class="material-symbols-outlined fab-icon">
                {{ autoSaveEnabled ? 'save_clock' : 'sync_disabled' }}
              </span>
            </button>
          </li>
          <li>
            <button @click.stop="clearAll" :aria-label="$t('editor.clear')" class="btn-floating floating-btn-orange toolbar-icon">
              <span class="material-symbols-outlined fab-icon">clear_all</span>
            </button>
          </li>
        </ul>
      </div>
    </div>

    <SheetMaskToolbarComponent :disabled="!canFormatSheetCells" @mask="formatSheetSelection" />
    <div class="row background sheet-background">
      <div class="sheet-frame" ref="sheetFrame"
        :class="{ 'sheet-has-masks': Object.keys(maskedCells).length > 0 }"
        @contextmenu.capture.prevent="openContextMenu($event)"
        @mousedown="onSheetMouseDown($event)"
        @mousemove="onSheetMouseMove($event)"
        @mouseup="onSheetMouseUp($event)"
      >
        <vue-excel-editor
          :key="sheetGridVersion"
          :localized-label="sheetLabels"
          ref="sheetEditor"
          v-model="sheetRows"
          class="sheet-grid"
          filter-row
          no-paging
          no-mass-update
          disable-panel-setting
          disable-panel-filter
          enter-to-south
          :height="sheetEditorHeight"
          :readonly="Boolean(maskedCellTarget)"
          width="100%"
          @update="onSheetChanged"
          @delete="onSheetChanged"
          @select="onSheetRowSelection"
          @cell-focus="onSheetCellFocus"
          @setting="onSheetSettingChange"
        >
          <vue-excel-column
            v-for="(column, index) in sheetColumns"
            :key="column.field"
            :field="column.field"
            :label="column.label"
            type="string"
            width="180px"
            :auto-fill-width="index === sheetColumns.length - 1"
            :to-text="formatSheetCell"
          />
        </vue-excel-editor>
        <SheetMaskedCellComponent
          v-if="maskedCellTarget && maskedCellRecord"
          :key="`${maskedCellTarget.rowId}-${maskedCellTarget.field}`"
          ref="maskedCell"
          :model-value="`${maskedCellRecord[maskedCellTarget.field] ?? ''}`"
          :label="maskedCellLabel"
          :style="maskedCellTarget.style"
          @commit="commitMaskedCell"
          @navigate="navigateMaskedCell"
          @close="closeMaskedCell"
        />

        <!-- Fill handle -->
        <div
          v-if="fillHandlePosition"
          class="sheet-fill-handle"
          :style="fillHandlePosition"
          @mousedown.stop.prevent="onFillHandleMouseDown"
        ></div>

        <div
          v-if="contextMenuVisible"
          class="sheet-context-menu"
          :style="{ top: contextMenuTop + 'px', left: contextMenuLeft + 'px' }"
        >
          <button type="button" class="sheet-context-menu-item" :disabled="!canUndoSheetChange" @click="contextMenuUndo">{{ $t('sheet.undo') }}</button>
          <button type="button" class="sheet-context-menu-item" :disabled="!canFormatSheetCells" @click="formatSheetSelection(true)">{{ $t('sheet.mask') }}</button>
          <button type="button" class="sheet-context-menu-item" :disabled="!canFormatSheetCells" @click="formatSheetSelection(false)">{{ $t('sheet.unmask') }}</button>
          <div class="sheet-context-menu-divider"></div>
          <button type="button" class="sheet-context-menu-item" :disabled="!canInsertRowHere" @click="contextMenuAddRowHere">{{ $t('sheet.addRowHere') }}</button>
          <button type="button" class="sheet-context-menu-item" @click="contextMenuAddRowAtEnd">{{ $t('sheet.addRowEnd') }}</button>
          <button type="button" class="sheet-context-menu-item" @click="contextMenuAddColumn">{{ $t('sheet.addColumn') }}</button>
          <template v-if="showDeleteActions">
            <div class="sheet-context-menu-divider"></div>
            <button v-if="hasSelectedRows" type="button" class="sheet-context-menu-item" @click="contextMenuDeleteRows">{{ $t('sheet.deleteRows') }}</button>
            <button v-if="hasSelectedColumn" type="button" class="sheet-context-menu-item" @click="contextMenuDeleteColumn">{{ $t('sheet.deleteColumn') }}</button>
          </template>
          <template v-if="multiSelectRange">
            <div class="sheet-context-menu-divider"></div>
            <button type="button" class="sheet-context-menu-item" @click="deleteMultiSelection">{{ $t('sheet.deleteSelection') }}</button>
          </template>
          <div class="sheet-context-menu-divider"></div>
          <button type="button" class="sheet-context-menu-item" @click="contextMenuCopy">{{ $t('sheet.copy') }}</button>
          <button type="button" class="sheet-context-menu-item" @click="contextMenuPaste">{{ $t('sheet.paste') }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import { t } from '@/i18n';
import { createSheetLabels } from '@/i18n/editorLabels';
import NoteService from '@/services/noteService';
import Preloader from '@/components/molecules/Preloader';
import { toastService } from '@/services/toastService';
import { cacheNote, clearNoteCache, getCachedNote, getNoteSession, isNoteSessionActive } from '@/services/noteCacheService';
import SheetMaskedCellComponent from './components/SheetMaskedCellComponent.vue';
import SheetMaskToolbarComponent from './components/SheetMaskToolbarComponent.vue';
import SheetMaskedCellAdapter, { resolveRenderedSheetCell } from './adapters/sheetMaskedCellAdapter';
import {
  SHEET_ROW_ID, SHEET_MASK_TEXT, ensureSheetRowIds, isSheetCellMasked,
  normalizeSheetMasks, setSheetCellMask
} from '@/services/sheetMaskService';
import {
  countSheetCellCharacters,
  createEmptySheetState,
  extractSheetState,
  hasSheetContent,
  isUrl,
  normalizeNoteType,
  parseDelimitedText,
  parseDelimitedTextMatrix,
  resolveNoteType,
  sanitizeSheetRows,
  serializeSheetRows,
  SHEET_INITIAL_ROW_COUNT,
  SHEET_MAX_ROW_COUNT,
  SHEET_INITIAL_COLUMN_COUNT,
  SHEET_MAX_COLUMN_COUNT,
  SHEET_COLUMN_EXPANSION_THRESHOLD,
  stringifySheetRows,
  trimSheetRowsToContent,
  trimSheetColumnsToContent
} from '@/services/noteContentService';

const SHEET_EDITOR_OFFSET = 320;
const SHEET_EDITOR_MIN_HEIGHT = 360;
const AUTO_SAVE_INTERVAL_MS = 300000;
const AUTO_SAVE_DEBOUNCE_MS = 5000;
const SHEET_UNDO_SNAPSHOT_LIMIT = 50;

export default {
  name: 'SheetEditor',
  components: {
    Preloader, SheetMaskedCellComponent, SheetMaskToolbarComponent
  },
  emits: ['note-saved', 'open-attachments', 'open-pdf-export'],
  computed: {
    sheetLabels: createSheetLabels,
    id: {
      get() {
        return this.$store.getters.id;
      },
      set(id) {
        this.$store.commit({ type: 'updateId', id });
      }
    },
    bucketId() {
      return this.$store.getters.bucketUuid;
    },
    canInsertRowHere() {
      return this.resolveContextRowIndex() >= 0;
    },
    canUndoSheetChange() {
      return this.undoSnapshots.length > 1;
    },
    maskedCellRecord() {
      return this.maskedCellTarget
        ? this.sheetRows.find(row => row[SHEET_ROW_ID] === this.maskedCellTarget.rowId)
        : null;
    },
    maskedCellLabel() {
      const target = this.maskedCellTarget;
      if (!target) return t('sheet.maskedCell');
      const label = this.sheetColumns.find(column => column.field === target.field)?.label || target.field;
      return t('sheet.maskedCellLabel', { row: target.rowPosition + 1, label });
    },
    canFormatSheetCells() {
      return !this.isLoadingNote && !this.hasSelectedColumn && !this.hasSelectedRows && Boolean(
        this.maskedCellTarget || this.multiSelectRange || (this.contextMenuVisible && this.contextMenuTarget?.type === 'cell') || this.hasFocusedCell
      );
    },
    hasSelectedColumn() {
      return Number.isInteger(this.selectedColumnIndex);
    },
    hasSelectedRows() {
      return this.selectedRowIndexes.length > 0;
    },
    noteType() {
      return this.$store.getters.noteType;
    },
    showDeleteActions() {
      return this.hasSelectedRows || this.hasSelectedColumn;
    },
    isNewNoteDraft() {
      return this.id === '';
    }
  },
  watch: {
    hasUnsavedChanges: {
      handler(value) {
        if (!this.isUnmounted && this.ownsEditorState()) this.$store.commit('setEditorHasUnsavedChanges', value);
      },
      immediate: true,
      flush: 'sync'
    },
    id(newId, oldId) {
      if (this.isUnmounted || !this.ownsEditorState() || newId === this.finalizedDraftId) return;
      if (newId === oldId) {
        return;
      }

      if (newId === '') {
        this.loadRequestId += 1;
        this.isLoadingNote = false;
        this.resetSheetDraft();
        return;
      }

      if (!this.applyPrefetchedNote(newId)) {
        this.loadNote(newId);
      }
      this.isProgrammaticTitleUpdate = true;
      this.noteTitle = this.$store.getters.name;
      this.isProgrammaticTitleUpdate = false;
    },
    noteTitle: {
      handler() {
        if (!this.isProgrammaticTitleUpdate && !this.isLoadingNote) {
          this.markEdited();
          this.triggerDebouncedAutoSave();
        }
      },
      flush: 'sync'
    }
  },
  data() {
    const initialState = createEmptySheetState();

    return {
      noteService: null,
      noteTitle: '',
      autoSaveDebounceTimer: null,
      autoSaveEnabled: localStorage.getItem('autoSaveEnabled') !== 'false',
      hasUnsavedChanges: false,
      isProgrammaticTitleUpdate: false,
      isLoadingNote: false,
      loadRequestId: 0,
      isUnmounted: false,
      navigationPending: false,
      savePromise: null,
      editRevision: 0,
      finalizedDraftId: null,
      mountedTabId: this.$store.getters.activeTabId,
      autoSaveJobId: null,
      fabOpen: false,
      isApplyingSnapshot: false,
      sheetColumns: initialState.columns,
      sheetGridVersion: 0,
      sheetRows: initialState.rows,
      maskedCells: Object.create(null),
      maskedCellTarget: null,
      hasFocusedCell: false,
      sheetEditorHeight: '560px',
      undoSnapshots: [],
      selectedRowIndexes: [],
      selectedColumnIndex: null,
      contextMenuVisible: false,
      contextMenuTop: 0,
      contextMenuLeft: 0,
      contextMenuTarget: null,
      // Multiselect state
      multiSelectRange: null, // { startRow, startCol, endRow, endCol }
      isMultiSelecting: false,
      multiSelectAnchor: null, // { row, col }
      // Fill handle state
      isFillDragging: false,
      fillHandleAnchor: null, // { row, col }
      fillDragEnd: null, // { row, col }
      fillHandlePosition: null
    };
  },
  beforeRouteEnter(to, from, next) {
    next(vm => {
      if (vm.$store.getters.loggedIn === false) {
        toastService.show(t('editor.loginRequired'));
        vm.$router.push('/');
      }
    });
  },
  mounted() {
    window.addEventListener('beforeunload', this.handleBeforeUnload);
    document.addEventListener('click', this.handleClickOutsideFab);
    document.addEventListener('click', this.closeContextMenu);
    // Capture phase lets the sheet override vue3-excel-editor's window-level shortcuts when needed.
    window.addEventListener('keydown', this.handleSheetKeydown, true);
    window.addEventListener('resize', this.updateSheetEditorHeight);
    this.updateSheetEditorHeight();

    const savedAutoSave = localStorage.getItem('autoSaveEnabled');
    this.autoSaveEnabled = savedAutoSave !== 'false';
    this.$store.commit({ type: 'updateAutoSaveEnabled', autoSaveEnabled: this.autoSaveEnabled });

    this.noteService = new NoteService();
    this.runAutoSaveJob();
    this.syncSheetMetrics();
    this.initializeUndoHistory();

    if (this.id !== '') {
      if (!this.applyPrefetchedNote(this.id)) {
        this.loadNote(this.id);
      }
    }

    this.$nextTick(() => {
      if (this.isUnmounted) return;
      this.maskedCellAdapter = new SheetMaskedCellAdapter(this);
      this.attachSheetScrollListener();
      this.attachSheetPasteListener();
    });
  },
  beforeUnmount() {
    if (this.ownsEditorState()) {
      this.$store.commit('setEditorHasUnsavedChanges', false);
      this.$store.commit({ type: 'updateIsSaving', isSaving: false });
      this.$store.commit({ type: 'updateIntervalId', autoSaveJobId: 0 });
    }
    this.isUnmounted = true;
    window.removeEventListener('beforeunload', this.handleBeforeUnload);
    this.maskedCellAdapter?.destroy();
    this.undoSnapshots = [];
    this.sheetRows = [];
    this.maskedCells = Object.create(null);
    this.noteTitle = '';
    this.loadRequestId += 1;
    document.removeEventListener('click', this.handleClickOutsideFab);
    document.removeEventListener('click', this.closeContextMenu);
    window.removeEventListener('keydown', this.handleSheetKeydown, true);
    window.removeEventListener('resize', this.updateSheetEditorHeight);
    this.detachSheetScrollListener();
    this.detachSheetPasteListener();

    if (this.autoSaveDebounceTimer) {
      clearTimeout(this.autoSaveDebounceTimer);
      this.autoSaveDebounceTimer = null;
    }

    clearInterval(this.autoSaveJobId);
  },
  methods: {
    ownsEditorState() {
      return this.$store.getters.activeTabId === this.mountedTabId &&
        (this.autoSaveJobId === null || this.$store.getters.autoSaveJobId === this.autoSaveJobId);
    },
    markEdited() {
      if (this.isUnmounted) return;
      this.editRevision += 1;
      this.hasUnsavedChanges = true;
    },
    handleBeforeUnload(event) {
      if (this.isUnmounted || (!this.hasUnsavedChanges && !this.savePromise)) return;
      event.preventDefault();
      event.returnValue = '';
    },
    suspendAutoSave() {
      clearTimeout(this.autoSaveDebounceTimer);
      this.autoSaveDebounceTimer = null;
    },
    async flushPendingEdits() {
      if (this.isUnmounted) return;
      this.maskedCellAdapter?.close();
      const grid = this.$refs.sheetEditor;
      if (grid?.inputBoxShow || grid?.inputBoxChanged) grid.inputBoxComplete();
      await this.$nextTick();
    },
    preparePdfExport() {
      return this.flushPendingEdits();
    },
    savedRevision() {
      return JSON.stringify([this.noteTitle, this.noteType,
        serializeSheetRows(this.sheetRows, this.sheetColumns, this.maskedCells)]);
    },
    markPendingCellEdit(event) {
      if (!this.isLoadingNote && event.target?.matches('.input-box, .sheet-masked-cell-component input')) {
        this.markEdited();
      }
    },
    consumePrefetchedNote(noteId) {
      const prefetchedNote = this.$store.getters.prefetchedNote;
      if (!prefetchedNote || prefetchedNote.id !== noteId) {
        return null;
      }

      this.$store.commit({ type: 'clearPrefetchedNote' });
      return prefetchedNote;
    },
    applyLoadedNote(note, cacheResponse = false) {
      if (this.isUnmounted || (note.id && note.id !== this.id)) return;
      this.$store.commit({ type: 'setNoteMetadata', note: { ...note, id: note.id || this.id } });
      this.$store.commit({ type: 'updateNoteType', noteType: resolveNoteType(note) });
      const sheetState = extractSheetState(note.content);
      this.maskedCellAdapter?.close(false);
      this.maskedCells = sheetState.maskedCells;
      this.hasFocusedCell = false;
      this.multiSelectRange = null;
      this.contextMenuTarget = null;
      const trimmedColumns = trimSheetColumnsToContent(sheetState.rows, sheetState.columns);
      const trimmedRows = trimSheetRowsToContent(sheetState.rows, trimmedColumns);
      this.sheetColumns = trimmedColumns;
      // The grid caches column labels on creation, including its initial blank columns.
      this.sheetGridVersion++;
      this.sheetRows = trimmedRows.length > 0 ? trimmedRows : [this.createEmptyRow()];
      this.syncSheetMetrics();
      this.selectedColumnIndex = null;
      this.selectedRowIndexes = [];
      this.initializeUndoHistory();
      this.$store.commit({ type: 'updateIfError', error: false });
      this.$store.commit({ type: 'updateName', name: note.humanName });
      const noteDate = note.timestamp || note.lastModifiedDate || note.dateModified || note.modifiedAt || note.updatedAt || note.date;
      if (noteDate) {
        this.$store.commit({ type: 'updateLastSavedAt', lastSavedAt: noteDate });
      }
      this.isProgrammaticTitleUpdate = true;
      this.noteTitle = note.humanName;
      this.isProgrammaticTitleUpdate = false;
      this.hasUnsavedChanges = false;
      if (cacheResponse) {
        cacheNote({ ...note, id: note.id || this.id });
      }
    },
    applyPrefetchedNote(noteId) {
      if (!noteId) {
        return false;
      }

      const prefetchedNote = this.consumePrefetchedNote(noteId);
      if (!prefetchedNote) {
        return false;
      }

      this.isLoadingNote = true;
      this.applyLoadedNote(prefetchedNote, true);
      this.$nextTick(() => {
        if (this.isUnmounted || this.id !== noteId) return;
        this.isLoadingNote = false;
        this.hasUnsavedChanges = false;
        if (this.autoSaveDebounceTimer) {
          clearTimeout(this.autoSaveDebounceTimer);
          this.autoSaveDebounceTimer = null;
        }
      });
      return true;
    },
    handleClickOutsideFab(event) {
      if (this.fabOpen && this.$refs.fab && !this.$refs.fab.contains(event.target)) {
        this.fabOpen = false;
      }
    },
    updateSheetEditorHeight() {
      this.sheetEditorHeight = `${Math.max(window.innerHeight - SHEET_EDITOR_OFFSET, SHEET_EDITOR_MIN_HEIGHT)}px`;
    },
    resetSheetDraft() {
      const initialState = createEmptySheetState();
      this.sheetColumns = initialState.columns;
      this.sheetRows = initialState.rows;
      this.maskedCellAdapter?.close(false);
      this.maskedCells = Object.create(null);
      this.hasFocusedCell = false;
      this.multiSelectRange = null;
      this.contextMenuTarget = null;
      this.selectedColumnIndex = null;
      this.selectedRowIndexes = [];
      this.noteTitle = '';
      this.hasUnsavedChanges = false;
      this.$store.commit({ type: 'updateContent', content: '' });
      this.$store.commit({ type: 'setCharactersCount', count: 0 });
      this.$store.commit({ type: 'updateLastSavedAt', lastSavedAt: null });
      this.initializeUndoHistory();
    },
    syncSheetMetrics() {
      if (this.isUnmounted) return;
      const normalizedRows = sanitizeSheetRows(this.sheetRows, this.sheetColumns);
      this.sheetRows = normalizedRows.length > 0 ? normalizedRows : [this.createEmptyRow()];
      ensureSheetRowIds(this.sheetRows);
      this.sheetRows.forEach(row => { row.$id = `grid-${row[SHEET_ROW_ID]}`; });
      this.maskedCells = normalizeSheetMasks(this.sheetRows, this.sheetColumns, this.maskedCells);
      this.$store.commit({ type: 'updateContent', content: serializeSheetRows(this.sheetRows, this.sheetColumns, this.maskedCells) });
      this.$store.commit({ type: 'setCharactersCount', count: countSheetCellCharacters(this.sheetRows, this.sheetColumns) });
      this.$nextTick(() => this.$refs.sheetEditor?.refresh());
    },
    initializeUndoHistory() {
      this.undoSnapshots = [];
      this.recordUndoSnapshot(true);
      this.$nextTick(() => {
        this.applySelectedColumnStyles();
      });
    },
    buildSheetSnapshot() {
      return {
        columns: this.sheetColumns.map(column => ({ ...column })),
        rows: sanitizeSheetRows(this.sheetRows, this.sheetColumns).map(row => ({ ...row })),
        maskedCells: JSON.parse(JSON.stringify(this.maskedCells))
      };
    },
    recordUndoSnapshot(force = false) {
      if (this.isApplyingSnapshot) return;
      const snapshot = this.buildSheetSnapshot();
      const serializedSnapshot = JSON.stringify(snapshot);
      const lastSnapshot = this.undoSnapshots[this.undoSnapshots.length - 1];
      if (!force && lastSnapshot && JSON.stringify(lastSnapshot) === serializedSnapshot) {
        return;
      }
      this.undoSnapshots.push(snapshot);
      if (this.undoSnapshots.length > SHEET_UNDO_SNAPSHOT_LIMIT) {
        this.undoSnapshots.shift();
      }
    },
    restoreUndoSnapshot(snapshot) {
      if (!snapshot) return;
      this.isApplyingSnapshot = true;
      this.maskedCellAdapter?.close(false);
      this.selectedColumnIndex = null;
      this.sheetColumns = (snapshot.columns || []).map(column => ({ ...column }));
      this.sheetRows = (snapshot.rows || []).map(row => ({ ...row }));
      this.maskedCells = snapshot.maskedCells || Object.create(null);
      this.syncSheetMetrics();
      this.markEdited();
      this.clearSheetRowSelection();
      this.triggerDebouncedAutoSave();
      this.$nextTick(() => {
        this.isApplyingSnapshot = false;
        this.applySelectedColumnStyles();
      });
    },
    undoSheetChange() {
      if (!this.canUndoSheetChange) {
        return;
      }
      this.undoSnapshots = this.undoSnapshots.slice(0, -1);
      this.restoreUndoSnapshot(this.undoSnapshots[this.undoSnapshots.length - 1]);
    },
    handleSheetKeydown(event) {
      if (this.maskedCellAdapter?.isOverlayTarget(event.target)
        && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        event.stopImmediatePropagation();
        this.$refs.maskedCell?.commit();
        this.save();
        return;
      }
      if (this.maskedCellAdapter?.handleKeydown(event)) return;
      const editor = this.$refs.sheetEditor;
      const frame = this.$refs.sheetFrame;
      if (!editor || !frame) return;
      const target = event.target;
      const isSheetTarget = target instanceof Node && frame.contains(target);
      if (!isSheetTarget && !editor.focused && !this.contextMenuVisible) {
        return;
      }

      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        event.stopPropagation();
        this.undoSheetChange();
        return;
      }

      if ((event.ctrlKey || event.metaKey) && ['c', 'x'].includes(event.key.toLowerCase()) && !editor.inputBoxShow) {
        event.preventDefault();
        event.stopImmediatePropagation();
        const target = resolveRenderedSheetCell(editor, editor.currentCell);
        const text = this.multiSelectRange ? this.copyMultiSelection() : target ? `${target.record[target.field] ?? ''}` : '';
        navigator.clipboard.writeText(text).then(() => {
          if (event.key.toLowerCase() !== 'x') return;
          if (this.multiSelectRange) this.deleteMultiSelection();
          else if (target) {
            target.record[target.field] = '';
            this.finalizeSheetMutation({ checkRowExpansion: false });
          }
        }).catch(() => toastService.error(t('sheet.copyFailed')));
        return;
      }

      if (editor.inputBoxShow && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
        event.stopPropagation();
        return;
      }

      if (editor.inputBoxShow || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }

      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (this.multiSelectRange) {
          event.preventDefault();
          event.stopPropagation();
          this.deleteMultiSelection();
          return;
        }
        if (this.hasSelectedColumn) {
          event.preventDefault();
          event.stopPropagation();
          this.deleteSelectedColumn();
          return;
        }
        if (this.hasSelectedRows) {
          event.preventDefault();
          event.stopPropagation();
          this.deleteSelectedRows();
        }
      }
    },
    createEmptyRow(columns = this.sheetColumns) {
      return columns.reduce((record, column) => {
        record[column.field] = '';
        return record;
      }, {});
    },
    applySelectedColumnStyles() {
      const table = this.getSheetTableElement();
      if (!table) return;
      table.querySelectorAll('.sheet-selected-column').forEach(cell => {
        cell.classList.remove('sheet-selected-column');
      });
      if (!Number.isInteger(this.selectedColumnIndex)) {
        return;
      }
      const columnNumber = this.selectedColumnIndex + 2;
      table.querySelectorAll(`tr > *:nth-child(${columnNumber})`).forEach(cell => {
        cell.classList.add('sheet-selected-column');
      });
    },
    onSheetCellFocus(event) {
      this.hasFocusedCell = true;
      if (!this.contextMenuVisible) this.contextMenuTarget = null;
      this.maskedCellAdapter?.onCellFocus(event);
      if (this.selectedColumnIndex !== null) {
        this.selectedColumnIndex = null;
        this.$nextTick(() => {
          this.applySelectedColumnStyles();
        });
      }
      this.$nextTick(() => {
        this.updateFillHandlePosition();
      });
    },
    onSheetRowSelection() {
      const editor = this.$refs.sheetEditor;
      this.selectedRowIndexes = editor?.selected
        ? Object.keys(editor.selected).map(index => this.findSheetRecordIndex(editor.table[Number(index)]))
          .filter(index => index >= 0).sort((a, b) => a - b)
        : [];
      if (this.selectedRowIndexes.length > 0 && this.selectedColumnIndex !== null) {
        this.selectedColumnIndex = null;
      }
      this.$nextTick(() => {
        this.applySelectedColumnStyles();
      });
    },
    onNewNoteTypeChange(noteType) {
      const normalizedType = normalizeNoteType(noteType);
      if (normalizedType === this.noteType) {
        return;
      }

      this.$store.commit('resetInactivityCounter');
      this.$store.commit({ type: 'updateNoteType', noteType: normalizedType });
      this.$store.commit({ type: 'updateDraftNoteType', noteType: normalizedType });
      this.$store.commit({ type: 'updateContent', content: '' });
      this.$store.commit({ type: 'setCharactersCount', count: 0 });
      this.hasUnsavedChanges = false;
    },
    onSheetChanged() {
      if (this.isUnmounted) return;
      if (this.isLoadingNote) {
        return;
      }
      this.finalizeSheetMutation();
    },
    finalizeSheetMutation({ checkRowExpansion = true } = {}) {
      if (this.isUnmounted) return;
      this.sheetRows = sanitizeSheetRows(this.sheetRows, this.sheetColumns);
      this.$store.commit('resetInactivityCounter');
      this.syncSheetMetrics();
      if (checkRowExpansion) {
        this.checkRowExpansion();
      }
      this.recordUndoSnapshot();
      this.markEdited();
      this.triggerDebouncedAutoSave();
      this.$nextTick(() => {
        this.applySelectedColumnStyles();
      });
    },
    formatSheetCell(value, record, field) {
      return isSheetCellMasked(this.maskedCells, record, field.name) ? SHEET_MASK_TEXT : value;
    },
    closeMaskedCell() {
      this.maskedCellAdapter?.close();
    },
    commitMaskedCell(value) {
      if (this.isApplyingSnapshot || this.isLoadingNote) return;
      const row = this.maskedCellRecord;
      if (!row || !this.maskedCellTarget || row[this.maskedCellTarget.field] === value) return;
      row[this.maskedCellTarget.field] = value;
      this.finalizeSheetMutation({ checkRowExpansion: false });
      if (!value) {
        const target = this.maskedCellTarget;
        this.$nextTick(() => {
          if (this.maskedCellTarget === target) this.maskedCellAdapter?.close(false);
        });
      }
    },
    navigateMaskedCell({ key, backwards }) {
      const target = this.maskedCellTarget;
      if (!target) return;
      const direction = backwards ? -1 : 1;
      const row = target.rowPosition + (key === 'Enter' ? direction : 0);
      const col = target.columnPosition + (key === 'Tab' ? direction : 0);
      this.closeMaskedCell();
      this.$nextTick(() => this.focusSheetCell(
        Math.max(0, Math.min(row, this.sheetRows.length - 1)),
        Math.max(0, Math.min(col, this.sheetColumns.length - 1))
      ));
    },
    formatSheetSelection(masked) {
      this.$refs.maskedCell?.commit();
      ensureSheetRowIds(this.sheetRows);
      const editor = this.$refs.sheetEditor;
      const cells = [];
      if (this.multiSelectRange) {
        const range = this.multiSelectRange;
        for (let r = range.startRow; r <= range.endRow; r++) {
          for (let c = range.startCol; c <= range.endCol; c++) {
            const record = this.getSheetRecordAtPosition(r);
            const field = editor.fields[c]?.name;
            if (record && field) cells.push({ record, field });
          }
        }
      } else if (this.contextMenuVisible && this.contextMenuTarget?.type === 'cell') {
        const target = this.contextMenuTarget;
        const record = this.getSheetRecordAtPosition(target.rowIndex);
        if (record) cells.push({ record, field: target.field });
      } else if (this.maskedCellRecord) {
        cells.push({ record: this.maskedCellRecord, field: this.maskedCellTarget.field });
      } else {
        const target = resolveRenderedSheetCell(editor, editor.currentCell);
        if (target) cells.push(target);
      }
      cells.forEach(({ record, field }) => setSheetCellMask(this.maskedCells, record, field, masked));
      if (masked && cells.some(({ record, field }) => /[\r\n]/.test(`${record[field] ?? ''}`))) {
        toastService.warning(t('sheet.singleLine'));
      }
      this.maskedCellAdapter?.close(false);
      this.closeContextMenu();
      if (cells.length) this.finalizeSheetMutation({ checkRowExpansion: false });
    },
    onSheetSettingChange(setting) {
      if (!setting || !Array.isArray(setting.fields) || setting.fields.length === 0) {
        return;
      }

      const nextColumns = this.sheetColumns.map(column => {
        const matchingField = setting.fields.find(field => field.name === column.field);
        return matchingField ? { ...column, label: matchingField.label || column.label } : column;
      });
      const labelsChanged = nextColumns.some((column, index) => column.label !== this.sheetColumns[index]?.label);

      if (!labelsChanged) {
        return;
      }

      this.sheetColumns = nextColumns;
      this.finalizeSheetMutation({ checkRowExpansion: false });
    },
    addSheetRow() {
      this.sheetRows = [...sanitizeSheetRows(this.sheetRows, this.sheetColumns), this.createEmptyRow()];
      this.finalizeSheetMutation({ checkRowExpansion: false });
    },
    addSheetRowHere() {
      const targetRowIndex = this.resolveContextRowIndex();
      if (targetRowIndex < 0) {
        this.addSheetRow();
        return;
      }
      const targetColumnIndex = this.resolveContextColumnIndex();
      const sanitizedRows = sanitizeSheetRows(this.sheetRows, this.sheetColumns);
      const insertIndex = Math.min(targetRowIndex + 1, sanitizedRows.length);
      this.sheetRows = [
        ...sanitizedRows.slice(0, insertIndex),
        this.createEmptyRow(),
        ...sanitizedRows.slice(insertIndex)
      ];
      this.finalizeSheetMutation({ checkRowExpansion: false });
      this.focusSheetCell(insertIndex, targetColumnIndex);
    },
    addSheetColumn() {
      if (this.sheetColumns.length >= SHEET_MAX_COLUMN_COUNT) return;
      const nextColumnIndex = this.sheetColumns.length + 1;
      const nextColumn = {
        field: `column_${nextColumnIndex}`,
        label: `Column ${nextColumnIndex}`
      };

      this.sheetColumns = [...this.sheetColumns, nextColumn];
      this.sheetRows = sanitizeSheetRows(this.sheetRows, this.sheetColumns)
        .map(row => ({ ...row, [nextColumn.field]: '' }));
      this.finalizeSheetMutation({ checkRowExpansion: false });
    },
    buildSheetColumn(columnCount) {
      const nextIndex = columnCount + 1;
      return {
        field: `column_${nextIndex}`,
        label: `Column ${nextIndex}`
      };
    },
    focusSheetCell(rowIndex, columnIndex = 0) {
      this.$nextTick(() => {
        const editor = this.$refs.sheetEditor;
        if (!editor || typeof editor.moveTo !== 'function') return;
        editor.moveTo(Math.max(rowIndex, 0), Math.max(columnIndex, 0));
      });
    },
    loadNote(noteId, { useCache = true } = {}) {
      const session = getNoteSession(noteId);
      const requestId = ++this.loadRequestId;
      this.isLoadingNote = true;
      const cachedNote = useCache && this.$store.getters.editorTabs.some(tab => tab.id === noteId && tab.pinned)
        ? getCachedNote(noteId) : null;
      if (cachedNote) {
        this.applyLoadedNote(cachedNote);
      }
      const request = cachedNote ? Promise.resolve(cachedNote) : this.noteService.getNote(noteId);
      return request
        .then(note => {
          if (this.isUnmounted || this.id !== noteId || !isNoteSessionActive(noteId, session) || requestId !== this.loadRequestId) {
            return;
          }
          if (!cachedNote) this.applyLoadedNote(note, true);
        })
        .catch(() => {
          if (this.isUnmounted || this.id !== noteId || !isNoteSessionActive(noteId, session) || requestId !== this.loadRequestId) {
            return;
          }
          this.$store.commit({ type: 'updateIfError', error: true });
          if (!cachedNote) {
            toastService.error(t('editor.loadError'));
          }
        })
        .finally(() => {
          if (this.isUnmounted || this.id !== noteId || !isNoteSessionActive(noteId, session) || requestId !== this.loadRequestId) {
            return;
          }
          this.$nextTick(() => {
            if (this.isUnmounted || this.id !== noteId || !isNoteSessionActive(noteId, session) || requestId !== this.loadRequestId) return;
            this.isLoadingNote = false;
            this.hasUnsavedChanges = false;
            if (this.autoSaveDebounceTimer) {
              clearTimeout(this.autoSaveDebounceTimer);
              this.autoSaveDebounceTimer = null;
            }
          });
        });
    },
    reloadNote() {
        if (!this.id) {
          return;
        }

        clearNoteCache(this.id);
        return this.loadNote(this.id, { useCache: false });
    },
    save() {
      if (this.savePromise) return this.savePromise;
      if (this.isUnmounted || this.isLoadingNote || !this.ownsEditorState()) return Promise.resolve(false);
      this.suspendAutoSave();
      let ownerId = this.id;
      let session = getNoteSession(ownerId);
      let ownerTabId = this.$store.getters.activeTabId;
      const ownerBucketId = this.bucketId;
      const ownerTimeout = this.$store.getters.lastTimeoutClearedAt;
      const canApply = () => !this.isUnmounted && this.ownsEditorState() && this.id === ownerId &&
        this.$store.getters.activeTabId === ownerTabId && this.bucketId === ownerBucketId &&
        this.$store.getters.lastTimeoutClearedAt === ownerTimeout &&
        (!ownerId || isNoteSessionActive(ownerId, session));
      this.$store.commit({ type: 'updateIsSaving', isSaving: true });
      const promise = Promise.resolve().then(async () => {
        await this.flushPendingEdits();
        if (!canApply()) return false;
        const titleValue = this.noteTitle?.trim();
        if (!titleValue) {
          toastService.warning(t('editor.addTitle'));
          return false;
        }
        const normalizedRows = sanitizeSheetRows(this.sheetRows, this.sheetColumns);
        if (!hasSheetContent(normalizedRows, this.sheetColumns)) {
          toastService.warning(t('editor.addSheetData'));
          return false;
        }
        this.sheetRows = normalizedRows;
        const noteType = this.noteType;
        const content = serializeSheetRows(normalizedRows, this.sheetColumns, this.maskedCells);
        const rawContent = stringifySheetRows(normalizedRows, this.sheetColumns);
        const revision = this.editRevision;
        const snapshot = this.savedRevision();
        const creating = !ownerId;
        const response = await (creating
          ? this.noteService.addNote(ownerBucketId, titleValue, content, rawContent, noteType)
          : this.noteService.saveNote(ownerId, titleValue, content, rawContent, noteType));
        if (!canApply()) return false;
        if (!response.ok) {
          toastService.error(t('editor.serverError', { status: response.status }));
          return false;
        }
        if (creating) {
          const json = await response.json();
          if (!canApply()) return false;
          const id = json.payload.id;
          if (!id) throw new Error('Missing created note id');
          this.finalizedDraftId = id;
          ownerId = id;
          this.$store.commit({ type: 'updateId', id });
          this.$store.commit({ type: 'updateDraftNoteType', noteType: 'note' });
          this.$store.commit({ type: 'finalizeNewNoteTab', id, title: titleValue });
          ownerTabId = this.$store.getters.activeTabId;
          this.mountedTabId = ownerTabId;
          session = getNoteSession(id);
          this.syncSheetMetrics();
          this.$store.commit('setEditorHasUnsavedChanges', this.hasUnsavedChanges);
          this.$store.commit({ type: 'updateIsSaving', isSaving: true });
        }
        await this.flushPendingEdits();
        if (!canApply()) return false;
        const unchanged = revision === this.editRevision && snapshot === this.savedRevision();
        this.hasUnsavedChanges = !unchanged;
        this.$store.commit({ type: 'updateName', name: titleValue });
        this.$store.commit({ type: 'updateLastSavedAt', lastSavedAt: new Date().toISOString() });
        this.$store.commit({ type: 'updateTabTitle', id: ownerId, title: titleValue });
        this.syncSheetMetrics();
        toastService.success(t(creating ? 'editor.created' : 'editor.saved'));
        this.$emit('note-saved');
        if (creating && this.$route.params.id !== ownerId) {
          await this.$router.replace('/editor/' + ownerId);
        }
        if (!canApply()) return false;
        const saved = unchanged && revision === this.editRevision && snapshot === this.savedRevision();
        if (!saved) this.hasUnsavedChanges = true;
        return saved;
      }).catch(() => {
        if (canApply()) toastService.error(t('editor.unexpectedError'));
        return false;
      }).finally(() => {
        if (this.savePromise !== promise) return;
        this.savePromise = null;
        if (!this.isUnmounted && this.ownsEditorState()) {
          this.$store.commit({ type: 'updateIsSaving', isSaving: false });
          if (this.hasUnsavedChanges) this.triggerDebouncedAutoSave();
        }
      });
      this.savePromise = promise;
      return promise;
    },
    clearAll() {
      this.maskedCellAdapter?.close(false);
      this.maskedCells = Object.create(null);
      const initialState = createEmptySheetState(this.sheetColumns);
      this.sheetRows = initialState.rows;
      this.finalizeSheetMutation({ checkRowExpansion: false });
      toastService.show(t('editor.cleared'));
    },
    runAutoSaveJob() {
      const autoSaveJobId = setInterval(() => {
        if (this.$store.getters.errorLoadingNote) {
          return;
        }
        if (!this.$store.getters.canSave && !this.$store.getters.isSaving) {
          this.triggerDebouncedAutoSave();
        }
      }, AUTO_SAVE_INTERVAL_MS);
      this.autoSaveJobId = autoSaveJobId;
      this.$store.commit({ type: 'updateIntervalId', autoSaveJobId });
    },
    triggerDebouncedAutoSave() {
      if (this.isUnmounted || this.navigationPending || !this.autoSaveEnabled || this.isLoadingNote) {
        return;
      }

      if (this.autoSaveDebounceTimer) {
        clearTimeout(this.autoSaveDebounceTimer);
      }

      this.autoSaveDebounceTimer = setTimeout(() => {
        this.performAutoSave();
      }, AUTO_SAVE_DEBOUNCE_MS);
    },
    performAutoSave() {
      if (this.isUnmounted || this.navigationPending || !this.autoSaveEnabled) return;
      if (!this.hasUnsavedChanges) {
        return;
      }
      if (!this.noteTitle || !this.noteTitle.trim()) {
        return;
      }
      if (!hasSheetContent(this.sheetRows, this.sheetColumns)) {
        return;
      }
      if (!this.$store.getters.errorLoadingNote && !this.$store.getters.canSave && !this.$store.getters.isSaving) {
        this.save();
      }
    },
    toggleAutoSave() {
      this.autoSaveEnabled = !this.autoSaveEnabled;
      localStorage.setItem('autoSaveEnabled', this.autoSaveEnabled.toString());
      this.$store.commit({ type: 'updateAutoSaveEnabled', autoSaveEnabled: this.autoSaveEnabled });

      if (!this.autoSaveEnabled && this.autoSaveDebounceTimer) {
        clearTimeout(this.autoSaveDebounceTimer);
        this.autoSaveDebounceTimer = null;
      }

      toastService.show(t(this.autoSaveEnabled ? 'status.autoSaveEnabled' : 'status.autoSaveDisabled'));
    },
    attachSheetScrollListener() {
      const frame = this.$refs.sheetFrame;
      if (!frame) return;
      frame.addEventListener('wheel', this.handleSheetWheel, { passive: false });
      frame.addEventListener('touchstart', this.handleSheetTouchStart, { passive: true });
      frame.addEventListener('touchmove', this.handleSheetTouchMove, { passive: false });
    },
    detachSheetScrollListener() {
      const frame = this.$refs.sheetFrame;
      if (!frame) return;
      frame.removeEventListener('wheel', this.handleSheetWheel);
      frame.removeEventListener('touchstart', this.handleSheetTouchStart);
      frame.removeEventListener('touchmove', this.handleSheetTouchMove);
    },
    handleSheetWheel(event) {
      const scrollable = this.getSheetScrollContainer();
      if (!scrollable) return;
      event.preventDefault();
      scrollable.scrollTop += event.deltaY;
      scrollable.scrollLeft += event.deltaX;
      this.checkRowExpansion(scrollable);
      this.checkColumnExpansion(scrollable);
    },
    handleSheetTouchStart(event) {
      if (event.touches.length === 1) {
        this._lastTouchY = event.touches[0].clientY;
        this._lastTouchX = event.touches[0].clientX;
      }
    },
    handleSheetTouchMove(event) {
      if (event.touches.length !== 1) return;
      const scrollable = this.getSheetScrollContainer();
      if (!scrollable) return;
      const touchY = event.touches[0].clientY;
      const touchX = event.touches[0].clientX;
      const deltaY = this._lastTouchY - touchY;
      const deltaX = this._lastTouchX - touchX;
      this._lastTouchY = touchY;
      this._lastTouchX = touchX;
      event.preventDefault();
      scrollable.scrollTop += deltaY;
      scrollable.scrollLeft += deltaX;
      this.checkRowExpansion(scrollable);
      this.checkColumnExpansion(scrollable);
    },
    getSheetScrollContainer() {
      const frame = this.$refs.sheetFrame;
      if (!frame) return null;
      return frame.querySelector('.table-content') || frame.querySelector('.systable') || null;
    },
    getSheetTableElement() {
      const frame = this.$refs.sheetFrame;
      if (!frame) return null;
      return frame.querySelector('.systable');
    },
    checkRowExpansion() {
      if (this.sheetRows.length >= SHEET_MAX_ROW_COUNT) return;
      const focusedRowIndex = this.getFocusedSheetRowIndex();
      if (focusedRowIndex < 0) return;
      const rowPositionFromBottom = this.sheetRows.length - focusedRowIndex;
      if (rowPositionFromBottom === 2 || rowPositionFromBottom === 3) {
        this.expandSheetRows();
      }
    },
    checkColumnExpansion(scrollable) {
      if (!scrollable || this.sheetColumns.length >= SHEET_MAX_COLUMN_COUNT) return;
      const distanceFromRight = scrollable.scrollWidth - scrollable.scrollLeft - scrollable.clientWidth;
      const columnWidth = scrollable.scrollWidth / Math.max(this.sheetColumns.length, 1);
      const columnsFromEnd = distanceFromRight / columnWidth;
      if (columnsFromEnd <= SHEET_COLUMN_EXPANSION_THRESHOLD) {
        this.expandSheetColumns();
      }
    },
    expandSheetRows() {
      const currentCount = this.sheetRows.length;
      if (currentCount >= SHEET_MAX_ROW_COUNT) return;
      const newCount = Math.min(currentCount + SHEET_INITIAL_ROW_COUNT, SHEET_MAX_ROW_COUNT);
      const emptyRow = () => this.sheetColumns.reduce((row, col) => {
        row[col.field] = '';
        return row;
      }, {});
      for (let i = currentCount; i < newCount; i++) {
        this.sheetRows.push(emptyRow());
      }
    },
    expandSheetColumns() {
      const currentCount = this.sheetColumns.length;
      if (currentCount >= SHEET_MAX_COLUMN_COUNT) return;
      const newCount = Math.min(currentCount + SHEET_INITIAL_COLUMN_COUNT, SHEET_MAX_COLUMN_COUNT);
      const newColumns = [];
      for (let i = currentCount + 1; i <= newCount; i++) {
        newColumns.push({ field: `column_${i}`, label: `Column ${i}` });
      }
      this.sheetColumns = [...this.sheetColumns, ...newColumns];
      this.sheetRows = this.sheetRows.map(row => {
        const updatedRow = { ...row };
        newColumns.forEach(col => { updatedRow[col.field] = ''; });
        return updatedRow;
      });
    },
    attachSheetPasteListener() {
      const frame = this.$refs.sheetFrame;
      if (!frame) return;
      frame.addEventListener('paste', this.handleSheetPaste);
    },
    detachSheetPasteListener() {
      const frame = this.$refs.sheetFrame;
      if (!frame) return;
      frame.removeEventListener('paste', this.handleSheetPaste);
    },
    handleSheetPaste(event) {
      if (this.maskedCellAdapter?.isOverlayTarget(event.target)) return;
      const text = (event.clipboardData || window.clipboardData)?.getData('text');
      if (!text) return;
      if (isUrl(text)) {
        // Paste URL as-is into the focused cell
        event.preventDefault();
        const selectedCells = this.getSelectedCells(this.$refs.sheetEditor);
        if (selectedCells && selectedCells.length >= 1) {
          const cell = selectedCells[0];
          this.sheetRows[cell.rowIndex][cell.field] = text.trim();
          this.finalizeSheetMutation();
        }
        return;
      }
      if (!text.includes('\n') && !text.includes('\t') && !text.includes(',') && !text.includes(';') && !text.includes(':')) {
        return;
      }
      const matrix = parseDelimitedTextMatrix(text);
      if (matrix.length === 0) return;
      event.preventDefault();
      this.applyDelimitedPaste(text, matrix);
    },
    openContextMenu(event) {
      const frame = this.$refs.sheetFrame;
      if (!frame) return;
      event.stopPropagation();
      this.contextMenuTarget = this.resolveContextMenuTarget(event);
      if (this.contextMenuTarget?.type === 'column') {
        this.selectSheetColumn(this.contextMenuTarget.columnIndex);
      } else if (this.contextMenuTarget?.type === 'row') {
        this.selectSheetRow(this.contextMenuTarget.rowIndex);
      } else if (this.contextMenuTarget?.type === 'cell' && this.selectedColumnIndex !== null) {
        this.selectedColumnIndex = null;
        this.$nextTick(() => {
          this.applySelectedColumnStyles();
        });
      }
      const rect = frame.getBoundingClientRect();
      this.contextMenuTop = event.clientY - rect.top;
      this.contextMenuLeft = event.clientX - rect.left;
      this.contextMenuVisible = true;
    },
    resolveContextMenuTarget(event) {
      const table = this.getSheetTableElement();
      if (!table || !(event.target instanceof Element)) return null;
      const rowRibbon = event.target.closest('tbody td.first-col');
      if (rowRibbon) {
        const rowIndex = Number(rowRibbon.getAttribute('pos'));
        return Number.isInteger(rowIndex) ? { type: 'row', rowIndex } : null;
      }
      const columnRibbon = event.target.closest('thead th');
      if (columnRibbon && !columnRibbon.classList.contains('first-col')) {
        const columnIndex = Array.from(columnRibbon.parentElement.children).indexOf(columnRibbon) - 1;
        if (columnIndex >= 0) {
          return { type: 'column', columnIndex };
        }
      }
      const bodyCell = event.target.closest('tbody td');
      if (!bodyCell || bodyCell.classList.contains('first-col')) return null;
      const rowElement = bodyCell.closest('tr');
      const tbody = table.querySelector('tbody');
      if (!rowElement || !tbody) return null;
      const rowIndex = Array.from(tbody.children).indexOf(rowElement);
      const columnIndex = Array.from(rowElement.children).indexOf(bodyCell) - 1;
      if (rowIndex < 0 || columnIndex < 0 || columnIndex >= this.sheetColumns.length) return null;
      return {
        type: 'cell',
        rowIndex,
        columnIndex,
        field: this.sheetColumns[columnIndex].field
      };
    },
    closeContextMenu() {
      this.contextMenuVisible = false;
    },
    contextMenuUndo() {
      this.undoSheetChange();
      this.closeContextMenu();
    },
    contextMenuAddRowHere() {
      this.addSheetRowHere();
      this.closeContextMenu();
    },
    contextMenuAddRowAtEnd() {
      this.addSheetRow();
      this.closeContextMenu();
    },
    contextMenuAddColumn() {
      this.addSheetColumn();
      this.closeContextMenu();
    },
    contextMenuDeleteRows() {
      this.deleteSelectedRows();
      this.closeContextMenu();
    },
    contextMenuDeleteColumn() {
      this.deleteSelectedColumn();
      this.closeContextMenu();
    },
    contextMenuCopy() {
      this.closeContextMenu();
      if (this.multiSelectRange) {
        const textToCopy = this.copyMultiSelection();
        if (textToCopy) {
          navigator.clipboard.writeText(textToCopy).catch(() => {
            toastService.error(t('sheet.copyFailed'));
          });
        }
        return;
      }
      const selectedCells = this.getSelectedCells(this.$refs.sheetEditor);
      if (!selectedCells || selectedCells.length === 0) return;

      let textToCopy;
      if (selectedCells.length === 1) {
        textToCopy = `${selectedCells[0].value ?? ''}`;
      } else {
        const rowMap = new Map();
        for (const cell of selectedCells) {
          if (!rowMap.has(cell.rowIndex)) {
            rowMap.set(cell.rowIndex, []);
          }
          rowMap.get(cell.rowIndex).push(`${cell.value ?? ''}`);
        }
        const sortedRows = [...rowMap.entries()].sort((a, b) => a[0] - b[0]);
        textToCopy = sortedRows.map(([, cells]) => cells.join(';')).join('\n');
      }
      navigator.clipboard.writeText(textToCopy).catch(() => {
        toastService.error(t('sheet.copyFailed'));
      });
    },
    async contextMenuPaste() {
      try {
        const text = await navigator.clipboard.readText();
        if (!text) return;
        const selectedCells = this.getSelectedCells(this.$refs.sheetEditor);
        if (isUrl(text)) {
          if (selectedCells && selectedCells.length >= 1) {
            const cell = selectedCells[0];
            this.sheetRows[cell.rowIndex][cell.field] = text.trim();
            this.finalizeSheetMutation();
          }
          return;
        }
        const hasDelimiter = text.includes('\n') || text.includes('\t') || text.includes(',') || text.includes(';') || text.includes(':');
        if (hasDelimiter) {
          const matrix = parseDelimitedTextMatrix(text);
          if (matrix.length > 0) {
            this.applyDelimitedPaste(text, matrix);
            return;
          }
        }
        if (selectedCells && selectedCells.length === 1) {
          const cell = selectedCells[0];
          this.sheetRows[cell.rowIndex][cell.field] = text;
          this.finalizeSheetMutation();
        }
      } catch {
        toastService.error(t('sheet.readFailed'));
      } finally {
        this.closeContextMenu();
      }
    },
    resolveContextRowIndex() {
      if (Number.isInteger(this.contextMenuTarget?.rowIndex)) {
        return this.findSheetRecordIndex(this.getSheetRecordAtPosition(this.contextMenuTarget.rowIndex));
      }
      const focusedRowIndex = this.getFocusedSheetRowIndex();
      return focusedRowIndex >= 0 ? this.findSheetRecordIndex(this.getSheetRecordAtPosition(focusedRowIndex)) : -1;
    },
    resolveContextColumnIndex() {
      if (Number.isInteger(this.contextMenuTarget?.columnIndex)) {
        return this.contextMenuTarget.columnIndex;
      }
      const editor = this.$refs.sheetEditor;
      return Number.isInteger(editor?.currentColPos) ? editor.currentColPos : 0;
    },
    clearSheetRowSelection() {
      const editor = this.$refs.sheetEditor;
      if (typeof editor?.clearAllSelected === 'function') {
        editor.clearAllSelected();
      }
      this.selectedRowIndexes = [];
    },
    selectSheetColumn(columnIndex) {
      if (!Number.isInteger(columnIndex) || columnIndex < 0 || columnIndex >= this.sheetColumns.length) {
        return;
      }
      this.selectedColumnIndex = columnIndex;
      this.clearSheetRowSelection();
      this.$nextTick(() => {
        this.applySelectedColumnStyles();
      });
    },
    selectSheetRow(rowIndex) {
      if (!Number.isInteger(rowIndex) || rowIndex < 0) {
        return;
      }
      const editor = this.$refs.sheetEditor;
      if (typeof editor?.clearAllSelected === 'function') {
        editor.clearAllSelected();
      }
      if (typeof editor?.selectRecord === 'function') {
        editor.selectRecord(rowIndex);
      }
      this.selectedColumnIndex = null;
      this.onSheetRowSelection();
    },
    deleteSelectedRows() {
      const rowIndexes = this.selectedRowIndexes.length > 0
        ? this.selectedRowIndexes
        : (Number.isInteger(this.contextMenuTarget?.rowIndex) ? [this.resolveContextRowIndex()] : []);
      if (rowIndexes.length === 0) {
        return;
      }
      const rowsToDelete = new Set(rowIndexes);
      const remainingRows = sanitizeSheetRows(this.sheetRows, this.sheetColumns)
        .filter((_, index) => !rowsToDelete.has(index));
      this.sheetRows = remainingRows.length > 0 ? remainingRows : [this.createEmptyRow()];
      this.clearSheetRowSelection();
      this.finalizeSheetMutation({ checkRowExpansion: false });
      this.focusSheetCell(Math.min(rowIndexes[0], this.sheetRows.length - 1), this.resolveContextColumnIndex());
    },
    deleteSelectedColumn() {
      if (!Number.isInteger(this.selectedColumnIndex)) {
        return;
      }
      if (this.sheetColumns.length <= 1) {
        toastService.warning(t('sheet.keepColumn'));
        return;
      }
      const nextColumns = this.sheetColumns.filter((_, index) => index !== this.selectedColumnIndex);
      this.sheetColumns = nextColumns;
      this.sheetRows = sanitizeSheetRows(this.sheetRows, nextColumns);
      const nextColumnIndex = Math.min(this.selectedColumnIndex, nextColumns.length - 1);
      this.selectedColumnIndex = null;
      this.finalizeSheetMutation({ checkRowExpansion: false });
      this.focusSheetCell(this.resolveContextRowIndex(), nextColumnIndex);
    },
    getFocusedSheetRowIndex() {
      const table = this.getSheetTableElement();
      if (!table) return -1;
      const focusedCell = table.querySelector('td.focus');
      if (!focusedCell) return -1;
      const rowEl = focusedCell.closest('tr');
      if (!rowEl) return -1;
      const tbody = table.querySelector('tbody');
      if (!tbody) return -1;
      return Array.from(tbody.children).indexOf(rowEl);
    },
    getSelectedCells(editor) {
      if (this.maskedCellRecord) {
        return [{
          rowIndex: this.sheetRows.indexOf(this.maskedCellRecord),
          field: this.maskedCellTarget.field,
          value: this.maskedCellRecord[this.maskedCellTarget.field] ?? ''
        }];
      }
      if (this.contextMenuTarget?.type === 'cell') {
        const record = this.getSheetRecordAtPosition(this.contextMenuTarget.rowIndex);
        const rowIndex = this.findSheetRecordIndex(record);
        if (rowIndex < 0) {
          return [];
        }
        return [{
          rowIndex,
          field: this.contextMenuTarget.field,
          value: record[this.contextMenuTarget.field] ?? ''
        }];
      }
      if (!editor) return [];
      if (typeof editor.getSelectedContent === 'function') {
        const content = editor.getSelectedContent();
        if (content && Array.isArray(content)) return content;
      }
      if (
        Number.isInteger(editor.currentRowPos)
        && editor.currentRowPos >= 0
        && editor.currentRowPos < this.sheetRows.length
        && Number.isInteger(editor.currentColPos)
        && editor.currentColPos >= 0
      ) {
        const field = this.sheetColumns[editor.currentColPos]?.field;
        if (field) {
          const record = this.getSheetRecordAtPosition(editor.currentRowPos);
          return [{
            rowIndex: this.findSheetRecordIndex(record),
            field,
            value: editor.inputBoxShow ? editor.inputBox.value : (record?.[field] ?? '')
          }];
        }
      }
      const table = this.getSheetTableElement();
      if (!table) return [];
      const focusedCell = table.querySelector('td.focus');
      if (!focusedCell) return [];
      const rowEl = focusedCell.closest('tr');
      if (!rowEl) return [];
      const tbody = table.querySelector('tbody');
      if (!tbody) return [];
      const rowIndex = Array.from(tbody.children).indexOf(rowEl);
      const cellIndex = Array.from(rowEl.children).indexOf(focusedCell) - 1;
      if (rowIndex < 0 || cellIndex < 0 || cellIndex >= this.sheetColumns.length) return [];
      const field = this.sheetColumns[cellIndex].field;
      const record = this.getSheetRecordAtPosition(rowIndex);
      return field ? [{
        rowIndex: this.findSheetRecordIndex(record),
        field,
        value: record?.[field] ?? ''
      }] : [];
    },
    getSheetRecordAtPosition(position) {
      const editor = this.$refs.sheetEditor;
      const visible = editor?.table?.[(editor.pageTop || 0) + position];
      return this.sheetRows.find(row => visible?.[SHEET_ROW_ID] && row[SHEET_ROW_ID] === visible[SHEET_ROW_ID])
        || this.sheetRows[position];
    },
    findSheetRecordIndex(record) {
      return this.sheetRows.findIndex(row => row === record || (record?.[SHEET_ROW_ID] && row[SHEET_ROW_ID] === record[SHEET_ROW_ID]));
    },
    applyDelimitedPaste(text, matrix) {
      const anchorCell = this.getSelectedCells(this.$refs.sheetEditor)[0] || null;
      if (this.shouldReplaceSheetFromPaste(anchorCell)) {
        const parsed = parseDelimitedText(text);
        if (parsed && parsed.rows && parsed.rows.length > 0) {
          this.replaceSheetFromPaste(parsed);
          return;
        }
      }

      this.pasteMatrixIntoSheet(matrix, anchorCell);
    },
    shouldReplaceSheetFromPaste(anchorCell) {
      return anchorCell
        && anchorCell.rowIndex === 0
        && this.resolvePasteColumnIndex(anchorCell) === 0
        && !hasSheetContent(this.sheetRows, this.sheetColumns);
    },
    resolvePasteColumnIndex(anchorCell) {
      const fieldIndex = anchorCell?.field
        ? this.sheetColumns.findIndex(column => column.field === anchorCell.field)
        : -1;
      if (fieldIndex >= 0) {
        return fieldIndex;
      }
      if (Number.isInteger(anchorCell?.columnIndex)) {
        return anchorCell.columnIndex;
      }
      const editor = this.$refs.sheetEditor;
      return Number.isInteger(editor?.currentColPos) ? editor.currentColPos : 0;
    },
    replaceSheetFromPaste(parsed) {
      this.maskedCells = Object.create(null);
      this.sheetColumns = parsed.columns;
      const totalRows = Math.min(
        Math.max(parsed.rows.length, SHEET_INITIAL_ROW_COUNT),
        SHEET_MAX_ROW_COUNT
      );
      const rows = [...parsed.rows];
      while (rows.length < totalRows) {
        rows.push(this.createEmptyRow(this.sheetColumns));
      }
      this.sheetRows = rows;
      this.finalizeSheetMutation({ checkRowExpansion: false });
    },
    pasteMatrixIntoSheet(matrix, anchorCell) {
      const startRowIndex = Math.max(anchorCell?.rowIndex ?? this.getFocusedSheetRowIndex(), 0);
      const editor = this.$refs.sheetEditor;
      const anchorId = this.sheetRows[startRowIndex]?.[SHEET_ROW_ID];
      const visibleAnchorIndex = editor?.table?.findIndex(row => row[SHEET_ROW_ID] === anchorId) ?? -1;
      const startColumnIndex = Math.max(this.resolvePasteColumnIndex(anchorCell), 0);
      const maxWidth = matrix.reduce((width, row) => Math.max(width, row.length), 0);
      const requiredColumnCount = Math.min(startColumnIndex + maxWidth, SHEET_MAX_COLUMN_COUNT);
      const originalRowCount = this.sheetRows.length;
      const requiredRowCount = Math.min(visibleAnchorIndex >= 0
        ? originalRowCount + Math.max(0, visibleAnchorIndex + matrix.length - editor.table.length)
        : startRowIndex + matrix.length, SHEET_MAX_ROW_COUNT);
      const nextColumns = [...this.sheetColumns];

      while (nextColumns.length < requiredColumnCount) {
        nextColumns.push(this.buildSheetColumn(nextColumns.length));
      }

      const nextRows = sanitizeSheetRows(this.sheetRows, nextColumns);
      while (nextRows.length < requiredRowCount) {
        nextRows.push(this.createEmptyRow(nextColumns));
      }

      matrix.slice(0, SHEET_MAX_ROW_COUNT).forEach((row, rowOffset) => {
        const visibleRecord = visibleAnchorIndex >= 0 ? editor.table[visibleAnchorIndex + rowOffset] : null;
        const destinationIndex = visibleRecord
          ? nextRows.findIndex(record => record[SHEET_ROW_ID] === visibleRecord[SHEET_ROW_ID])
          : visibleAnchorIndex >= 0
            ? originalRowCount + visibleAnchorIndex + rowOffset - editor.table.length
            : startRowIndex + rowOffset;
        if (destinationIndex < 0 || !nextRows[destinationIndex]) return;
        row.slice(0, SHEET_MAX_COLUMN_COUNT - startColumnIndex).forEach((cellValue, columnOffset) => {
          const column = nextColumns[startColumnIndex + columnOffset];
          if (column) {
            nextRows[destinationIndex][column.field] = cellValue ?? '';
          }
        });
      });

      this.sheetColumns = nextColumns;
      this.sheetRows = nextRows;
      this.finalizeSheetMutation({ checkRowExpansion: false });
      this.focusSheetCell(
        Math.min((visibleAnchorIndex >= 0 ? visibleAnchorIndex - (editor.pageTop || 0) : startRowIndex) + matrix.length - 1, this.sheetRows.length - 1),
        Math.min(startColumnIndex + maxWidth - 1, this.sheetColumns.length - 1)
      );
    },
    // --- Multiselect methods ---
    updateFillHandlePosition() {
      if (this.multiSelectRange || this.isMultiSelecting) {
        this.fillHandlePosition = null;
        return;
      }
      const table = this.getSheetTableElement();
      if (!table) { this.fillHandlePosition = null; return; }
      const focusedCell = table.querySelector('td.focus');
      if (!focusedCell) { this.fillHandlePosition = null; return; }
      const frame = this.$refs.sheetFrame;
      if (!frame) { this.fillHandlePosition = null; return; }
      const frameRect = frame.getBoundingClientRect();
      const cellRect = focusedCell.getBoundingClientRect();
      this.fillHandlePosition = {
        top: (cellRect.bottom - frameRect.top - 4) + 'px',
        left: (cellRect.right - frameRect.left - 4) + 'px'
      };
    },
    getCellFromEvent(event) {
      const table = this.getSheetTableElement();
      if (!table || !(event.target instanceof Element)) return null;
      let td = event.target.closest('tbody td');
      // If the event target is not inside a td (e.g. fill handle overlay), resolve via coordinates
      if (!td) {
        td = this.getCellFromCoordinates(event.clientX, event.clientY);
      }
      if (!td || td.classList.contains('first-col')) return null;
      const row = td.closest('tr');
      if (!row) return null;
      const tbody = table.querySelector('tbody');
      if (!tbody) return null;
      const rowIndex = Array.from(tbody.children).indexOf(row);
      const colIndex = Array.from(row.children).indexOf(td) - 1;
      if (rowIndex < 0 || colIndex < 0 || colIndex >= this.sheetColumns.length) return null;
      return { row: rowIndex, col: colIndex };
    },
    getCellFromCoordinates(x, y) {
      const table = this.getSheetTableElement();
      if (!table) return null;
      const tbody = table.querySelector('tbody');
      if (!tbody) return null;
      for (const row of tbody.children) {
        for (const cell of row.children) {
          if (cell.classList.contains('first-col')) continue;
          const rect = cell.getBoundingClientRect();
          if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
            return cell;
          }
        }
      }
      return null;
    },
    onSheetMouseDown(event) {
      // Don't interfere with context menu, fill handle, or input editing
      if (event.button !== 0) return;
      if (this.isFillDragging) return;
      const editor = this.$refs.sheetEditor;
      if (editor?.inputBoxShow) return;
      const cell = this.getCellFromEvent(event);
      if (!cell) return;
      // Check if clicking on fill handle area (bottom-right 8px of the cell)
      this.isMultiSelecting = true;
      this.multiSelectAnchor = cell;
      this.multiSelectRange = null;
      this.clearMultiSelectStyles();
    },
    onSheetMouseMove(event) {
      if (this.isFillDragging) {
        if (!this.fillHandleAnchor) return;
        const cell = this.getCellFromEvent(event);
        if (cell) {
          // Constrain fill drag to same column as anchor
          this.fillDragEnd = { row: cell.row, col: this.fillHandleAnchor.col };
          this.applyFillDragStyles();
        }
        return;
      }
      if (!this.isMultiSelecting || !this.multiSelectAnchor) return;
      const cell = this.getCellFromEvent(event);
      if (!cell) return;
      const anchor = this.multiSelectAnchor;
      if (cell.row === anchor.row && cell.col === anchor.col) {
        this.multiSelectRange = null;
        this.clearMultiSelectStyles();
        return;
      }
      this.multiSelectRange = {
        startRow: Math.min(anchor.row, cell.row),
        startCol: Math.min(anchor.col, cell.col),
        endRow: Math.max(anchor.row, cell.row),
        endCol: Math.max(anchor.col, cell.col)
      };
      this.applyMultiSelectStyles();
    },
    onSheetMouseUp() {
      if (this.isFillDragging) {
        this.finalizeFillDrag();
        return;
      }
      this.isMultiSelecting = false;
      this.$nextTick(() => {
        this.updateFillHandlePosition();
      });
    },
    applyMultiSelectStyles() {
      const table = this.getSheetTableElement();
      if (!table) return;
      table.querySelectorAll('.sheet-multi-selected').forEach(el => el.classList.remove('sheet-multi-selected'));
      if (!this.multiSelectRange) return;
      const { startRow, startCol, endRow, endCol } = this.multiSelectRange;
      const tbody = table.querySelector('tbody');
      if (!tbody) return;
      const rows = tbody.children;
      for (let r = startRow; r <= endRow && r < rows.length; r++) {
        const cells = rows[r].children;
        for (let c = startCol; c <= endCol; c++) {
          const td = cells[c + 1]; // +1 for first-col
          if (td) td.classList.add('sheet-multi-selected');
        }
      }
    },
    clearMultiSelectStyles() {
      const table = this.getSheetTableElement();
      if (!table) return;
      table.querySelectorAll('.sheet-multi-selected').forEach(el => el.classList.remove('sheet-multi-selected'));
      table.querySelectorAll('.sheet-fill-drag-selected').forEach(el => el.classList.remove('sheet-fill-drag-selected'));
    },
    deleteMultiSelection() {
      if (!this.multiSelectRange) return;
      const { startRow, startCol, endRow, endCol } = this.multiSelectRange;
      for (let r = startRow; r <= endRow && r < this.sheetRows.length; r++) {
        for (let c = startCol; c <= endCol && c < this.sheetColumns.length; c++) {
          const record = this.getSheetRecordAtPosition(r);
          if (record) record[this.sheetColumns[c].field] = '';
        }
      }
      this.multiSelectRange = null;
      this.clearMultiSelectStyles();
      this.finalizeSheetMutation();
      this.closeContextMenu();
    },
    copyMultiSelection() {
      if (!this.multiSelectRange) return '';
      const { startRow, startCol, endRow, endCol } = this.multiSelectRange;
      const lines = [];
      for (let r = startRow; r <= endRow && r < this.sheetRows.length; r++) {
        const cells = [];
        for (let c = startCol; c <= endCol && c < this.sheetColumns.length; c++) {
          cells.push(this.getSheetRecordAtPosition(r)?.[this.sheetColumns[c].field] ?? '');
        }
        lines.push(cells.join('\t'));
      }
      return lines.join('\n');
    },
    // --- Fill handle methods ---
    onFillHandleMouseDown() {
      const table = this.getSheetTableElement();
      if (!table) return;
      const focusedCell = table.querySelector('td.focus');
      if (!focusedCell) return;
      const row = focusedCell.closest('tr');
      const tbody = table.querySelector('tbody');
      if (!row || !tbody) return;
      const rowIndex = Array.from(tbody.children).indexOf(row);
      const colIndex = Array.from(row.children).indexOf(focusedCell) - 1;
      if (rowIndex < 0 || colIndex < 0) return;
      this.isFillDragging = true;
      this.fillHandleAnchor = { row: rowIndex, col: colIndex };
      this.fillDragEnd = { row: rowIndex, col: colIndex };
      this.fillHandlePosition = null; // hide handle during drag
    },
    applyFillDragStyles() {
      const table = this.getSheetTableElement();
      if (!table || !this.fillHandleAnchor || !this.fillDragEnd) return;
      table.querySelectorAll('.sheet-fill-drag-selected').forEach(el => el.classList.remove('sheet-fill-drag-selected'));
      const anchor = this.fillHandleAnchor;
      const end = this.fillDragEnd;
      const startRow = Math.min(anchor.row, end.row);
      const endRow = Math.max(anchor.row, end.row);
      const startCol = Math.min(anchor.col, end.col);
      const endCol = Math.max(anchor.col, end.col);
      const tbody = table.querySelector('tbody');
      if (!tbody) return;
      const rows = tbody.children;
      for (let r = startRow; r <= endRow && r < rows.length; r++) {
        const cells = rows[r].children;
        for (let c = startCol; c <= endCol; c++) {
          const td = cells[c + 1];
          if (td && !(r === anchor.row && c === anchor.col)) {
            td.classList.add('sheet-fill-drag-selected');
          }
        }
      }
    },
    finalizeFillDrag() {
      this.isFillDragging = false;
      if (!this.fillHandleAnchor || !this.fillDragEnd) return;
      const anchor = this.fillHandleAnchor;
      const end = this.fillDragEnd;
      if (anchor.row === end.row) {
        this.fillHandleAnchor = null;
        this.fillDragEnd = null;
        this.clearMultiSelectStyles();
        return;
      }
      const col = anchor.col;
      const sourceRecord = this.getSheetRecordAtPosition(anchor.row);
      const sourceValue = sourceRecord?.[this.sheetColumns[col]?.field] ?? '';
      const sourceMasked = isSheetCellMasked(this.maskedCells, sourceRecord, this.sheetColumns[col]?.field);
      const startRow = Math.min(anchor.row, end.row);
      const endRow = Math.max(anchor.row, end.row);
      for (let r = startRow; r <= endRow && r < this.sheetRows.length; r++) {
        if (r === anchor.row) continue;
        const record = this.getSheetRecordAtPosition(r);
        if (!record) continue;
        record[this.sheetColumns[col].field] = sourceValue;
        setSheetCellMask(this.maskedCells, record, this.sheetColumns[col].field, sourceMasked);
      }
      // Set multiselect range to show the filled area
      this.multiSelectRange = {
        startRow,
        startCol: col,
        endRow: Math.min(endRow, this.sheetRows.length - 1),
        endCol: col
      };
      this.fillHandleAnchor = null;
      this.fillDragEnd = null;
      this.clearMultiSelectStyles();
      this.applyMultiSelectStyles();
      this.finalizeSheetMutation();
    }
  }
};
</script>

<style scoped>
.note-loading-overlay {
  position: absolute;
  inset: 0;
  background-color: rgba(255, 255, 255, 0.95);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 100;
  border-radius: 10px;
}

.note-loading-fade-enter-active,
.note-loading-fade-leave-active {
  transition: opacity 0.2s ease;
}

.note-loading-fade-enter-from,
.note-loading-fade-leave-to {
  opacity: 0;
}

.note-type-section {
  display: flex;
  flex-direction: column;
  gap: var(--spacing-xs);
  margin-bottom: var(--spacing-md);
}

.note-type-label {
  color: var(--color-text-muted);
  font-size: var(--font-size-sm);
  font-weight: var(--font-weight-medium);
}

.note-type-select {
  background-color: var(--color-background) !important;
  color: var(--color-text) !important;
  border: 1px solid var(--color-border) !important;
  border-radius: var(--radius-md);
  padding: var(--spacing-sm) var(--spacing-md);
  min-height: 44px;
}

.title-input-section {
  margin-bottom: var(--spacing-lg);
}

.title-input {
  width: 100%;
  font-size: var(--font-size-2xl);
  font-weight: var(--font-weight-semibold);
  padding: var(--spacing-md);
  border: none;
  border-bottom: 2px solid var(--color-border);
  background-color: transparent;
  color: var(--color-heading);
  transition: border-color var(--transition-fast);
}

.title-input:focus {
  outline: none;
  border-bottom-color: var(--color-primary);
}

.title-input::placeholder {
  color: var(--color-text-muted);
}

.background {
  padding: 10px;
  background-color: var(--color-background-soft);
  border-radius: 10px;
  min-height: 50vh;
  position: relative;
}

.sheet-background {
  display: flex;
}

.sheet-frame {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: var(--spacing-md);
  position: relative;
}

.sheet-has-masks :deep(.systable tbody td) {
  height: 48px;
}

.sheet-context-menu {
  position: absolute;
  z-index: 200;
  background: var(--color-surface, var(--color-background));
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md, 6px);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
  padding: 4px 0;
  min-width: 140px;
}

.sheet-context-menu-item {
  display: block;
  width: 100%;
  padding: 6px 14px;
  border: none;
  background: none;
  color: var(--color-text);
  font-size: var(--font-size-sm, 14px);
  text-align: left;
  cursor: pointer;
  white-space: nowrap;
}

.sheet-context-menu-item:hover {
  background: color-mix(in srgb, var(--color-primary) 12%, var(--color-surface, var(--color-background)));
}

.sheet-context-menu-divider {
  height: 1px;
  margin: 4px 0;
  background: var(--color-border);
}

.fixed-action-btn {
  position: fixed;
  bottom: calc(var(--status-bar-height, 0px) + 12px);
  right: 24px;
  z-index: 998;
}

.fixed-action-btn > a {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 56px;
  height: 56px;
  border-radius: 50%;
  cursor: pointer;
  position: relative;
  z-index: 1;
}

.fab-icon {
  color: whitesmoke !important;
  font-size: 24px;
}

.fixed-action-btn ul {
  list-style: none;
  margin: 0;
  padding: 0;
  position: absolute;
  bottom: 64px;
  left: 50%;
  transform: translateX(-50%) translateY(10px);
  display: flex;
  flex-direction: column-reverse;
  align-items: center;
  gap: 12px;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.2s ease, transform 0.2s ease;
}

.fixed-action-btn ul.fab-open {
  opacity: 1;
  pointer-events: auto;
  transform: translateX(-50%) translateY(0);
}

.fixed-action-btn ul li button {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  border: none;
  cursor: pointer;
  box-shadow: 0 2px 5px rgba(0, 0, 0, 0.2);
  color: whitesmoke;
}

.sheet-editor-shell :deep(.vue-excel-editor) {
  width: 100%;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  overflow: hidden;
  background: var(--color-surface, var(--color-background));
  color: var(--color-text);
}

.sheet-editor-shell :deep(.vue-excel-editor .table-content) {
  background: var(--color-surface, var(--color-background));
}

.sheet-editor-shell :deep(.systable thead th),
.sheet-editor-shell :deep(.systable .first-col),
.sheet-editor-shell :deep(.systable thead td.column-filter) {
  background: var(--color-background-mute, var(--color-background-soft)) !important;
  color: var(--color-heading) !important;
  border-color: var(--color-border) !important;
}

.sheet-editor-shell :deep(.systable th),
.sheet-editor-shell :deep(.systable td) {
  border-color: var(--color-border) !important;
}

.sheet-editor-shell :deep(.systable tbody td),
.sheet-editor-shell :deep(.systable tbody td.sticky-column) {
  background: var(--color-surface, var(--color-background)) !important;
  color: var(--color-text) !important;
}

.sheet-editor-shell :deep(.systable tr.select td),
.sheet-editor-shell :deep(.systable tbody td.focus) {
  background: color-mix(in srgb, var(--color-primary) 18%, var(--color-surface, var(--color-background))) !important;
}

.sheet-editor-shell :deep(.systable .sheet-selected-column) {
  background: color-mix(in srgb, var(--color-primary) 18%, var(--color-surface, var(--color-background))) !important;
}

.sheet-editor-shell :deep(.systable tbody td.error) {
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--color-danger, #ff6b6b) 60%, transparent);
}

.sheet-editor-shell :deep(.systable input),
.sheet-editor-shell :deep(.systable textarea),
.sheet-editor-shell :deep(.systable select),
.sheet-editor-shell :deep(.systable [contenteditable='true']) {
  color: var(--color-text) !important;
}

@media (prefers-color-scheme: dark) {
  .note-loading-overlay {
    background-color: rgba(20, 20, 20, 0.95);
  }
}

.sheet-fill-handle {
  position: absolute;
  width: 8px;
  height: 8px;
  background-color: var(--color-primary, #1a73e8);
  border: 1px solid #fff;
  cursor: crosshair;
  z-index: 10;
  pointer-events: auto;
}
</style>

<style>
/* Unscoped styles for dynamically added classes on library DOM */
.sheet-multi-selected {
  background-color: rgba(26, 115, 232, 0.15) !important;
  outline: 1px solid rgba(26, 115, 232, 0.4);
}

.sheet-fill-drag-selected {
  background-color: rgba(52, 168, 83, 0.15) !important;
  outline: 1px dashed rgba(52, 168, 83, 0.6);
}
</style>
