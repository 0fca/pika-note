<template>
  <div>
    <Teleport to="#navbar-search">
      <div v-if="$store.getters.loggedIn" class="navbar-search">
        <span class="material-symbols-outlined" aria-hidden="true">search</span>
        <input
          type="search"
          readonly
          :placeholder="$t('workspace.search')"
          :aria-label="$t('workspace.search')"
          aria-haspopup="dialog"
          aria-controls="note-search-palette"
          :aria-expanded="showSearchOverlay"
          aria-keyshortcuts="Control+k Meta+k"
          @focus="openSearch"
          @click="openSearch"
          @keydown.enter.prevent="openSearch"
        />
        <kbd aria-hidden="true">Ctrl+K</kbd>
      </div>
    </Teleport>
    <!-- Edge Swipe Zone - mobile only, active when drawer is closed -->
    <div 
      v-if="!isDrawerOpen"
      class="edge-swipe-zone hide-on-large-only"
      @touchstart="handleEdgeSwipeStart"
      @touchmove="handleEdgeSwipeMove"
      @touchend="handleEdgeSwipeEnd"
    ></div>

    <!-- Drawer Overlay - mobile only -->
    <transition name="drawer-overlay">
      <div 
        v-if="isDrawerOpen" 
        class="drawer-overlay hide-on-large-only"
        @click="closeDrawer"
      ></div>
    </transition>

    <!-- Mobile Drawer -->
    <div 
      class="sidemenu-drawer hide-on-large-only"
      :class="{ 'drawer-open': isDrawerOpen }"
      :style="{ transform: drawerTransform }"
      @touchstart="handleDrawerTouchStart"
      @touchmove="handleDrawerTouchMove"
      @touchend="handleDrawerTouchEnd"
    >
      <div class="drawer-content">
        <!-- Login/Logout Button -->
        <div class="drawer-auth-section">
          <form v-if="!this.$store.getters.loggedIn" method="post" action="https://noteapi.lukas-bownik.net/Security/LocalLogin">
            <button class="btn-action drawer-auth-btn" type="submit">
              {{ $t('app.logIn') }}
            </button>
          </form>
          <form v-else method="post" action="https://api-core.lukas-bownik.net/Identity/Gateway/Logout" @submit="clearNoteCache">
            <button class="btn-action drawer-auth-btn" type="submit">
              {{ $t('app.logOut') }}
            </button>
          </form>
        </div>

        <!-- Applications Section (collapsible) -->
        <div class="drawer-apps-section">
          <button class="drawer-section-toggle" @click="toggleAppsMenu">
            <span class="drawer-section-title">{{ $t('workspace.applications') }}</span>
            <span class="material-symbols-outlined drawer-chevron" :class="{ 'drawer-chevron-open': appsMenuOpen }">expand_more</span>
          </button>
          <transition name="collapse">
            <div v-if="appsMenuOpen" class="drawer-apps-list">
              <a class="drawer-app-item" href="https://cloud.lukas-bownik.net/" title="Pika Cloudfront">
                <span class="material-symbols-outlined">cloud</span>
                <span>Pika Cloudfront</span>
              </a>
              <a class="drawer-app-item" href="https://core.lukas-bownik.net/" title="Pika Core">
                <span class="material-symbols-outlined">storage</span>
                <span>Pika Core</span>
              </a>
              <a class="drawer-app-item" href="https://ai.lukas-bownik.net/" title="Pika AI Assistant">
                <span class="material-symbols-outlined">chat</span>
                <span>Pika AI Assistant</span>
              </a>
              <a class="drawer-app-item" href="https://cloud.lukas-bownik.net/status" title="Pika Status">
                <span class="material-symbols-outlined">vital_signs</span>
                <span>Pika Status</span>
              </a>
            </div>
          </transition>
        </div>

        <div class="drawer-divider"></div>

        <!-- Version Label -->
        <div class="drawer-version">
          Pika Note v. {{ version }}
        </div>

        <div class="drawer-divider"></div>

        <!-- Bucket Select -->
        <div class="drawer-bucket-select" v-if="this.$store.getters.loggedIn">
          <Select 
            :dropdownText="$t('workspace.chooseBucket')"
            :entries="buckets" 
            @change="onBucketSelectChange" 
            v-if="this.$store.getters.loggedIn === true"
          />
        </div>
        
        <!-- Notes Controls -->
        <div class="drawer-notes-controls" v-if="this.$store.getters.loggedIn">
          <span v-if="overallCount !== null" class="notes-count">{{ $t('workspace.notesCount', { count: overallCount }) }}</span>
          <OrderSwitch @order-change="reloadOnOrderChange"/>
        </div>
        
        <!-- Notes List with Infinite Scroll -->
        <div class="drawer-notes-container" @scroll="handleScroll" ref="mobileNotesContainer">
          <Preloader 
            :message="$t('workspace.loadingNotes')"
            v-if="!loaded && this.$store.getters.loggedIn && !this.$store.getters.notesLoading"
          />
          <Error v-if="error"/>
          <Info 
            v-if="bucketId === '' && this.$store.getters.loggedIn === true" 
            :message="$t('workspace.chooseBucketAbove')"
          />
          
          <!-- Create New Note Card -->
          <div 
            v-if="this.$store.getters.loggedIn && bucketId !== ''" 
            class="card create-note-card z-depth-0"
            @click="createNewNoteAndCloseNav"
          >
            <div class="card-content">
              <span class="material-symbols-outlined create-icon">add_circle</span>
              <span class="create-text">{{ $t('empty.create') }}</span>
            </div>
          </div>
          
          <div v-if="this.$store.getters.loggedIn && notes.length > 0 && !error">
            <Note 
              v-for="note in notes"
              :key="note.id"
              :id="note.id"
              :name="note.humanName"
              :date="note.timestamp"
              @click="loadNoteIntoEditorAndCloseNav(note)"
              @note-deleted="handleNoteDeleted"
            />
          </div>
          
          <Info 
            v-if="notes.length == 0 && loaded && !error && loggedIn && this.bucketId !== ''" 
            :message="$t('workspace.firstNote')"
          />
          
          <InfiniteScrollLoader v-if="showInfiniteLoader" />
        </div>
      </div>
    </div>

    <!-- Bucket Selection Prompt Toast -->
    <transition name="toast">
      <div v-if="showBucketPrompt && this.$store.getters.loggedIn" class="bucket-prompt-toast">
        <div class="bucket-prompt-content">
          <span class="material-symbols-outlined">folder_open</span>
          <span>{{ $t('workspace.bucketPrompt') }}</span>
          <button @click="dismissBucketPrompt" class="dismiss-btn" :aria-label="$t('workspace.dismissBucketPrompt')">
            <span class="material-symbols-outlined">close</span>
          </button>
        </div>
      </div>
    </transition>
    
    <div class="workspace-layout">
      <!-- Desktop Sidebar - always visible on large screens -->
      <aside class="notes-sidebar hide-on-med-and-down">
        <div class="sidebar-header">
          <div class="bucket-select-wrapper">
            <Select 
              :dropdownText="$t('workspace.chooseBucket')"
              :entries="buckets" 
              @change="onBucketSelectChange" 
              v-if="this.$store.getters.loggedIn === true"
            />
          </div>
          <div class="list-controls">
            <span v-if="overallCount !== null" class="notes-count">{{ $t('workspace.notesCount', { count: overallCount }) }}</span>
            <OrderSwitch @order-change="reloadOnOrderChange"/>
          </div>
        </div>

        <div class="notes-list-container" @scroll="handleScroll" ref="notesContainer">
          <Preloader 
            :message="$t('workspace.loadingNotes')"
            v-if="!loaded && this.$store.getters.loggedIn && !this.$store.getters.notesLoading"
          />
          <Error v-if="error"/>
          <Info 
            v-if="bucketId === '' && this.$store.getters.loggedIn === true" 
            :message="$t('workspace.chooseBucketToView')"
          />
          
          <div 
            v-if="this.$store.getters.loggedIn && bucketId !== ''" 
            class="card create-note-card z-depth-0"
            @click="createNewNote"
          >
            <div class="card-content">
              <span class="material-symbols-outlined create-icon">add_circle</span>
              <span class="create-text">{{ $t('empty.create') }}</span>
            </div>
          </div>
          
          <transition-group name="slide-fade" appear v-if="this.$store.getters.loggedIn && notes.length > 0 && !error">
            <Note 
              v-for="note in notes"
              :key="note.id"
              :id="note.id"
              :name="note.humanName"
              :date="note.timestamp"
              @click="loadNoteIntoEditor(note)"
              @note-deleted="handleNoteDeleted"
            />
          </transition-group>
          
          <Info 
            v-if="notes.length == 0 && loaded && !error && loggedIn && this.bucketId !== ''" 
            :message="$t('workspace.firstNote')"
          />
          
          <InfiniteScrollLoader v-if="showInfiniteLoader" />
        </div>
      </aside>

      <!-- Editor Area -->
      <main
        class="editor-main"
        :inert="transitionBusy"
        :aria-busy="transitionBusy"
        @keydown.capture="onEditorActivity('keyboard')"
        @mousedown.passive="onEditorActivity('pointer')"
        @mousemove.passive="onEditorPointerMove"
        @touchstart.passive="onEditorActivity('touch')"
      >
        <EditorTabs 
          v-if="this.$store.getters.loggedIn === true && isDesktopLayout"
          @tab-selected="onTabSelected"
          @tab-reload="reloadPinnedTab"
          @tab-close="closeEditorTab"
        />
        <EmptyEditorState 
          v-if="showEmptyEditorState"
          :has-bucket="bucketId !== ''"
          @create-note="onEmptyStateCreate"
        />
        <Editor 
          v-if="showEditor && activeEditorType !== 'sheet'"
          :key="editorInstanceKey"
          ref="editor"
          @note-saved="onNoteSaved"
          @open-attachments="attachmentBladeOpen = true"
          @open-pdf-export="openPdfExport"
        />
        <SheetEditor
          v-else-if="showEditor"
          :key="editorInstanceKey"
          ref="sheetEditor"
          @note-saved="onNoteSaved"
          @open-attachments="attachmentBladeOpen = true"
          @open-pdf-export="openPdfExport"
        />
      </main>
      <AttachmentBlade
        :visible="attachmentBladeOpen"
        :note-id="this.$store.getters.id"
        :bucket-id="bucketId"
        @close="attachmentBladeOpen = false"
      />
    </div>

    <SearchOverlay
      :visible="showSearchOverlay"
      :bucketId="bucketId"
      @close="closeSearch"
      @note-selected="onSearchNoteSelected"
    />
    <PdfExportDialog v-if="pdfExportNote" :note="pdfExportNote" :blocked="pdfExportBlocked"
      @close="pdfExportNote = null" @attached="refreshExportAttachments" />

    <ConfirmDialog
      :visible="Boolean(unsavedDecision)"
      :message="$t('tabs.unsaved')"
      :confirmText="$t('tabs.save')"
      :discardText="$t('tabs.discard')"
      @confirm="resolveUnsavedDecision('save')"
      @discard="resolveUnsavedDecision('discard')"
      @cancel="resolveUnsavedDecision('cancel')"
    />
    <ConfirmDialog
      :visible="showDeleteConfirm"
      :message="$t('workspace.deleteConfirm')"
      :confirmText="$t('workspace.delete')"
      @confirm="confirmDeleteNote"
      @cancel="cancelDeleteNote"
    />
  </div>
</template>

<script>
import Note from '@/components/molecules/Note';
import Editor from '@/components/editor/Editor';
import SheetEditor from '@/components/editor/SheetEditor';
import EditorTabs from '@/components/editor/EditorTabs';
import EmptyEditorState from '@/components/editor/EmptyEditorState';
import ConfirmDialog from '@/components/molecules/ConfirmDialog';
import Preloader from "@/components/molecules/Preloader";
import Error from "@/components/molecules/Error";
import Info from "@/components/molecules/Info";
import NoteService from "@/services/noteService";
import Select from '../molecules/Select.vue';
import OrderSwitch from '../molecules/OrderSwitch.vue';
import SearchOverlay from '../molecules/SearchOverlay.vue';
import InfiniteScrollLoader from '../molecules/InfiniteScrollLoader.vue';
import AttachmentBlade from '../attachments/AttachmentBlade.vue';
import { toastService } from '@/services/toastService';
import packageJson from '/package.json';
import UnauthorizedException from "../exceptions/UnauthorizedException";
import { resolveNoteType } from '@/services/noteContentService';
import { createBootStrategy } from '@/services/bootStrategy';
import { cacheNote, clearAllNoteCache, clearNoteCache, getCachedNote, getNoteSession } from '@/services/noteCacheService';
import PdfExportDialog from '../editor/PdfExportDialog.vue';
import { captureEditorPrint } from '@/services/pdfExportService';

const pageSize = 15;
const NEW_NOTE_TAB_ID = '__new_note__';
const INACTIVITY_CLOSE_DELAY_MS = 60000;
const ACTIVITY_RESET_THROTTLE_MS = 500;
const POINTER_ACTIVITY_THROTTLE_MS = 1000;
const USER_ACTIVITY_EVENT_NAME = 'pika-note:activity';

export default {
  name: 'WorkspaceLayout',
  components: {
    Error,
    Note,
    Editor,
    SheetEditor,
    EditorTabs,
    EmptyEditorState,
    ConfirmDialog,
    Preloader,
    Select,
    Info,
    OrderSwitch,
    SearchOverlay,
    InfiniteScrollLoader,
    AttachmentBlade,
    PdfExportDialog
  },
  async beforeRouteLeave(to) {
    if (to.params.id === this.$store.getters.id ||
        (!this.$store.getters.id && (to.path === '/editor' || to.path === '/'))) return true;
    if (this.transitionBusy || !this.loggedIn) return !this.transitionBusy;
    return this.runEditorTransition(() => {
      this.$store.commit('deactivateNote');
      return true;
    });
  },
  async beforeRouteUpdate(to) {
    if (this.transitionBusy) {
      return to.params.id === this.$store.getters.id ||
        (!this.$store.getters.id && (to.path === '/editor' || to.path === '/'));
    }
    if (to.params.id === this.$store.getters.id ||
        (!to.params.id && to.path === '/editor' && !this.$store.getters.id)) return true;
    if (!to.params.id) {
      return this.runEditorTransition(() => {
        this.$store.commit('clearAllTabs');
        this.$store.commit({ type: 'updateId', id: '' });
        return true;
      });
    }
    return this.runEditorTransition(() => this.activateNote(to.params.id, { navigate: false }));
  },
  computed: {
    pdfExportBlocked() {
      const editor = this.$refs.sheetEditor || this.$refs.editor;
      return !editor || editor.isLoadingNote || !this.showEditor || !this.$store.getters.id || this.$store.state.editorHasUnsavedChanges ||
        this.$store.getters.isSaving || this.$store.getters.errorLoadingNote ||
        this.$store.getters.authLoading || this.$store.getters.bucketsLoading ||
        Boolean(this.$store.getters.loadingError);
    },
    attachmentBladeOpen: {
      get() {
        return this.$store.getters.attachmentBladeOpen;
      },
      set(open) {
        this.$store.commit({ type: 'setAttachmentBladeOpen', open });
      }
    },
    order: {
      get() {
        return this.$store.getters.order;
      },
      set(order){
        this.$store.commit({type: 'updateOrder', order: order});
      }
    },
    loggedIn: {
      get() {
        return this.$store.getters.loggedIn;
      },
      set(loggedIn) {
        this.$store.commit({type: 'updateLoggedInState', loggedIn: loggedIn});
      },
    },
    showEditor() {
      return this.initialBucketsResolved && this.$store.getters.loggedIn === true &&
        (this.$store.getters.id !== '' || this.$route.path === '/editor');
    },
    showEmptyEditorState() {
      return this.$store.getters.loggedIn === true && this.$store.getters.id === '' && this.$route.path !== '/editor';
    },
    routeNoteId() {
      return this.$route.params.id ?? '';
    },
    activeEditorType() {
      return this.$store.getters.noteType;
    },
    activeTabId() {
      return this.$store.getters.activeTabId;
    },
    activeTab() {
      return this.$store.getters.editorTabs.find(tab => tab.id === this.activeTabId) ?? null;
    },
    bucketId() {
      return this.$store.getters.bucketUuid;
    },
    editorInstanceKey() {
      return `${this.editorGeneration}-${this.$store.getters.noteType}`;
    },
    inactivityTrackingKey() {
      return [
        this.showEditor,
        this.loggedIn,
        this.activeTab?.id ?? '',
        this.activeTab?.pinned === true
      ].join('|');
    },
    getActuallyLoaded() {
      return this.actuallyLoaded;
    }
  },
  mounted: function () {
    this.desktopLayoutQuery = window.matchMedia('(min-width: 993px)');
    this.desktopLayoutQuery.addEventListener('change', this.onDesktopLayoutChange);
    window.addEventListener('keydown', this.handlePrintShortcut, true);
    window.addEventListener('keydown', this.handleSearchShortcut, true);
    window.addEventListener(USER_ACTIVITY_EVENT_NAME, this.onExternalActivity);
    this.loggedIn = this.$store.getters.loggedIn;
    const routeId = this.routeNoteId;
    this.noteService = new NoteService();
    this.$store.commit({type: 'setBucketsLoading', bucketsLoading: true});
    this.noteService.getBuckets()
      .then(bucketsResponse => {
        if (!bucketsResponse.ok) {
          throw new UnauthorizedException();
        }
        return bucketsResponse.json();
      })
      .then(bucketsPayload => {
        this.$store.commit({type: 'setLoadingError', loadingError: ''});
        this.onBucketsPayloadReceived(bucketsPayload);
        this.loaded = true;
        this.loading = false;
        
        this.bootStrategy = createBootStrategy(routeId, {
          store: this.$store,
          noteService: this.noteService,
          buckets: this.buckets,
          isDesktopLayout: this.isDesktopLayout
        });

        this.bootStrategy.onBucketsReady({
          syncCurrentBucketSelection: () => this.syncCurrentBucketSelection()
        });

        return this.bootStrategy.execute({
          loadNotes: () => {
            this.notes = [];
            this.currentPage = 0;
            this.hasMoreNotes = true;
            this.loadNotes();
          },
          scrollToNote: (noteId) => this.scrollToNote(noteId),
          restorePinnedTabs: (noteId) => this.restorePinnedTabs(noteId)
        });
      })
      .catch((err) => {
        const wasLoggedIn = this.$store.getters.loggedIn;
        if (err instanceof UnauthorizedException || !wasLoggedIn) {
          this.$store.commit({type: 'updateLoggedInState', loggedIn: false});
          this.$store.commit({type: 'setLoadingError', loadingError: ''});
        } else if (wasLoggedIn) {
          this.$store.commit({type: 'setLoadingError', loadingError: this.$t('workspace.loadBucketsError')});
        }
      })
      .finally(() => {
        this.initialBucketsResolved = true;
        this.$store.commit({type: 'setBucketsLoading', bucketsLoading: false});
      });
    
    // Enable drawer functionality after mount
    this.$nextTick(() => {
      this.isMounted = true;
    });
    this.scheduleInactivityAutoClose();
  },
  beforeUnmount() {
    this.desktopLayoutQuery?.removeEventListener('change', this.onDesktopLayoutChange);
    this.resolveUnsavedDecision('cancel');
    if (this.bootStrategy) this.bootStrategy.cancelled = true;
    window.removeEventListener('keydown', this.handlePrintShortcut, true);
    window.removeEventListener('keydown', this.handleSearchShortcut, true);
    window.removeEventListener(USER_ACTIVITY_EVENT_NAME, this.onExternalActivity);
    this.clearInactivityAutoClose();
    // Clear infinite loader timer
    if (this.infiniteLoaderTimer) {
      clearTimeout(this.infiniteLoaderTimer);
    }
  },
  data: function () {
    return {
      isDesktopLayout: window.matchMedia('(min-width: 993px)').matches,
      desktopLayoutQuery: null,
      transitionBusy: false,
      unsavedDecision: null,
      editorGeneration: 0,
      notes: [],
      buckets: [],
      orderString: "ASC",
      overallCount: null,
      loaded: false,
      error: false,
      actuallyLoaded: 0,
      isLoadingMore: false,
      showInfiniteLoader: false,
      infiniteLoaderTimer: null,
      hasMoreNotes: true,
      currentPage: 0,
      isMounted: false,
      isDrawerOpen: false,
      drawerTransform: 'translateX(-100%)',
      isDraggingDrawer: false,
      drawerTouchStartX: 0,
      drawerTouchStartY: 0,
      drawerCurrentX: 0,
      swipeStartX: 0,
      swipeStartY: 0,
      showBucketPrompt: false,
      appsMenuOpen: false,
      version: packageJson.version,
      initialBucketsResolved: false,
      initialNotesResolved: false,
      showSearchOverlay: false,
      showDeleteConfirm: false,
      pendingDeleteNoteId: null,
      inactivityTimeoutId: null,
      lastPointerActivityAt: 0,
      lastInactivityResetAt: 0,
      bootStrategy: null,
      pdfExportNote: null,
      openingPdfExport: false
    }
  },
  watch: {
    loggedIn(value) { if (!value) this.resolveUnsavedDecision('cancel'); },
    '$store.getters.lastTimeoutClearedAt'() { this.resolveUnsavedDecision('cancel'); },
    editorInstanceKey() { this.pdfExportNote = null; },
    showEditor(value) { if (!value) this.pdfExportNote = null; },
    '$store.getters.drawerOpen'(newVal) {
      if (newVal && !this.isDrawerOpen) {
        this.openDrawer();
      } else if (!newVal && this.isDrawerOpen) {
        this.closeDrawer();
      }
    },
    inactivityTrackingKey() {
      this.scheduleInactivityAutoClose();
    }
  },
  methods: {
    onDesktopLayoutChange(event) {
      this.isDesktopLayout = event.matches;
      if (!event.matches || !this.loggedIn || !this.showEditor) return;
      const id = this.$store.getters.id;
      this.$store.commit({
        type: 'addOrReplaceTab',
        id: id || NEW_NOTE_TAB_ID,
        title: this.$store.getters.name || this.$t('workspace.untitled'),
        pinned: false
      });
      if (id) this.restorePinnedTabs(id);
    },
    resolveUnsavedDecision(choice) {
      const resolve = this.unsavedDecision;
      this.unsavedDecision = null;
      resolve?.(choice);
    },
    async runEditorTransition(action) {
      if (this.transitionBusy) return false;
      this.transitionBusy = true;
      const editor = this.$refs.sheetEditor || this.$refs.editor;
      const timeout = this.$store.getters.lastTimeoutClearedAt;
      const ownerId = this.$store.getters.id;
      const ownerSession = getNoteSession(ownerId);
      if (editor) editor.navigationPending = true;
      try {
        await editor?.flushPendingEdits?.();
        editor?.suspendAutoSave?.();
        if (editor?.savePromise) await editor.savePromise;
        if (editor?.hasUnsavedChanges) {
          const choice = await new Promise(resolve => { this.unsavedDecision = resolve; });
          if (choice === 'cancel') return false;
          if (choice === 'save' && !await editor.save()) return false;
          if (choice === 'discard') {
            clearNoteCache(this.$store.getters.id);
            this.$store.commit({ type: 'clearPrefetchedNote' });
          }
        }
        if (!this.loggedIn || this.$store.getters.lastTimeoutClearedAt !== timeout ||
            (ownerId && getNoteSession(ownerId) !== ownerSession)) return false;
        return await action() !== false;
      } catch {
        toastService.error(this.$t('editor.loadError'));
        return false;
      } finally {
        if (editor) {
          editor.navigationPending = false;
          if (!editor.isUnmounted && editor.hasUnsavedChanges) editor.triggerDebouncedAutoSave?.();
        }
        this.transitionBusy = false;
      }
    },
    async activateNote(noteId, { navigate = true, force = false } = {}) {
      if (this.bootStrategy) this.bootStrategy.cancelled = true;
      const pinned = this.$store.getters.editorTabs.some(tab => tab.id === noteId && tab.pinned);
      const cached = !force && pinned ? getCachedNote(noteId) : null;
      const editor = this.$refs.sheetEditor || this.$refs.editor;
      const revision = editor?.editRevision;
      const session = getNoteSession(this.$store.getters.id);
      const timeout = this.$store.getters.lastTimeoutClearedAt;
      const note = cached || await this.noteService.getNote(noteId);
      if (!this.loggedIn || timeout !== this.$store.getters.lastTimeoutClearedAt ||
          session !== getNoteSession(this.$store.getters.id) ||
          editor?.editRevision !== revision) return false;
      const bucket = this.buckets.find(entry => entry.id === note.bucketId);
      if (!bucket) throw new Error('Note bucket unavailable');
      this.$store.commit('deactivateNote');
      this.editorGeneration += 1;
      if (bucket.id !== this.bucketId) {
        this.$store.commit({ type: 'updateCurrentBucket', bucketName: bucket.text, bucketUuid: bucket.id });
        this.notes = [];
        this.currentPage = 0;
        this.hasMoreNotes = true;
        this.loadNotes();
      }
      this.$store.commit({ type: 'setPrefetchedNote', note: { ...note, id: noteId } });
      this.$store.commit({ type: 'updateId', id: noteId });
      this.$store.commit({ type: 'updateNoteType', noteType: resolveNoteType(note) });
      this.$store.commit({ type: 'updateName', name: note.humanName });
      this.$store.commit({ type: 'updateLastSavedAt', lastSavedAt: note.timestamp });
      if (this.isDesktopLayout) {
        this.$store.commit({ type: 'addOrReplaceTab', id: noteId, title: note.humanName, bucketId: note.bucketId, pinned });
      }
      if (navigate && this.$route.params.id !== noteId) await this.$router.push('/editor/' + noteId);
      return true;
    },
    async closeEditorTab(tabId) {
      const close = async () => {
        const active = tabId === this.$store.getters.activeTabId;
        if (active) {
          const tabs = this.$store.getters.editorTabs;
          const index = tabs.findIndex(tab => tab.id === tabId);
          const remaining = tabs.filter(tab => tab.id !== tabId);
          const next = remaining[Math.min(index, remaining.length - 1)];
          if (next && await this.selectEditorTab(next.id) === false) return false;
        }
        this.$store.commit({ type: 'closeTab', id: tabId });
        if (active && !this.$store.getters.activeTabId) this.onTabsEmpty();
        return true;
      };
      if (tabId !== this.$store.getters.activeTabId) return close();
      return this.runEditorTransition(close);
    },
    handleSearchShortcut(event) {
      if (!this.$store.getters.loggedIn || event.defaultPrevented || event.isComposing
          || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey
          || event.key?.toLowerCase() !== 'k') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) this.openSearch();
    },
    handlePrintShortcut(event) {
      captureEditorPrint(event, this.showEditor && !this.showSearchOverlay, this.openPdfExport);
    },
    async openPdfExport() {
      if (this.pdfExportNote || this.openingPdfExport || !this.showEditor) return;
      this.openingPdfExport = true;
      const key = this.editorInstanceKey;
      try {
        const editor = this.$refs.sheetEditor || this.$refs.editor;
        if (!editor || editor.isLoadingNote || editor.isUnmounted) return;
        await editor.preparePdfExport?.();
        await this.$nextTick();
        if (key !== this.editorInstanceKey || !this.showEditor) return;
        if (this.pdfExportBlocked || editor.hasUnsavedChanges) {
          toastService.warning(this.$t('pdf.saveFirst'));
          return;
        }
        this.pdfExportNote = { id: this.$store.getters.id, title: this.$store.getters.name };
      } finally {
        this.openingPdfExport = false;
      }
    },
    refreshExportAttachments() {
      // Reopening the blade reloads its server-authoritative list.
      this.attachmentBladeOpen = false;
      this.$nextTick(() => { this.attachmentBladeOpen = true; });
    },
    clearInactivityAutoClose() {
      if (this.inactivityTimeoutId !== null) {
        clearTimeout(this.inactivityTimeoutId);
        this.inactivityTimeoutId = null;
      }
    },
    getClosableActiveTab() {
      if (!this.isDesktopLayout || !this.showEditor) {
        return null;
      }

      const activeTab = this.activeTab;
      if (!activeTab || activeTab.pinned) {
        return null;
      }

      return activeTab;
    },
    scheduleInactivityAutoClose() {
      this.clearInactivityAutoClose();

      const activeTab = this.getClosableActiveTab();
      if (!activeTab) {
        return;
      }

      this.inactivityTimeoutId = window.setTimeout(() => {
        this.closeInactiveTab(activeTab.id);
      }, INACTIVITY_CLOSE_DELAY_MS);
    },
    onEditorPointerMove() {
      const now = Date.now();
      if (now - this.lastPointerActivityAt < POINTER_ACTIVITY_THROTTLE_MS) {
        return;
      }

      this.lastPointerActivityAt = now;
      this.onEditorActivity('pointermove', now);
    },
    onEditorActivity(source, now = Date.now()) {
      if (now - this.lastInactivityResetAt < ACTIVITY_RESET_THROTTLE_MS) {
        return;
      }
      if (!this.getClosableActiveTab()) {
        return;
      }

      this.lastInactivityResetAt = now;
      this.scheduleInactivityAutoClose();
    },
    onExternalActivity() {
      const now = Date.now();
      if (now - this.lastInactivityResetAt < ACTIVITY_RESET_THROTTLE_MS || !this.getClosableActiveTab()) {
        return;
      }

      this.lastInactivityResetAt = now;
      this.scheduleInactivityAutoClose();
    },
    async closeInactiveTab(expectedTabId) {
      const activeTab = this.getClosableActiveTab();
      if (!activeTab || activeTab.id !== expectedTabId) {
        return;
      }

      if (await this.closeEditorTab(expectedTabId)) toastService.show(this.$t('workspace.inactivityClosed'));
      this.scheduleInactivityAutoClose();
    },
    loadNotes() {
      this.overallCount = null;
      this.$store.commit({type: 'setLoadingError', loadingError: ''});
      this.$store.commit({type: 'setNotesLoading', notesLoading: true});
      const order = this.$store.getters.order;
      this.noteService.readData('/notes?order=' + order + "&pageSize=" + pageSize + "&bucketId=" + this.bucketId)
        .then(data => {
          if (this.$store.getters.loadingError) {
            this.$store.commit({type: 'setLoadingError', loadingError: ''});
          }
          this.onDataReceived(data);
          this.error = false;
        })
        .catch((err) => {
          const wasLoggedIn = this.$store.getters.loggedIn;
          if (err instanceof UnauthorizedException || !wasLoggedIn) {
            this.error = false;
            this.$store.commit({type: 'updateLoggedInState', loggedIn: false});
            this.$store.commit({type: 'setLoadingError', loadingError: ''});
          } else {
            this.error = this.bucketId !== "" && wasLoggedIn === true;
            if (wasLoggedIn) {
              this.$store.commit({type: 'setLoadingError', loadingError: this.$t('workspace.loadNotesError')});
            }
          }
          this.loaded = true;
        })
        .finally(() => {
          this.$store.commit({type: 'setNotesLoading', notesLoading: false});
          if (!this.initialNotesResolved) {
            this.initialNotesResolved = true;
          }
        });
    },
    loadMoreNotes() {
      if (this.isLoadingMore || !this.hasMoreNotes) return;
      
      this.isLoadingMore = true;
      
      // Show loader only if loading takes longer than 300ms
      this.infiniteLoaderTimer = setTimeout(() => {
        if (this.isLoadingMore) {
          this.showInfiniteLoader = true;
        }
      }, 300);
      
      this.currentPage++;
      
      const order = this.$store.getters.order;
      const offset = this.currentPage * pageSize;
      
      this.noteService.readData('/notes?order=' + order + "&pageSize=" + pageSize + "&offset=" + offset + "&bucketId=" + this.bucketId)
        .then(data => {
          if (data.payload && data.payload.length > 0) {
            this.notes.push(...data.payload);
            this.actuallyLoaded = this.notes.length;
            this.hasMoreNotes = data.payload.length === pageSize;
          } else {
            this.hasMoreNotes = false;
          }
        })
        .catch(() => {
          this.isLoadingMore = false;
          this.hasMoreNotes = false;
        })
        .finally(() => {
          clearTimeout(this.infiniteLoaderTimer);
          this.showInfiniteLoader = false;
          this.isLoadingMore = false;
        });
    },
    handleScroll(event) {
      const container = event.target;
      const scrollTop = container.scrollTop;
      const scrollHeight = container.scrollHeight;
      const clientHeight = container.clientHeight;
      
      if (scrollTop + clientHeight >= scrollHeight * 0.8) {
        this.loadMoreNotes();
      }
    },
    reloadOnOrderChange: function () {
      this.notes = [];
      this.loaded = false;
      this.currentPage = 0;
      this.hasMoreNotes = true;
      let order = this.$store.getters.order;
      if(order == 0){
        localStorage.setItem('order', 1);
        this.$store.commit({type: 'updateOrder', order: 1});
        order = 1;
      } else if(order == 1) {
        localStorage.setItem('order', 0);
        this.$store.commit({type: 'updateOrder', order: 0});
        order = 0;
      }
      this.loadNotes();
    },
    onDataReceived: function (data) {
      this.notes = data.payload;
      this.overallCount = Number.isSafeInteger(data.totalCount) && data.totalCount >= 0 ? data.totalCount : null;
      this.loaded = true;
      this.actuallyLoaded = this.notes.length;
    },
    syncCurrentBucketSelection() {
      const currentBucketUuid = this.$store.getters.bucketUuid;
      if (!currentBucketUuid) {
        this.showBucketPromptToast();
        return;
      }

      const matchingBucket = this.buckets.find(bucket => bucket.id === currentBucketUuid);
      if (!matchingBucket) {
        this.$store.commit({type: 'clearCurrentBucket'});
        this.showBucketPromptToast();
        return;
      }

      const nextBucketName = matchingBucket.text;
      if (this.$store.getters.bucketName !== nextBucketName) {
        this.$store.commit({
          type: 'updateCurrentBucket',
          bucketName: nextBucketName,
          bucketUuid: matchingBucket.id
        });
      }
    },
    onBucketsPayloadReceived: function(bucketsPayload) {
      if(bucketsPayload.success === true){
        for(let i in bucketsPayload.payload){
          this.buckets.push({
            id: bucketsPayload.payload[i].bucketId,
            text: bucketsPayload.payload[i].bucketName,
            encrypted: typeof bucketsPayload.payload[i].encrypted === 'boolean' ? bucketsPayload.payload[i].encrypted : null
          });
        }
        this.$store.commit({ type: 'setBucketEncryption', buckets: this.buckets });
      }
    },
    async onBucketSelectChange(e) {
      const select = e.target;
      const previous = this.bucketId;
      const bucketName = select.options[select.selectedIndex].text;
      const bucketUuid = select.value;
      const changed = await this.runEditorTransition(() => this.changeBucket(bucketName, bucketUuid));
      if (!changed) select.value = previous;
    },
    changeBucket(bucketName, bucketUuid) {
      if (this.bootStrategy) this.bootStrategy.cancelled = true;
      this.$store.commit({type: 'updateCurrentBucket', bucketName: bucketName, bucketUuid: bucketUuid});
      
      // Reset editor panes when switching buckets
      this.$store.commit('clearAllTabs');
      this.$store.commit({type: 'updateId', id: ''});
      this.$store.commit({type: 'updateNoteType', noteType: 'note'});
      this.$store.commit({type: 'updateName', name: ''});
      this.$store.commit({type: 'updateContent', content: ''});
      this.$store.commit({type: 'updateLastSavedAt', lastSavedAt: null});
      this.$store.commit({type: 'setCharactersCount', count: 0});
      if (this.$route.path !== '/') {
        this.$router.push('/');
      }
      
      this.notes = [];
      this.currentPage = 0;
      this.hasMoreNotes = true;
      this.loadNotes();
    },
    loadNoteIntoEditor(note) {
      if (note.id === this.$store.getters.id) return;
      return this.runEditorTransition(async () => {
        this.$store.commit('resetInactivityCounter');
        if (!await this.activateNote(note.id)) return false;
        this.$nextTick(() => this.scrollToNote(note.id));
      });
    },
    restorePinnedTabs(activeNoteId) {
      if (!this.isDesktopLayout || !activeNoteId) {
        return;
      }

      const pinnedNoteIds = this.$store.getters.persistedPinnedNoteTabIds
        .filter(noteId => noteId !== activeNoteId);

      if (pinnedNoteIds.length === 0) {
        return;
      }
      const session = getNoteSession(activeNoteId);
      const bucketId = this.bucketId;

      Promise.allSettled(
        pinnedNoteIds.map(noteId => {
          const cached = getCachedNote(noteId);
          const reusable = cached && this.buckets.some(bucket => bucket.id === cached.bucketId);
          return (reusable ? Promise.resolve(cached) : this.noteService.getNote(noteId))
          .then(note => ({
            id: noteId,
            title: note.humanName,
            bucketId: note.bucketId,
            noteType: resolveNoteType(note),
            note
          }));
        })
      ).then(results => {
        if (!this.loggedIn || this.bucketId !== bucketId || getNoteSession(activeNoteId) !== session) return;
        const restoredTabs = results
          .filter(result => result.status === 'fulfilled')
          .map(result => result.value);

        if (restoredTabs.length > 0) {
          this.$store.commit({ type: 'restorePinnedTabs', tabs: restoredTabs });
          restoredTabs.forEach(tab => cacheNote({ ...tab.note, id: tab.id }));
        }
      });
    },
    onEmptyStateCreate() {
      if (!this.bucketId) {
        toastService.show(this.$t('empty.chooseBucket'));
        if (window.matchMedia('(max-width: 992px)').matches) {
          this.openDrawer();
        } else {
          this.$nextTick(() => this.$el.querySelector('.notes-sidebar .bucket-select-wrapper button, .notes-sidebar .bucket-select-wrapper select, .notes-sidebar .bucket-select-wrapper a')?.focus());
        }
        return;
      }
      this.createNewNoteAndCloseNav();
    },
    createNewNote() {
      return this.runEditorTransition(() => this.openNewNote());
    },
    openNewNote() {
      if (this.bootStrategy) this.bootStrategy.cancelled = true;
      this.$store.commit('resetInactivityCounter');
      this.$store.commit('deactivateNote');
      this.editorGeneration += 1;
      this.$store.commit({type: 'updateId', id: ''});
      this.$store.commit({type: 'updateNoteType', noteType: this.$store.getters.draftNoteType});
      this.$store.commit({type: 'updateName', name: ''});
      this.$store.commit({type: 'updateContent', content: ''});
      this.$store.commit({type: 'updateLastSavedAt', lastSavedAt: null});
      this.$store.commit({type: 'setCharactersCount', count: 0});
      if (this.isDesktopLayout) {
        this.$store.commit({type: 'addOrReplaceTab', id: NEW_NOTE_TAB_ID, title: this.$t('workspace.untitled'), pinned: false});
      }
      if (this.$route.path !== '/editor') {
        this.$router.push('/editor');
      }
    },
    createNewNoteAndCloseNav() {
      this.createNewNote();
      this.closeDrawer();
    },
    loadNoteIntoEditorAndCloseNav(note) {
      this.loadNoteIntoEditor(note);
      this.closeDrawer();
    },
    closeSidenav() {
      // Backward compatibility - close custom drawer
      this.closeDrawer();
    },
    toggleAppsMenu() {
      this.appsMenuOpen = !this.appsMenuOpen;
    },
    onNoteSaved() {
      // Reload the notes list after successful save/update
      this.notes = [];
      this.currentPage = 0;
      this.hasMoreNotes = true;
      this.loaded = false;
      this.loadNotes();
    },
    handleEdgeSwipeStart(e) {
      // Only track swipes that start within 30px of the left edge
      if (e.touches[0].clientX <= 30) {
        this.swipeStartX = e.touches[0].clientX;
        this.swipeStartY = e.touches[0].clientY;
        this.isDraggingDrawer = true;
      } else {
        this.swipeStartX = -1;
      }
    },
    handleEdgeSwipeMove(e) {
      if (this.swipeStartX === -1 || this.swipeStartX > 30 || !this.isDraggingDrawer) return;
      
      e.preventDefault();
      const currentX = e.touches[0].clientX;
      const deltaX = currentX - this.swipeStartX;
      
      // Only allow positive movement (opening)
      if (deltaX > 0) {
        const drawerWidth = 300; // Match CSS
        const progress = Math.min(deltaX / drawerWidth, 1);
        this.drawerTransform = `translateX(${-100 + (progress * 100)}%)`;
      }
    },
    handleEdgeSwipeEnd(e) {
      if (this.swipeStartX === -1 || this.swipeStartX > 30) return;

      const endX = e.changedTouches[0].clientX;
      const endY = e.changedTouches[0].clientY;
      const deltaX = endX - this.swipeStartX;
      const deltaY = Math.abs(endY - this.swipeStartY);

      // Open drawer if swiped more than 100px horizontally and less than 50px vertically
      if (deltaX > 100 && deltaY < 50) {
        this.openDrawer();
      } else {
        // Reset transform if swipe wasn't sufficient
        this.drawerTransform = 'translateX(-100%)';
      }

      // Reset
      this.swipeStartX = -1;
      this.swipeStartY = -1;
      this.isDraggingDrawer = false;
    },
    handleDrawerTouchStart(e) {
      if (!this.isDrawerOpen) return;
      this.drawerTouchStartX = e.touches[0].clientX;
      this.drawerTouchStartY = e.touches[0].clientY;
      this.drawerCurrentX = e.touches[0].clientX;
      this.isDraggingDrawer = true;
    },
    handleDrawerTouchMove(e) {
      if (!this.isDraggingDrawer || !this.isDrawerOpen) return;
      
      this.drawerCurrentX = e.touches[0].clientX;
      const deltaX = this.drawerCurrentX - this.drawerTouchStartX;
      
      // Only allow negative movement (closing)
      if (deltaX < 0) {
        const drawerWidth = 300;
        const progress = Math.max(deltaX / drawerWidth, -1);
        this.drawerTransform = `translateX(${progress * 100}%)`;
      }
    },
    handleDrawerTouchEnd(e) {
      if (!this.isDraggingDrawer || !this.isDrawerOpen) return;
      
      const endX = e.changedTouches[0].clientX;
      const deltaX = endX - this.drawerTouchStartX;
      
      // Close if swiped more than 100px to the left
      if (deltaX < -100) {
        this.closeDrawer();
      } else {
        // Reset to open position
        this.drawerTransform = 'translateX(0)';
      }
      
      this.isDraggingDrawer = false;
    },
    openDrawer() {
      this.isDrawerOpen = true;
      this.drawerTransform = 'translateX(0)';
      document.body.style.overflow = 'hidden';
      
      // Sync store state
      if (!this.$store.getters.drawerOpen) {
        this.$store.commit({type: 'setDrawerOpen', drawerOpen: true});
      }
    },
    closeDrawer() {
      this.isDrawerOpen = false;
      this.drawerTransform = 'translateX(-100%)';
      document.body.style.overflow = '';
      
      // Sync store state
      if (this.$store.getters.drawerOpen) {
        this.$store.commit({type: 'setDrawerOpen', drawerOpen: false});
      }
    },
    showBucketPromptToast() {
      this.showBucketPrompt = true;
      setTimeout(() => {
        this.showBucketPrompt = false;
      }, 5000);
    },
    dismissBucketPrompt() {
      this.showBucketPrompt = false;
    },
    handleNoteDeleted(noteId) {
      // Show confirmation dialog
      this.pendingDeleteNoteId = noteId;
      this.showDeleteConfirm = true;
    },
    confirmDeleteNote() {
      const noteId = this.pendingDeleteNoteId;
      this.showDeleteConfirm = false;
      this.pendingDeleteNoteId = null;
      
      if (!noteId) return;
      clearAllNoteCache();
      
      // Immediately remove from UI
      this.notes = this.notes.filter(note => note.id !== noteId);
      this.actuallyLoaded = this.notes.length;
      
      // Close tab if open
      this.$store.commit({type: 'closeTab', id: noteId});
      
      // If the deleted note is currently loaded, clear it
      if (this.$store.getters.id === noteId) {
        this.$store.commit({type: 'updateId', id: ''});
        this.$store.commit({type: 'updateNoteType', noteType: 'note'});
        this.$store.commit({type: 'updateName', name: ''});
        this.$store.commit({type: 'updateContent', content: ''});
        this.$store.commit({type: 'updateLastSavedAt', lastSavedAt: null});
      }
      
      // Fire delete request in background
      this.noteService.removeNote(noteId)
        .then(response => {
          if (response.ok) {
            toastService.success(this.$t('workspace.deleted'));
          } else {
            toastService.error(this.$t('workspace.deleteFailed'));
            this.loadNotes();
          }
        })
        .catch(() => {
          toastService.error(this.$t('workspace.deleteError'));
          this.loadNotes();
        });
    },
    cancelDeleteNote() {
      this.showDeleteConfirm = false;
      this.pendingDeleteNoteId = null;
    },
    scrollToNote(noteId) {
      // Try desktop sidebar first, then mobile drawer
      const container = this.$refs.notesContainer || this.$refs.mobileNotesContainer;
      if (container) {
        const noteEl = container.querySelector(`[id="${CSS.escape(noteId)}"]`);
        if (noteEl) {
          noteEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }
    },
    onTabSelected(tabId) {
      if (tabId === this.$store.getters.activeTabId) return;
      return this.runEditorTransition(() => this.selectEditorTab(tabId));
    },
    async selectEditorTab(tabId) {
      if (tabId === NEW_NOTE_TAB_ID) {
        this.$store.commit('deactivateNote');
        this.editorGeneration += 1;
        this.$store.commit({ type: 'setActiveTab', id: tabId });
        this.$store.commit({type: 'updateId', id: ''});
        this.$store.commit({type: 'updateNoteType', noteType: this.$store.getters.draftNoteType});
        this.$store.commit({type: 'updateName', name: ''});
        this.$store.commit({type: 'updateContent', content: ''});
        this.$store.commit({type: 'updateLastSavedAt', lastSavedAt: null});
        this.$store.commit({type: 'setCharactersCount', count: 0});
        if (this.$route.path !== '/editor') {
          this.$router.push('/editor');
        }
        return;
      }

      return this.activateNote(tabId);
    },
    reloadPinnedTab(tabId) {
      const tab = this.$store.getters.editorTabs.find(editorTab => editorTab.id === tabId);
      if (!tab?.pinned) {
        return;
      }

      return this.runEditorTransition(async () => {
        clearNoteCache(tabId);
        if (tabId === this.$store.getters.id) {
          const editor = this.$refs.sheetEditor || this.$refs.editor;
          await editor?.reloadNote?.();
        } else await this.activateNote(tabId, { force: true });
      });
    },
    onTabsEmpty() {
      // All tabs closed, show empty state
      this.$store.commit({type: 'updateId', id: ''});
      this.$store.commit({type: 'updateNoteType', noteType: 'note'});
      this.$store.commit({type: 'updateName', name: ''});
      this.$store.commit({type: 'updateContent', content: ''});
      this.$store.commit({type: 'updateLastSavedAt', lastSavedAt: null});
      if (this.$route.path !== '/') {
        this.$router.push('/');
      }
    },
    clearNoteCache() {
      clearAllNoteCache();
    },
    openSearch() {
      if (!this.$store.getters.loggedIn) return;
      this.closeDrawer();
      this.showSearchOverlay = true;
    },
    closeSearch() {
      this.showSearchOverlay = false;
    },
    onSearchNoteSelected(note) {
      this.loadNoteIntoEditor(note);
      this.closeDrawer();
    }
  }
}
</script>

<style scoped>
/* ==========================================================================
   Responsive Hide Utilities
   ========================================================================== */

.hide-on-med-and-down {
  display: block;
}

.hide-on-large-only {
  display: block;
}

@media (max-width: 992px) {
  .hide-on-med-and-down {
    display: none !important;
  }
}

@media (min-width: 993px) {
  .hide-on-large-only {
    display: none !important;
  }
}

/* ==========================================================================
   Workspace Layout
   ========================================================================== */

.workspace-layout {
  display: flex;
  height: calc(var(--app-viewport-height, 100dvh) - 64px - var(--status-bar-height, 0px));
  width: 100%;
  overflow: hidden;
}

/* ==========================================================================
   Desktop Sidebar (always visible on large screens)
   ========================================================================== */

.notes-sidebar {
  width: 280px;
  min-width: 250px;
  max-width: 350px;
  background-color: var(--color-background-soft);
  border-right: 1px solid var(--color-border);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.sidebar-header {
  padding: var(--spacing-md);
  background-color: var(--color-background);
  border-bottom: 1px solid var(--color-border);
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: var(--spacing-sm);
}

.bucket-select-wrapper {
  width: 100%;
}

.list-controls {
  display: flex;
  flex-wrap: wrap;
  gap: var(--spacing-sm);
  justify-content: space-between;
  align-items: center;
}

.notes-list-container {
  flex: 1;
  overflow-y: auto;
  padding: var(--spacing-sm);
}

/* ==========================================================================
   Editor Area
   ========================================================================== */

.editor-main {
  flex: 1;
  overflow-y: auto;
  background-color: var(--color-background);
  display: flex;
  flex-direction: column;
}

@media (max-width: 992px) {
  .editor-main {
    width: 100%;
    min-height: 0;
  }
}

@media (max-width: 600px) {
  .editor-main {
    padding: 0;
  }
}

/* Editor content gets padding, tab bar does not */
.editor-main > .editor,
.editor-main > .empty-editor-state {
  padding: var(--spacing-lg);
  flex: 1;
  overflow-y: auto;
}

@media (max-width: 600px) {
  .editor-main > .editor,
  .editor-main > .empty-editor-state {
    padding: var(--spacing-sm);
  }
}

/* ==========================================================================
   Mobile Drawer
   ========================================================================== */

.sidemenu-drawer {
  position: fixed;
  top: 0;
  left: 0;
  width: 300px;
  max-width: 85vw;
  height: 100vh;
  background-color: var(--color-background);
  box-shadow: 2px 0 12px rgba(0, 0, 0, 0.2);
  z-index: 1001;
  transform: translateX(-100%);
  transition: transform 0.3s cubic-bezier(0.4, 0, 0.2, 1);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.sidemenu-drawer.drawer-open {
  transform: translateX(0);
}

.drawer-content {
  display: flex;
  flex-direction: column;
  min-height: 100%;
  pointer-events: auto;
  position: relative;
  z-index: 1;
}

/* Drawer Auth Section */
.drawer-auth-section {
  padding: var(--spacing-md);
  padding-top: calc(var(--spacing-md) + 8px);
}

.drawer-auth-btn {
  width: 100%;
  height: 48px;
  letter-spacing: 0.5px;
}

.drawer-auth-btn:hover {
  background: #083463 !important;
  color: white !important;
}

/* Drawer Applications Section - Collapsible */
.drawer-apps-section {
  padding: var(--spacing-md);
}

.drawer-section-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  background: none;
  border: none;
  cursor: pointer;
  padding: 0 var(--spacing-xs);
  margin-bottom: var(--spacing-sm);
}

.drawer-section-title {
  font-size: var(--font-size-sm);
  font-weight: var(--font-weight-semibold);
  color: var(--color-text-soft);
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.drawer-apps-list {
  display: flex;
  flex-direction: column;
  gap: var(--spacing-xs);
}

.drawer-app-item {
  display: flex;
  align-items: center;
  gap: var(--spacing-sm);
  padding: var(--spacing-sm) var(--spacing-md);
  color: var(--color-text);
  text-decoration: none;
  border-radius: 8px;
  transition: background-color 0.2s ease;
  font-weight: var(--font-weight-medium);
}

.drawer-app-item:hover {
  background-color: rgba(10, 68, 146, 0.1);
  color: var(--color-primary);
}

.drawer-app-item .material-symbols-outlined {
  color: var(--color-primary);
  font-size: 24px;
  flex-shrink: 0;
}

.drawer-app-item span:last-child {
  flex: 1;
}

/* Drawer Divider */
.drawer-divider {
  height: 1px;
  background-color: var(--color-border);
  margin: var(--spacing-md) var(--spacing-md);
}

/* Drawer Version */
.drawer-version {
  padding: var(--spacing-sm) var(--spacing-md);
  text-align: center;
  font-size: var(--font-size-sm);
  color: var(--color-text-soft);
  font-weight: var(--font-weight-medium);
}

/* Bucket Select in Drawer */
.drawer-bucket-select {
  padding: 0 var(--spacing-md);
}

/* Notes Controls in Drawer */
.drawer-notes-controls {
  display: flex;
  flex-wrap: wrap;
  gap: var(--spacing-sm);
  align-items: center;
  padding: var(--spacing-sm) var(--spacing-md);
}

.notes-count {
  color: var(--color-text-muted);
  font-size: var(--font-size-xs);
  font-weight: var(--font-weight-semibold);
  white-space: nowrap;
}

/* Notes List in Drawer */
.drawer-notes-container {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  padding: var(--spacing-sm);
}

/* ==========================================================================
   Shared Styles (sidebar + drawer)
   ========================================================================== */

.navbar-search {
  position: relative;
  display: flex;
  align-items: center;
  width: 100%;
  height: 40px;
  color: var(--color-nav-text);
}

.navbar-search input {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  height: 100%;
  margin: 0;
  padding: 0 88px 0 40px;
  border: 1px solid rgba(255, 255, 255, 0.3);
  border-radius: var(--radius-md);
  background: rgba(255, 255, 255, 0.12);
  color: inherit;
  font: inherit;
  line-height: normal;
  cursor: pointer;
  box-shadow: none;
}

.navbar-search input::placeholder {
  color: inherit;
  opacity: 0.85;
}

.navbar-search input:hover,
.navbar-search input:focus-visible {
  background: rgba(255, 255, 255, 0.2);
}

.navbar-search input:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 2px;
}

.navbar-search .material-symbols-outlined,
.navbar-search kbd {
  position: absolute;
  pointer-events: none;
  line-height: normal;
}

.navbar-search .material-symbols-outlined {
  left: 12px;
  font-size: 20px;
}

.navbar-search kbd {
  right: 12px;
  padding: 2px 6px;
  border: 1px solid rgba(255, 255, 255, 0.3);
  border-radius: var(--radius-sm);
  font-size: 12px;
}

@media (max-width: 992px) {
  .navbar-search input {
    padding-right: 12px;
  }

  .navbar-search kbd {
    display: none;
  }
}

/* Create New Note Card */
.create-note-card {
  cursor: pointer;
  background-color: var(--color-primary-mute) !important;
  border: 2px dashed var(--color-primary) !important;
  margin: var(--spacing-sm) !important;
  transition: all var(--transition-fast);
}

.create-note-card:hover {
  background-color: var(--color-primary-soft) !important;
  border-color: var(--color-primary-soft) !important;
  transform: translateY(-1px);
}

.create-note-card .card-content {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--spacing-sm);
  padding: var(--spacing-lg) !important;
}

.create-icon {
  color: var(--color-primary) !important;
  font-size: 2rem;
}

.create-note-card:hover .create-icon,
.create-note-card:hover .create-text {
  color: white !important;
}

.create-text {
  color: var(--color-primary) !important;
  font-weight: var(--font-weight-semibold);
  font-size: var(--font-size-lg);
}

/* ==========================================================================
   Drawer Overlay
   ========================================================================== */

.drawer-overlay {
  position: fixed;
  top: 0;
  left: 0;
  width: 100vw;
  height: 100vh;
  background-color: rgba(0, 0, 0, 0.5);
  z-index: 1000;
  cursor: pointer;
}

.drawer-overlay-enter-active,
.drawer-overlay-leave-active {
  transition: opacity 0.3s ease;
}

.drawer-overlay-enter-from,
.drawer-overlay-leave-to {
  opacity: 0;
}

/* Edge Swipe Zone */
.edge-swipe-zone {
  position: fixed;
  left: 0;
  top: 0;
  width: 30px;
  height: 100vh;
  z-index: 999;
  touch-action: none;
  pointer-events: auto;
}

/* ==========================================================================
   Bucket Prompt Toast
   ========================================================================== */

.bucket-prompt-toast {
  position: fixed;
  top: 80px;
  left: 50%;
  transform: translateX(-50%);
  background-color: rgba(245, 124, 0, 0.95);
  max-width: 90%;
  border-radius: 28px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.2);
  z-index: 1500;
  backdrop-filter: blur(10px);
}

.bucket-prompt-content {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 20px;
  color: white;
}

.bucket-prompt-content .material-symbols-outlined {
  font-size: 24px;
  flex-shrink: 0;
}

.bucket-prompt-content span {
  font-size: 14px;
  font-weight: 500;
  flex: 1;
}

.dismiss-btn {
  background: none;
  border: none;
  padding: 4px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  color: white;
  opacity: 0.9;
  transition: opacity 0.2s;
  flex-shrink: 0;
}

.dismiss-btn:hover {
  opacity: 1;
}

/* Toast transition */
.toast-enter-active, .toast-leave-active {
  transition: opacity 0.3s, transform 0.3s;
}

.toast-enter-from, .toast-leave-to {
  opacity: 0;
  transform: translateX(-50%) translateY(-10px);
}

/* Chevron for collapsible sections */
.drawer-chevron {
  font-size: 20px;
  color: var(--color-text-soft);
  transition: transform 0.2s ease;
}

.drawer-chevron-open {
  transform: rotate(180deg);
}

/* Collapse transition */
.collapse-enter-active,
.collapse-leave-active {
  transition: all 0.25s ease;
  overflow: hidden;
}

.collapse-enter-from,
.collapse-leave-to {
  opacity: 0;
  max-height: 0;
}

.collapse-enter-to,
.collapse-leave-from {
  opacity: 1;
  max-height: 300px;
}

/* Dark mode support */
@media (prefers-color-scheme: dark) {
  .bucket-prompt-toast {
    background-color: rgba(255, 152, 0, 0.95);
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.5);
  }
  
  .sidemenu-drawer {
    background-color: #1e1e1e;
    box-shadow: 2px 0 12px rgba(0, 0, 0, 0.5);
  }
  
  .drawer-overlay {
    background-color: rgba(0, 0, 0, 0.7);
  }
}
</style>
