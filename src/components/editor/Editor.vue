<template>
  <div class="editor sticky-section" v-on:keydown.ctrl.s.prevent="save" v-on:keydown.meta.s.prevent="save">
    <!-- Note Loading Overlay -->
    <transition name="note-loading-fade">
      <div v-if="isLoadingNote" class="note-loading-overlay">
        <Preloader :message="$t('editor.loading')" />
      </div>
    </transition>
    
    <div v-if="isNewNoteDraft" id="new-note-type-discovery" class="note-type-section">
      <label class="note-type-label" for="new-note-type">{{ $t('editor.type') }}</label>
      <select
        id="new-note-type"
        class="browser-default note-type-select"
        :value="noteType"
        @change="onNewNoteTypeChange($event.target.value)"
      >
        <option value="note">{{ $t('common.note') }}</option>
        <option value="sheet">{{ $t('common.sheet') }}</option>
      </select>
    </div>
    
    <!-- Title Input for All Notes -->
    <div class="title-input-section">
      <div class="input-field">
        <input 
          type="text" 
          id="note-title-input" 
          v-model="noteTitle" 
          :placeholder="$t(noteType === 'sheet' ? 'editor.sheetTitlePlaceholder' : 'editor.noteTitlePlaceholder')"
          class="title-input"
          @focus="onTitleFocus"
          :readonly="isReadOnlySheet"
          :aria-readonly="isReadOnlySheet ? 'true' : 'false'"
          :aria-label="$t(isReadOnlySheet ? 'editor.readOnlyTitle' : (noteType === 'sheet' ? 'editor.sheetTitle' : 'editor.noteTitle'))"
        />
      </div>
    </div>
    
    <div class="row" v-if="noteType !== 'sheet' || !isReadOnlySheet">
      <div class="fixed-action-btn" ref="fab">
        <a id="create_floating_btn" :aria-label="$t('editor.tools')" class="btn-floating btn-large floating-btn-orange toolbar-icon" @click.stop="fabOpen = !fabOpen">
          <span class="material-symbols-outlined fab-icon">mode_edit</span>
        </a>
        <ul :class="{ 'fab-open': fabOpen }">
          <li>
            <button @click.stop="save" :aria-label="$t('editor.save')" class="btn-floating floating-btn-orange toolbar-icon">
              <span class="material-symbols-outlined fab-icon">
                save
              </span>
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
              <span class="material-symbols-outlined fab-icon">
                clear_all
              </span>
            </button>
          </li>
        </ul>
      </div>
    </div>
    <div v-if="noteType !== 'sheet'" class="pika-text-actions" role="toolbar" :aria-label="$t('editor.fields')">
      <button
        v-for="action in textAtomActions"
        :key="action.name"
        type="button"
        :disabled="!atomStatuses[action.name]?.enabled"
        :aria-label="action.label"
        :title="atomStatuses[action.name]?.reason || action.label"
        @pointerdown="preserveAtomSelection"
        @click="atomAdapter?.action(action.name)"
      >
        <span class="material-symbols-outlined" aria-hidden="true">{{ action.icon }}</span>
      </button>
      <span class="pika-text-action-help">{{ $t('editor.fieldHelp') }}</span>
    </div>
    <div class="row background">
      <div v-if="noteType !== 'sheet'" id="editor" @focus="onEditorFocus"></div>
      <div v-else class="sheet-container">
        <vue-excel-editor
          :localized-label="sheetLabels"
          :key="sheetEditorKey"
          ref="sheetEditor"
          v-model="sheetRows"
          filter-row
          no-paging
          no-mass-update
          disable-panel-setting
          disable-panel-filter
          :readonly="isReadOnlySheet"
          width="100%"
          height="480px"
          @update="onSheetChanged"
          @delete="onSheetChanged"
        >
          <vue-excel-column
            v-for="(column, columnIndex) in sheetColumns"
            :key="`column-${columnIndex}`"
            :field="column"
            :label="column"
            type="string"
            width="180px"
          />
        </vue-excel-editor>
        <div v-if="isSheetEditable" class="sheet-actions">
          <button type="button" class="btn-action sheet-action-btn" @click="addSheetRow">{{ $t('sheet.addRow') }}</button>
          <button type="button" class="btn-action sheet-action-btn" @click="addSheetColumn">{{ $t('sheet.addColumn') }}</button>
        </div>
        <div v-else-if="sheetRows.length === 0" class="sheet-empty-state" role="status" aria-live="assertive">
          {{ $t('sheet.noRows') }}
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import { markRaw } from 'vue';
import { t } from '@/i18n';
import { createSheetLabels, createMediumOptions } from '@/i18n/editorLabels';
import NoteService from "@/services/noteService";
import MediumEditor from "medium-editor";
import Preloader from "@/components/molecules/Preloader";
import { toastService } from '@/services/toastService';
import { cacheNote, clearNoteCache, getCachedNote, getNoteSession, isNoteSessionActive } from '@/services/noteCacheService';
import { createEditorAtomExtensions } from './extensions/editorAtomExtensions';
import { createTextEditorAtomAdapter } from './adapters/textEditorAtomAdapter';
import { parseEditorContent, serializeEditorContent } from '@/services/editorAtomContentService';
import './textEditorAtoms.css';
import {
  createEmptySheetRows,
  extractNoteTextContent,
  extractSheetRows,
  hasSheetContent,
  normalizeNoteType,
  resolveNoteType,
  serializeSheetRows,
  stringifySheetRows
} from '@/services/noteContentService';

export default {
  components: {
    Preloader
  },
  emits: ['note-saved', 'open-attachments', 'open-pdf-export'],
  computed: {
    sheetLabels: createSheetLabels,
    id: {
      get(){
        return this.$store.getters.id;
      },
      set(id){
        this.$store.commit({type: 'updateId', id: id});
      }
    },
    bucketId: {
      get(){
        return this.$store.getters.bucketUuid;
      }
    },
    noteType: {
      get() {
        return this.$store.getters.noteType;
      }
    },
    isNewNoteDraft() {
      return this.id === '';
    },
    isReadOnlySheet() {
      return this.noteType === 'sheet' && !this.isSheetEditable;
    },
    sheetColumns() {
      return this.sheetRows.length > 0
        ? Object.keys(this.sheetRows[0] || {})
        : Object.keys(createEmptySheetRows()[0] || {});
    },
    sheetEditorKey() {
      return this.sheetColumns.join('|');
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
      if (newId !== oldId && this.editor) {
        if (newId === '') {
          this.loadRequestId += 1;
          this.isLoadingNote = false;
          // New note - clear editor
          this.atomAdapter.replaceContent('');
          this.$store.commit({type: 'updateContent', content: ''});
          this.$store.commit({type: 'setCharactersCount', count: 0});
          this.isProgrammaticTitleUpdate = true;
          this.noteTitle = '';
          this.isProgrammaticTitleUpdate = false;
          this.showStatsFooter = false;
          this.sheetRows = [];
          this.isSheetEditable = false;
          // Reset unsaved changes for new note
          this.hasUnsavedChanges = false;
        } else {
          // Load existing note
          if (!this.applyPrefetchedNote(newId)) {
            this.loadNote(newId);
          }
          this.isProgrammaticTitleUpdate = true;
          this.noteTitle = this.$store.getters.name;
          this.isProgrammaticTitleUpdate = false;
          // hasUnsavedChanges will be reset in loadNote
        }
      }
    },
    noteTitle: {
      handler() {
        if (this.isReadOnlySheet) return;
        if (!this.isProgrammaticTitleUpdate && !this.isLoadingNote) {
          this.markEdited();
          this.triggerDebouncedAutoSave();
        }
      },
      flush: 'sync'
    },
    noteType(newType) {
      if (newType === 'sheet' && !this.isSheetEditable) {
        if (this.autoSaveDebounceTimer) {
          clearTimeout(this.autoSaveDebounceTimer);
          this.autoSaveDebounceTimer = null;
        }
        this.hasUnsavedChanges = false;
      }
    }
  },
  data() {
    return {
      name: this.$store.getters.name,
      editor: null,
      atomAdapter: null,
      atomStatuses: {},
      textAtomActions: [
        { name: 'checkbox', label: t('atoms.checkbox'), icon: 'check_box' },
        { name: 'checklist', label: t('atoms.checklist'), icon: 'checklist' },
        { name: 'mask', label: t('atoms.mask'), icon: 'password' }
      ],
      noteService: null,
      noteTitle: '',
      showStatsFooter: false,
      autoSaveDebounceTimer: null,
      autoSaveEnabled: localStorage.getItem('autoSaveEnabled') !== 'false', // Default true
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
      sheetRows: [],
      isSheetEditable: false
    }
  },
  beforeRouteEnter(to, from, next){
    next(vm => {
      if(vm.$store.getters.loggedIn === false){
        toastService.show(t('editor.loginRequired'));
        vm.$router.push("/");
      }
    })
  },
  beforeUnmount() {
    if (this.ownsEditorState()) {
      this.$store.commit('setEditorHasUnsavedChanges', false);
      this.$store.commit({ type: 'updateIsSaving', isSaving: false });
      this.$store.commit({type: 'updateIntervalId', autoSaveJobId: 0});
    }
    this.isUnmounted = true;
    window.removeEventListener('beforeunload', this.handleBeforeUnload);
    this.loadRequestId += 1;
    document.removeEventListener('click', this.handleClickOutsideFab);
    if (this.autoSaveDebounceTimer) {
      clearTimeout(this.autoSaveDebounceTimer);
      this.autoSaveDebounceTimer = null;
    }
    if (this.editor) {
      this.atomAdapter?.destroy();
      this.editor.destroy();
    }
    this.sheetRows = [];
    this.noteTitle = '';
    clearInterval(this.autoSaveJobId);
  },
  mounted() {
    window.addEventListener('beforeunload', this.handleBeforeUnload);
    document.addEventListener('click', this.handleClickOutsideFab);
    // Initialize autoSaveEnabled from localStorage and sync with store
    const savedAutoSave = localStorage.getItem('autoSaveEnabled');
    this.autoSaveEnabled = savedAutoSave !== 'false'; // Default true
    this.$store.commit({type: 'updateAutoSaveEnabled', autoSaveEnabled: this.autoSaveEnabled});
    
    this.noteService = new NoteService();
    
    this.runAutoSaveJob();
    this.editor = new MediumEditor('#editor', {
      targetBlank: true,
      paste: {
        forcePlainText: false,
        cleanPastedHTML: true,
        cleanAttrs: ['style', 'dir'],
        cleanTags: ['label', 'meta', 'script']
      },
      ...createMediumOptions(),
      extensions: createEditorAtomExtensions(MediumEditor, () => this.atomAdapter),
      'buttonLabels': 'fontawesome',
      placeholder: {
        text: t('editor.placeholder'),
        hideOnClick: true
      },
      autoLink: true
    });
    this.atomAdapter = markRaw(createTextEditorAtomAdapter({
      root: this.editor.elements[0],
      onContentReplaced: () => this.editor.checkContentChanged(this.editor.elements[0]),
      onChange: this.onTextContentChanged,
      onSelection: this.updateAtomStatuses,
      explain: message => toastService.show(message)
    }));
    this.updateAtomStatuses();
    this.$store.commit({type: 'updateRawText', content: this.atomAdapter.text()});
    this.$store.commit({type: 'setCharactersCount', count: this.atomAdapter.text().length});
    
    // Load note if ID exists
    if(this.id !== ''){
      if (!this.applyPrefetchedNote(this.id)) {
        this.loadNote(this.id);
      }
    }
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
      const grid = this.$refs.sheetEditor;
      if (grid?.inputBoxShow || grid?.inputBoxChanged) grid.inputBoxComplete();
      await this.$nextTick();
      if (this.isUnmounted || this.noteType === 'sheet' || !this.atomAdapter) return;
      const content = this.atomAdapter.serialize();
      const text = this.atomAdapter.text();
      if (content !== this.$store.getters.content) this.onTextContentChanged(content, text);
      await this.$nextTick();
    },
    savedRevision() {
      return JSON.stringify([this.noteTitle, this.noteType, this.noteType === 'sheet'
        ? serializeSheetRows(this.sheetRows) : this.atomAdapter.serialize()]);
    },
    preserveAtomSelection(event) {
      this.atomAdapter?.rememberSelection();
      event.preventDefault();
    },
    updateAtomStatuses() {
      if (!this.atomAdapter) return;
      this.atomStatuses = Object.fromEntries(this.textAtomActions.map(action =>
        [action.name, this.atomAdapter.actionStatus(action.name)]));
    },
    onTextContentChanged(content, text) {
      if (this.isUnmounted) return;
      this.$store.commit({type: 'updateContent', content});
      this.$store.commit({type: 'updateRawText', content: text});
      this.$store.commit({type: 'setCharactersCount', count: text.length});
      if (!this.isLoadingNote) {
        this.$store.commit({type: 'updateLock', updateLock: true});
        this.runEditTimeout();
        this.markEdited();
        this.triggerDebouncedAutoSave();
      }
    },
    consumePrefetchedNote(noteId) {
      const prefetchedNote = this.$store.getters.prefetchedNote;
      if (!prefetchedNote || prefetchedNote.id !== noteId) {
        return null;
      }

      this.$store.commit({type: 'clearPrefetchedNote'});
      return prefetchedNote;
    },
    applyLoadedNote(note, cacheResponse = false) {
      if (this.isUnmounted || (note.id && note.id !== this.id)) return;
      this.$store.commit({ type: 'setNoteMetadata', note: { ...note, id: note.id || this.id } });
      const noteType = resolveNoteType(note);
      this.$store.commit({type: 'updateNoteType', noteType: noteType});
      if (noteType === 'sheet') {
        this.isSheetEditable = true;
        this.sheetRows = extractSheetRows(note.content);
        this.$store.commit({type: 'updateContent', content: note.content});
        this.atomAdapter.replaceContent('');
        this.$store.commit({type: 'setCharactersCount', count: 0});
      } else {
        this.isSheetEditable = false;
        const content = serializeEditorContent(parseEditorContent(extractNoteTextContent(note.content)));
        this.sheetRows = [];
        this.$store.commit({type: 'updateContent', content: content});
        this.atomAdapter.replaceContent(content);
        this.$store.commit({type: 'updateRawText', content: this.atomAdapter.text()});
        this.$store.commit({type: 'setCharactersCount', count: this.atomAdapter.text().length});
      }
      this.$store.commit({type: "updateIfError", error: false});
      this.$store.commit({type: 'updateName', name: note.humanName});
      const noteDate = note.timestamp || note.lastModifiedDate || note.dateModified || note.modifiedAt || note.updatedAt || note.date;
      if (noteDate) {
        this.$store.commit({type: 'updateLastSavedAt', lastSavedAt: noteDate});
      }
      this.isProgrammaticTitleUpdate = true;
      this.noteTitle = note.humanName;
      this.isProgrammaticTitleUpdate = false;
      this.hasUnsavedChanges = false;
      if (cacheResponse) {
        cacheNote({
          ...note,
          ...(noteType === 'note' ? { content: this.atomAdapter.serialize() } : {}),
          id: note.id || this.id
        });
      }
    },
    applyPrefetchedNote(noteId) {
      if (!noteId || !this.editor) {
        return false;
      }

      const prefetchedNote = this.consumePrefetchedNote(noteId);
      if (!prefetchedNote) {
        return false;
      }

      this.isLoadingNote = true;
      this.applyLoadedNote(prefetchedNote, true);
      // Defer clearing the loading flag so that async MediumEditor
      // MutationObserver events still see isLoadingNote === true.
      this.$nextTick(() => {
        if (this.isUnmounted || this.id !== noteId) return;
        this.isLoadingNote = false;
        this.hasUnsavedChanges = false;
        if (this.autoSaveDebounceTimer) {
          clearTimeout(this.autoSaveDebounceTimer);
          this.autoSaveDebounceTimer = null;
        }
        this.focusLoadedNote(noteId);
      });
      return true;
    },
    focusLoadedNote(noteId) {
      this.$nextTick(() => {
        if (this.isUnmounted || this.id !== noteId || this.noteType !== 'note' || this.isLoadingNote) {
          return;
        }
        this.editor?.elements[0]?.focus({ preventScroll: true });
      });
    },
    handleClickOutsideFab(event) {
      if (this.fabOpen && this.$refs.fab && !this.$refs.fab.contains(event.target)) {
        this.fabOpen = false;
      }
    },
    onTitleFocus() {
      // When user focuses title input for new note, we don't show stats yet
      this.showStatsFooter = false;
      // Reset inactivity counter on user interaction
      this.$store.commit('resetInactivityCounter');
    },
    onEditorFocus() {
      // When user focuses editor for new note, show stats footer
      if (this.$store.getters.id === '') {
        this.showStatsFooter = true;
      }
      // Reset inactivity counter on user interaction
      this.$store.commit('resetInactivityCounter');
    },
    onNewNoteTypeChange(noteType) {
      const normalizedType = normalizeNoteType(noteType);
      if (normalizedType === this.noteType) {
        return;
      }

      this.$store.commit('resetInactivityCounter');
      this.$store.commit({type: 'updateNoteType', noteType: normalizedType});
      this.$store.commit({type: 'updateDraftNoteType', noteType: normalizedType});
      this.$store.commit({type: 'updateContent', content: ''});
      this.$store.commit({type: 'setCharactersCount', count: 0});
      this.hasUnsavedChanges = false;

      if (this.editor) {
        this.atomAdapter.replaceContent('');
      }

      if (normalizedType === 'sheet') {
        this.isSheetEditable = true;
        this.sheetRows = createEmptySheetRows();
      } else {
        this.isSheetEditable = false;
        this.sheetRows = [];
      }
    },
    onSheetChanged() {
      if (!this.isSheetEditable || this.isLoadingNote) {
        return;
      }

      this.$store.commit('resetInactivityCounter');
      this.markEdited();
      this.triggerDebouncedAutoSave();
    },
    addSheetRow() {
      if (!this.isSheetEditable) {
        return;
      }

      const nextRow = this.sheetColumns.reduce((record, columnName) => {
        record[columnName] = '';
        return record;
      }, {});

      this.sheetRows = [...this.sheetRows, nextRow];
      this.onSheetChanged();
    },
    addSheetColumn() {
      if (!this.isSheetEditable) {
        return;
      }

      const nextColumnName = `Column ${this.sheetColumns.length + 1}`;
      this.sheetRows = (this.sheetRows.length > 0 ? this.sheetRows : createEmptySheetRows(this.sheetColumns))
        .map(row => ({ ...row, [nextColumnName]: '' }));
      this.onSheetChanged();
    },
    loadNote(noteId, { useCache = true } = {}) {
      if (noteId && this.editor) {
        const session = getNoteSession(noteId);
        const requestId = ++this.loadRequestId;
        this.isLoadingNote = true;
        const cachedNote = useCache && this.$store.getters.editorTabs.some(tab => tab.id === noteId && tab.pinned)
          ? getCachedNote(noteId) : null;
        let noteLoaded = Boolean(cachedNote);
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
            noteLoaded = true;
          }).catch(() => {
            if (this.isUnmounted || this.id !== noteId || !isNoteSessionActive(noteId, session) || requestId !== this.loadRequestId) {
              return;
            }
            this.$store.commit({ type: 'updateIfError', error: true });
            if (!cachedNote) {
              toastService.error(t('editor.loadError'));
            }
          }).finally(() => {
            if (this.isUnmounted || this.id !== noteId || !isNoteSessionActive(noteId, session) || requestId !== this.loadRequestId) {
              return;
            }
            // Defer so async MediumEditor events still see isLoadingNote === true
            this.$nextTick(() => {
              if (this.isUnmounted || this.id !== noteId || !isNoteSessionActive(noteId, session) || requestId !== this.loadRequestId) return;
              this.isLoadingNote = false;
              this.hasUnsavedChanges = false;
              if (this.autoSaveDebounceTimer) {
                clearTimeout(this.autoSaveDebounceTimer);
                this.autoSaveDebounceTimer = null;
              }
              if (noteLoaded) {
                this.focusLoadedNote(noteId);
              }
            });
          });
      }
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
      let ownerTabId = this.$store.getters.activeTabId;
      let session = getNoteSession(ownerId);
      const ownerBucketId = this.bucketId;
      const ownerTimeout = this.$store.getters.lastTimeoutClearedAt;
      const canApply = () => !this.isUnmounted && this.ownsEditorState() &&
        this.id === ownerId && this.$store.getters.activeTabId === ownerTabId &&
        this.bucketId === ownerBucketId && this.$store.getters.lastTimeoutClearedAt === ownerTimeout &&
        (!ownerId || isNoteSessionActive(ownerId, session));
      this.$store.commit({type: 'updateIsSaving', isSaving: true});
      const promise = Promise.resolve().then(async () => {
        await this.flushPendingEdits();
        if (!canApply()) return false;
        if (this.isReadOnlySheet) {
          toastService.warning(t('editor.readOnly'));
          return false;
        }
        const titleValue = this.noteTitle;
        if (!titleValue?.trim()) {
          toastService.warning(t('editor.addTitle'));
          return false;
        }
        const noteType = this.noteType;
        const content = noteType === 'sheet' ? serializeSheetRows(this.sheetRows) : this.atomAdapter.serialize();
        const rawContent = noteType === 'sheet' ? stringifySheetRows(this.sheetRows) : this.atomAdapter.text();
        if (!(noteType === 'sheet' ? hasSheetContent(this.sheetRows) : rawContent.trim().length > 0)) {
          toastService.warning(t(noteType === 'sheet' ? 'editor.addSheetData' : 'editor.addNoteText'));
          return false;
        }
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
          this.$store.commit({type: 'updateId', id});
          this.$store.commit({type: 'updateDraftNoteType', noteType: 'note'});
          this.$store.commit({type: 'finalizeNewNoteTab', id, title: titleValue});
          ownerTabId = this.$store.getters.activeTabId;
          this.mountedTabId = ownerTabId;
          session = getNoteSession(id);
          this.$store.commit({type: 'updateContent', content: noteType === 'sheet'
            ? serializeSheetRows(this.sheetRows) : this.atomAdapter.serialize()});
          this.$store.commit({type: 'updateRawText', content: noteType === 'sheet'
            ? stringifySheetRows(this.sheetRows) : this.atomAdapter.text()});
          this.$store.commit({type: 'setCharactersCount', count: noteType === 'sheet'
            ? stringifySheetRows(this.sheetRows).length : this.atomAdapter.text().length});
          this.$store.commit('setEditorHasUnsavedChanges', this.hasUnsavedChanges);
          this.$store.commit({type: 'updateIsSaving', isSaving: true});
        }
        await this.flushPendingEdits();
        if (!canApply()) return false;
        const unchanged = revision === this.editRevision && snapshot === this.savedRevision();
        this.hasUnsavedChanges = !unchanged;
        this.$store.commit({type: 'updateName', name: titleValue});
        this.$store.commit({type: 'updateTabTitle', id: ownerId, title: titleValue});
        const lastSavedAt = new Date().toISOString();
        this.$store.commit({type: 'updateLastSavedAt', lastSavedAt});
        cacheNote({
          id: ownerId,
          bucketId: ownerBucketId,
          humanName: this.noteTitle,
          noteType: this.noteType,
          content: this.noteType === 'sheet'
            ? serializeSheetRows(this.sheetRows) : this.atomAdapter.serialize(),
          timestamp: lastSavedAt
        }, session);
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
          this.$store.commit({type: 'updateIsSaving', isSaving: false});
          if (this.hasUnsavedChanges) this.triggerDebouncedAutoSave();
        }
      });
      this.savePromise = promise;
      return promise;
    },
    clearAll: function () {
      if (this.isReadOnlySheet) {
        return;
      }
      toastService.show(t('editor.cleared'))
      if (this.noteType === 'sheet') {
        this.sheetRows = createEmptySheetRows();
        this.onSheetChanged();
        return;
      }
      this.$store.commit({type: 'setCharactersCount', count: 0});
      this.atomAdapter.clear();
    },
    runAutoSaveJob: function() {
      const autoSaveJobId = setInterval(() => {
        console.log("auto-save interval check");
        if(this.$store.getters.errorLoadingNote){
          return;
        }
        if(!this.$store.getters.canSave && !this.$store.getters.isSaving){
          this.triggerDebouncedAutoSave();
        }
      }, 300000);
      this.autoSaveJobId = autoSaveJobId;
      this.$store.commit({type: 'updateIntervalId', autoSaveJobId: autoSaveJobId});
    },
    
    triggerDebouncedAutoSave() {
      if (this.isUnmounted || this.navigationPending || this.isLoadingNote || this.isReadOnlySheet) {
        return;
      }
      // Only trigger debounced auto-save if enabled
      if (!this.autoSaveEnabled) {
        return;
      }
      
      // Clear existing timer
      if (this.autoSaveDebounceTimer) {
        clearTimeout(this.autoSaveDebounceTimer);
      }
      
      // Set new timer for 5 seconds
      this.autoSaveDebounceTimer = setTimeout(() => {
        this.performAutoSave();
      }, 5000);
    },
    
    performAutoSave() {
      if (this.isUnmounted || this.navigationPending || !this.autoSaveEnabled) return;
      if (this.isReadOnlySheet) {
        return;
      }
      // Check if there are unsaved changes
      if (!this.hasUnsavedChanges) {
        console.log("No unsaved changes, skipping auto-save");
        return;
      }
      
      // Validate that we have content before auto-saving
      if (!this.noteTitle || !this.noteTitle.trim()) {
        return;
      }
      
      // Check if editor has content
      const hasContent = this.noteType === 'sheet'
        ? hasSheetContent(this.sheetRows)
        : this.atomAdapter.text().trim().length > 0;
      if (!hasContent) {
        return;
      }
      
      // Perform save
      if (!this.$store.getters.errorLoadingNote && !this.$store.getters.canSave && !this.$store.getters.isSaving) {
        console.log("Performing auto-save");
        this.save();
      }
    },
    
    toggleAutoSave() {
      this.autoSaveEnabled = !this.autoSaveEnabled;
      localStorage.setItem('autoSaveEnabled', this.autoSaveEnabled.toString());
      
      // Update store
      this.$store.commit({type: 'updateAutoSaveEnabled', autoSaveEnabled: this.autoSaveEnabled});
      
      // Clear any pending auto-save when disabling
      if (!this.autoSaveEnabled && this.autoSaveDebounceTimer) {
        clearTimeout(this.autoSaveDebounceTimer);
        this.autoSaveDebounceTimer = null;
      }
      
      // Show feedback
      toastService.show(
        t(this.autoSaveEnabled ? 'status.autoSaveEnabled' : 'status.autoSaveDisabled')
      );
    },
    runEditTimeout: function(){
      setTimeout(() => {
        if (this.isUnmounted) return;
        this.$store.commit({type: 'updateLock', updateLock: false});
      }, 5000);
    }
  },
}
</script>

<style scoped>
/* Note Loading Overlay */
.note-loading-overlay {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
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

.title-input-section {
  margin-bottom: var(--spacing-lg);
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
  height: fit-content;
  min-height: 50vh;
  position: relative;
}

.sheet-container {
  width: 100%;
}

.sheet-actions {
  display: flex;
  gap: var(--spacing-sm);
  margin-top: var(--spacing-md);
  flex-wrap: wrap;
}

.sheet-action-btn {
  min-width: 120px;
}

.sheet-empty-state {
  padding: var(--spacing-md);
  color: var(--color-text-muted);
}

/* Dark mode support for note loading */
@media (prefers-color-scheme: dark) {
  .note-loading-overlay {
    background-color: rgba(30, 30, 30, 0.95);
  }
}

/* FAB (Floating Action Button) - CSS-only implementation */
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
</style>