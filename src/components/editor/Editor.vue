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
    
    <label class="note-index-option">
      <input type="checkbox" v-model="indexingEnabled" :disabled="isLoadingNote || $store.getters.isSaving" @change="onIndexingPreferenceChange" />
      <span>{{ $t('editor.indexingEnabled') }}</span>
    </label>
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
          <li>
            <button id="attachment-fab-action" @click.stop="$emit('open-attachments')" class="btn-floating floating-btn-orange toolbar-icon" :title="$t('editor.openAttachments')">
              <span class="material-symbols-outlined fab-icon">attach_file</span>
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
    <div v-if="noteType !== 'sheet'" class="pika-format-ribbon" role="toolbar" :aria-label="$t('editor.fields')" @pointerdown="onRibbonPointerDown">
      <div class="pika-ribbon-group" v-for="group in formattingGroups" :key="group.name">
        <span class="pika-ribbon-label">{{ group.label }}</span>
        <div class="pika-ribbon-buttons">
          <button v-for="action in group.actions" :key="action.name" type="button"
            class="pika-format-button" :class="{ 'is-active': formattingState[action.name] }"
            :aria-label="action.label" :title="action.label" :aria-pressed="Boolean(formattingState[action.name])"
            @click="applyFormatting(action.name)">
            <span v-if="action.symbol" class="pika-format-symbol" :class="action.name">{{ action.symbol }}</span>
            <span v-else class="material-symbols-outlined" aria-hidden="true">{{ action.icon }}</span>
          </button>
        </div>
      </div>
      <div class="pika-ribbon-group">
        <span class="pika-ribbon-label">{{ $t('editor.fields') }}</span>
        <div class="pika-ribbon-buttons">
          <button v-for="action in textAtomActions" :key="action.name" type="button"
            class="pika-format-button" :disabled="!atomStatuses[action.name]?.enabled"
            :aria-label="action.label" :title="atomStatuses[action.name]?.reason || action.label"
            @click="runAtomAction(action.name)">
            <span class="material-symbols-outlined" aria-hidden="true">{{ action.icon }}</span>
          </button>
        </div>
      </div>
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
      handler(value) { this.$store.commit('setEditorHasUnsavedChanges', value); },
      immediate: true,
      flush: 'sync'
    },
    id(newId, oldId) {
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
          this.indexingEnabled = true;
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
    noteTitle() {
      if (this.isReadOnlySheet) {
        return;
      }
      // Only mark as unsaved if this is a user edit, not a programmatic update or note load
      if (!this.isProgrammaticTitleUpdate && !this.isLoadingNote) {
        // Mark as having unsaved changes when title changes
        this.hasUnsavedChanges = true;
        // Trigger debounced auto-save on title changes
        this.triggerDebouncedAutoSave();
      }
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
      formattingState: {},
      formattingGroups: [
        { name: 'font', label: t('format.bold'), actions: [
          { name: 'bold', label: t('format.bold'), symbol: 'B' },
          { name: 'italic', label: t('format.italic'), symbol: 'I' },
          { name: 'underline', label: t('format.underline'), symbol: 'U' },
          { name: 'strikethrough', label: t('format.strikethrough'), symbol: 'S' }
        ] },
        { name: 'paragraph', label: t('format.justifyLeft'), actions: [
          { name: 'justifyLeft', label: t('format.justifyLeft'), icon: 'format_align_left' },
          { name: 'justifyCenter', label: t('format.justifyCenter'), icon: 'format_align_center' },
          { name: 'justifyRight', label: t('format.justifyRight'), icon: 'format_align_right' },
          { name: 'orderedlist', label: t('format.orderedlist'), icon: 'format_list_numbered' },
          { name: 'unorderedlist', label: t('format.unorderedlist'), icon: 'format_list_bulleted' },
          { name: 'outdent', label: t('format.outdent'), icon: 'format_indent_decrease' },
          { name: 'indent', label: t('format.indent'), icon: 'format_indent_increase' }
        ] },
        { name: 'style', label: t('format.heading', { level: 2 }), actions: [
          ...[2,3,4,5,6].map(level => ({name: `h${level}`, label: t('format.heading', { level }), symbol: `H${level}`})),
          { name: 'quote', label: t('format.quote'), icon: 'format_quote' }
        ] },
        { name: 'link', label: t('format.anchor'), actions: [
          { name: 'anchor', label: t('format.anchor'), icon: 'link' },
          { name: 'unlink', label: t('format.anchor'), icon: 'link_off' }
        ] }
      ],
      textAtomActions: [
        { name: 'checkbox', label: t('atoms.checkbox'), icon: 'check_box' },
        { name: 'checklist', label: t('atoms.checklist'), icon: 'checklist' },
        { name: 'mask', label: t('atoms.mask'), icon: 'password' }
      ],
      noteService: null,
      noteTitle: '',
      indexingEnabled: true,
      showStatsFooter: false,
      autoSaveDebounceTimer: null,
      autoSaveEnabled: localStorage.getItem('autoSaveEnabled') !== 'false', // Default true
      hasUnsavedChanges: false,
      isProgrammaticTitleUpdate: false,
      isLoadingNote: false,
      loadRequestId: 0,
      isUnmounted: false,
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
    this.$store.commit('setEditorHasUnsavedChanges', false);
    this.$store.commit({ type: 'updateIsSaving', isSaving: false });
    this.isUnmounted = true;
    this.loadRequestId += 1;
    document.removeEventListener('click', this.handleClickOutsideFab);
    document.removeEventListener('selectionchange', this.updateFormattingState);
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
    const id = this.$store.getters.autoSaveJobId;
    clearInterval(id);
    this.$store.commit({type: 'updateIntervalId', autoSaveJobId: 0});
  },
  mounted() {
    document.addEventListener('click', this.handleClickOutsideFab);
    document.addEventListener('selectionchange', this.updateFormattingState);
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
      toolbar: false,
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
    this.updateFormattingState();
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
    onRibbonPointerDown(event) {
      // Preserve the actual text selection before a toolbar click steals focus.
      // Select controls do not exist in this ribbon; buttons can safely prevent focus.
      if (event.target.closest('button')) {
        this.atomAdapter?.rememberSelection();
        event.preventDefault();
      }
    },
    runAtomAction(name) {
      this.atomAdapter?.action(name);
      this.updateAtomStatuses();
      this.updateFormattingState();
    },
    updateFormattingState() {
      if (!this.editor || this.noteType === 'sheet') return;
      const selection = document.getSelection();
      if (!selection?.rangeCount || !this.editor.elements[0]?.contains(selection.anchorNode)) return;
      const state = {};
      for (const group of this.formattingGroups) {
        for (const action of group.actions) {
          const key = ({
            orderedlist: 'insertOrderedList', unorderedlist: 'insertUnorderedList',
            justifyLeft: 'justifyLeft', justifyCenter: 'justifyCenter', justifyRight: 'justifyRight'
          })[action.name] || action.name;
          if (/^h[2-6]$/.test(action.name) || action.name === 'quote') {
            const element = selection.anchorNode?.nodeType === 1 ? selection.anchorNode : selection.anchorNode?.parentElement;
            const tag = action.name === 'quote' ? 'blockquote' : action.name;
            state[action.name] = Boolean(element?.closest(tag));
          } else if (action.name !== 'anchor' && action.name !== 'unlink') {
            try { state[action.name] = document.queryCommandState(key); } catch { state[action.name] = false; }
          } else {
            const element = selection.anchorNode?.nodeType === 1 ? selection.anchorNode : selection.anchorNode?.parentElement;
            state[action.name] = action.name === 'anchor' && Boolean(element?.closest('a'));
          }
        }
      }
      this.formattingState = state;
    },
    applyFormatting(name) {
      const root = this.editor?.elements?.[0];
      if (!root || this.noteType === 'sheet') return;
      // Preserve native contenteditable typing marks. execCommand on a collapsed
      // caret toggles the *next characters*; on a range it formats that range.
      root.focus({ preventScroll: true });
      const selection = document.getSelection();
      if (!selection?.rangeCount || !root.contains(selection.anchorNode)) return;
      const commands = {
        orderedlist: 'insertOrderedList', unorderedlist: 'insertUnorderedList',
        quote: 'formatBlock', h2: 'formatBlock', h3: 'formatBlock',
        h4: 'formatBlock', h5: 'formatBlock', h6: 'formatBlock'
      };
      if (name === 'anchor') {
        // Prompting loses the selection; capture and restore it after the dialog.
        const selectedRange = selection.getRangeAt(0).cloneRange();
        const input = window.prompt(t('format.linkPlaceholder'), 'https://');
        selection.removeAllRanges();
        selection.addRange(selectedRange);
        if (input === null) return;
        let url;
        try {
          url = new URL(input.trim());
          if (!['https:', 'http:', 'mailto:'].includes(url.protocol)) return;
        } catch { return; }
        if (selection.isCollapsed) {
          document.execCommand('insertHTML', false, `<a href="${url.href.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}">${url.href.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</a>`);
        } else document.execCommand('createLink', false, url.href);
      } else {
        document.execCommand(commands[name] || name, false,
          /^h[2-6]$/.test(name) ? name.toUpperCase() : name === 'quote' ? 'BLOCKQUOTE' : null);
      }
      this.atomAdapter?.rememberSelection();
      this.updateFormattingState();
      this.updateAtomStatuses();
      // Native input and the adapter's observer own persistence/undo.
      this.editor.checkContentChanged(root);
      this.atomAdapter?.refresh();
    },
    onIndexingPreferenceChange() {
      if (this.isLoadingNote) return;
      this.hasUnsavedChanges = true;
      this.triggerDebouncedAutoSave();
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
        this.hasUnsavedChanges = true;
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
        this.$store.commit({type: 'updateContent', content: ''});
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
      this.indexingEnabled = note.indexingEnabled !== false;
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
      this.hasUnsavedChanges = true;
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
        const cachedNote = useCache ? getCachedNote(noteId) : null;
        let noteLoaded = Boolean(cachedNote);
        if (cachedNote) {
          this.applyLoadedNote(cachedNote);
        }
        return this.noteService.getNote(noteId)
          .then(note => {
            if (this.isUnmounted || this.id !== noteId || !isNoteSessionActive(noteId, session) || requestId !== this.loadRequestId) {
              return;
            }
            this.applyLoadedNote(note, true);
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
      this.loadNote(this.id, { useCache: false });
    },
    save: function () {
      if (this.isUnmounted) return;
      const ownerId = this.id;
      const session = getNoteSession(ownerId);
      const ownerTabId = this.$store.getters.activeTabId;
      const ownerBucketId = this.bucketId;
      const ownerTimeout = this.$store.getters.lastTimeoutClearedAt;
      const canApply = () => !this.isUnmounted && this.id === ownerId &&
        this.$store.getters.activeTabId === ownerTabId && this.bucketId === ownerBucketId &&
        this.$store.getters.lastTimeoutClearedAt === ownerTimeout &&
        (!ownerId || isNoteSessionActive(ownerId, session));
      if (this.isReadOnlySheet) {
        toastService.warning(t('editor.readOnly'));
        return;
      }
      // Reset auto-save debounce timer when user manually saves
      if (this.autoSaveDebounceTimer) {
        clearTimeout(this.autoSaveDebounceTimer);
        this.autoSaveDebounceTimer = null;
      }
      
      // Always use the noteTitle from the input field
      const titleValue = this.noteTitle;
      
      if (titleValue) {
        const content = this.noteType === 'sheet'
          ? serializeSheetRows(this.sheetRows)
          : this.atomAdapter.serialize();
        const rawContent = this.noteType === 'sheet'
          ? stringifySheetRows(this.sheetRows)
          : this.atomAdapter.text();
        const hasContent = this.noteType === 'sheet'
          ? hasSheetContent(this.sheetRows)
          : rawContent.trim().length > 0;

        if (!hasContent) {
          toastService.warning(t(this.noteType === 'sheet'
            ? 'editor.addSheetData'
            : 'editor.addNoteText'));
          return;
        }
        this.$store.commit({type: 'updateIsSaving', isSaving: true});
        if (this.$store.getters.id) {
          this.noteService.saveNote(this.id, titleValue, content, rawContent, this.noteType, this.indexingEnabled)
          .then((r) => {
            if (!canApply()) return;
            if(r.ok){
              toastService.success(t('editor.saved'));
              const now = new Date();
              this.$store.commit({type: 'updateLastSavedAt', lastSavedAt: `${now.toISOString()}`});
              // Update the title in store after saving
              this.$store.commit({type: 'updateName', name: titleValue});
             // Update tab title
             this.$store.commit({type: 'updateTabTitle', id: this.id, title: titleValue});
             // Reset unsaved changes flag
             this.hasUnsavedChanges = false;
             // Emit event to parent to reload notes list
             this.$emit('note-saved');
           } else {
             toastService.error(t('editor.serverError', { status: r.status }));
           }
           this.$store.commit({type: 'updateIsSaving', isSaving: false});
          }).catch(() => {
           if (!canApply()) return;
           toastService.error(t('editor.unexpectedError'));
           this.$store.commit({type: 'updateIsSaving', isSaving: false});
          });
        } else {
          this.noteService.addNote(this.bucketId, titleValue, content, rawContent, this.noteType, this.indexingEnabled).then((r) => {
           if (!canApply()) return;
           if(r.ok){
             r.json().then(json => {
               if (!canApply()) return;
               const id = json.payload.id;
               this.$store.commit({type: 'updateId', id: id});
               this.$store.commit({type: 'updateName', name: titleValue});
               this.$store.commit({type: 'updateDraftNoteType', noteType: 'note'});
               // Rename the Untitled draft tab in place
               this.$store.commit({type: 'finalizeNewNoteTab', id: id, title: titleValue});
               const now = new Date();
               this.$store.commit({type: 'updateLastSavedAt', lastSavedAt: `${now.toISOString()}`});
               // Reset unsaved changes flag
               this.hasUnsavedChanges = false;
               // Update URL to reflect the new note id
               if (this.$route.params.id !== id) {
                 this.$router.replace('/editor/' + id);
               }
               // Emit event to parent to reload notes list
               this.$emit('note-saved');
             });
             toastService.success(t('editor.created'))
           } else {
             toastService.error(t('editor.serverError', { status: r.status }));
           }
           this.$store.commit({type: 'updateIsSaving', isSaving: false});
          }).catch(() => {
           if (!canApply()) return;
           toastService.error(t('editor.unexpectedError'));
           this.$store.commit({type: 'updateIsSaving', isSaving: false});
          });
        }
      } else {
        toastService.warning(t('editor.addTitle'))
      }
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
      this.$store.commit({type: 'updateIntervalId', autoSaveJobId: autoSaveJobId});
    },
    
    triggerDebouncedAutoSave() {
      if (this.isReadOnlySheet) {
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
      if (this.isUnmounted) return;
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
.note-index-option {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--color-text-secondary, #999);
  font-size: 12px;
  margin: 0 0 8px;
  cursor: pointer;
}
.note-index-option input { position: static; opacity: 1; pointer-events: auto; }
</style>