import {createApp} from 'vue'
import { i18n, initializeLocale } from './i18n'
import {createRouter,createWebHistory} from 'vue-router'
import App from './App'
import About from './components/About'
import WorkspaceLayout from "@/components/workspace/WorkspaceLayout"
import Callback from "@/components/Callback"
import { createStore } from 'vuex'
import VueExcelEditor from 'vue3-excel-editor'
import { cacheNote, openNoteSession, closeNoteSession, deactivateNoteSession, setNoteCacheMetadata, reconcileNoteCacheAtStartup } from '@/services/noteCacheService'

const NEW_NOTE_TAB_ID = '__new_note__';
const PINNED_NOTE_TAB_IDS_STORAGE_KEY = 'pinnedNoteTabIds';
const BUCKET_NAME_STORAGE_KEY = 'bucketName';
const BUCKET_UUID_STORAGE_KEY = 'bucketUuid';

function isPersistablePinnedTabId(id) {
  return typeof id === 'string' && id !== '' && id !== NEW_NOTE_TAB_ID;
}

function sanitizePinnedNoteTabIds(ids) {
  return [...new Set((Array.isArray(ids) ? ids : []).filter(isPersistablePinnedTabId))];
}

function loadPersistedPinnedNoteTabIds() {
  const storedValue = localStorage.getItem(PINNED_NOTE_TAB_IDS_STORAGE_KEY);
  if (!storedValue) {
    return [];
  }

  try {
    return sanitizePinnedNoteTabIds(JSON.parse(storedValue));
  } catch (error) {
    return [];
  }
}

function persistPinnedNoteTabIds(ids) {
  const sanitizedIds = sanitizePinnedNoteTabIds(ids);

  if (sanitizedIds.length === 0) {
    localStorage.removeItem(PINNED_NOTE_TAB_IDS_STORAGE_KEY);
    return;
  }

  localStorage.setItem(PINNED_NOTE_TAB_IDS_STORAGE_KEY, JSON.stringify(sanitizedIds));
}

function loadInitialBucketState() {
  return {
    bucketName: localStorage.getItem(BUCKET_NAME_STORAGE_KEY) ?? "",
    bucketUuid: localStorage.getItem(BUCKET_UUID_STORAGE_KEY) ?? ""
  };
}

function hasActiveEditorSession(state) {
  // `count` tracks editor character count so untitled drafts still count as an active editor session.
  return state.id !== '' || state.activeTabId !== null || state.name !== '' || state.content !== '' || state.count > 0;
}

function logInactivityDebug(message, payload = {}) {
  if (process.env.NODE_ENV !== 'production' || process.env.VUE_APP_INACTIVITY_DEBUG === 'true') {
    console.log(message, payload);
  }
}

function noteMetadata(state, note = {}) {
  const bucketId = note.bucketId || state.noteMetadata[note.id]?.bucketId || state.bucketUuid;
  return { bucketId, encrypted: state.bucketEncryption[bucketId] ?? null };
}

function registerNote(state, note) {
  if (!note?.id || note.id === NEW_NOTE_TAB_ID) return {};
  const details = noteMetadata(state, note);
  state.noteMetadata[note.id] = details;
  setNoteCacheMetadata(note.id, details);
  return details;
}

function closeNote(state, noteId) {
  closeNoteSession(noteId, state.noteMetadata[noteId]);
  delete state.noteMetadata[noteId];
  if (state.prefetchedNote?.id === noteId) state.prefetchedNote = null;
  if (state.id === noteId) {
    state.content = '';
    state.rawText = '';
    state.name = '';
    state.count = 0;
    state.lastSavedAt = null;
    state.editorHasUnsavedChanges = false;
    state.isSaving = false;
  }
}

const routes = [
  { path: '/', name: 'index', component: WorkspaceLayout },
  { path: '/editor', name: 'new-editor', component: WorkspaceLayout },
  { path: '/editor/:id', name: 'editor', component: WorkspaceLayout },
  { path: '/about', component: About },
  { path: '/callback', name: 'callback', component: Callback }
]

const history =  createWebHistory()
const router = createRouter({routes: routes, history: history});

reconcileNoteCacheAtStartup();
const app = createApp(App);
initializeLocale();
app.use(i18n);
app.use(router)
app.use(VueExcelEditor)
const initialBucketState = loadInitialBucketState();
// Create a new store instance.
const store = createStore({
  state () {
    return {
      rawText: '',
      count: 0,
      content: '',
      name: '',
      limit: 20000,
      id: '',
      attachmentCount: 0,
      attachmentNoteId: '',
      attachmentBladeOpen: false,
      noteType: 'note',
      draftNoteType: 'note',
      order: localStorage.getItem('order') ?? 1,
      noteCount: localStorage.getItem('count') ?? 10,
      loggedIn: false,
      bucketName: initialBucketState.bucketName,
      bucketUuid: initialBucketState.bucketUuid,
      lastSavedAt: null,
      isSaving: false,
      editorHasUnsavedChanges: false,
      errorLoadingNote: false,
      updateLock: false,
      autoSaveJobId: 0,
      autoSaveEnabled: localStorage.getItem('autoSaveEnabled') !== 'false', // Default true
      authLoading: true,
      bucketsLoading: false,
      notesLoading: false,
      loadingError: '',
      drawerOpen: false,
      prefetchedNote: null,
      bucketEncryption: {},
      noteMetadata: {},
      // Inactivity counter: counts consecutive successful status checks
      inactivityCounter: 0,
      inactivityThreshold: 100,
      lastTimeoutClearedAt: 0,
      // Multi-tab state
      editorTabs: [],
      activeTabId: null,
      persistedPinnedNoteTabIds: loadPersistedPinnedNoteTabIds()
    }
  },
  mutations: {
    setEditorHasUnsavedChanges(state, value) {
      state.editorHasUnsavedChanges = value;
    },
    setAttachmentCount(state, payload) {
      if (payload.noteId !== state.id) return;
      state.attachmentNoteId = payload.noteId;
      state.attachmentCount = payload.count;
    },
    setAttachmentBladeOpen(state, payload) {
      state.attachmentBladeOpen = payload.open;
    },
    updateRawText (state, text) {
      state.rawText += text;
    },
    setCharactersCount(state, payload){
      state.count = payload.count;
    },
    increaseCharactersCounter(state){
      state.count++;
    },
    decreaseCharactersCounter(state){
      if(state.count === 0){
        return;
      }
      state.count--;
    },
    updateContent(state, payload){
      state.content = payload.content;
      if (state.id) {
        cacheNote({
          id: state.id,
          humanName: state.name,
          content: state.content,
          noteType: state.noteType,
          timestamp: state.lastSavedAt
        });
      }
    },
    updateName(state, payload){
      state.name = payload.name;
    },
    deactivateNote(state) {
      if (state.id) {
        // Rotate ownership even if a pinned tab shell remains open.
        deactivateNoteSession(state.id);
      }
      state.prefetchedNote = null;
      state.content = '';
      state.rawText = '';
    },
    updateId(state, payload){
      // Touch devices also have a logical editor session, even without the tab bar.
      if (state.id && state.id !== payload.id && !state.editorTabs.some(tab => tab.id === state.id)) {
        closeNote(state, state.id);
      }
      if (state.id !== payload.id) {
        state.content = '';
        state.rawText = '';
        state.count = 0;
        state.editorHasUnsavedChanges = false;
        state.isSaving = false;
      }
      state.id = payload.id; 
      if (payload.id) openNoteSession(payload.id, registerNote(state, { id: payload.id }));
    },
    updateNoteType(state, payload){
      state.noteType = payload.noteType;
    },
    updateDraftNoteType(state, payload){
      state.draftNoteType = payload.noteType;
    },
    updateOrder(state, payload){
      state.order = payload.order;
    },
    updateNoteCount(state, payload){
      state.noteCount = payload.noteCount;
    },
    updateLoggedInState(state, payload){
      state.loggedIn = payload.loggedIn;
    },
    updateCurrentBucket(state, payload){
      state.bucketUuid = payload.bucketUuid;
      state.bucketName = payload.bucketName;
      // Update localStorage when bucket changes
      localStorage.setItem(BUCKET_UUID_STORAGE_KEY, payload.bucketUuid);
      localStorage.setItem(BUCKET_NAME_STORAGE_KEY, payload.bucketName);
    },
    clearCurrentBucket (state) {
      state.bucketUuid = '';
      state.bucketName = '';
      localStorage.removeItem(BUCKET_UUID_STORAGE_KEY);
      localStorage.removeItem(BUCKET_NAME_STORAGE_KEY);
    },
    updateLastSavedAt(state, payload){
      state.lastSavedAt = payload.lastSavedAt;
    },
    updateIsSaving(state, payload){
      state.isSaving = payload.isSaving;
    },
    updateIfError(state, payload){
      state.errorLoadingNote = payload.error;
    },
    updateLock(state, payload){
      state.updateLock = payload.updateLock;
    },
    updateIntervalId(state, payload){
      state.autoSaveJobId = payload.autoSaveJobId;
    },
    updateAutoSaveEnabled(state, payload){
      state.autoSaveEnabled = payload.autoSaveEnabled;
    },
    setAuthLoading(state, payload){
      state.authLoading = payload.authLoading;
    },
    setBucketsLoading(state, payload){
      state.bucketsLoading = payload.bucketsLoading;
    },
    setNotesLoading(state, payload){
      state.notesLoading = payload.notesLoading;
    },
    setLoadingError(state, payload){
      state.loadingError = payload.loadingError;
    },
    setDrawerOpen(state, payload){
      state.drawerOpen = payload.drawerOpen;
    },
    setPrefetchedNote(state, payload){
      state.prefetchedNote = payload.note ?? null;
      if (payload.note) registerNote(state, payload.note);
    },
    setBucketEncryption(state, payload) {
      state.bucketEncryption = Object.fromEntries(payload.buckets.map(bucket => [bucket.id, bucket.encrypted]));
      Object.entries(state.noteMetadata).forEach(([id, details]) => {
        const next = registerNote(state, { id, ...details });
        const tab = state.editorTabs.find(tab => tab.id === id);
        if (tab) Object.assign(tab, next);
      });
    },
    setNoteMetadata(state, payload) {
      const details = registerNote(state, payload.note);
      const tab = state.editorTabs.find(tab => tab.id === payload.note.id);
      if (tab) Object.assign(tab, details);
    },
    clearPrefetchedNote(state){
      state.prefetchedNote = null;
    },
    incrementInactivityCounter(state){
      state.inactivityCounter++;
      const hasActiveSession = hasActiveEditorSession(state);
      logInactivityDebug('[inactivity] incrementInactivityCounter', {
        counter: state.inactivityCounter,
        threshold: state.inactivityThreshold,
        hasActiveEditorSession: hasActiveSession,
        activeTabId: state.activeTabId,
        tabCount: state.editorTabs.length,
        noteId: state.id
      });
      if(state.inactivityCounter >= state.inactivityThreshold && hasActiveSession){
        logInactivityDebug('[inactivity] threshold reached, clearing active editor session', {
          counter: state.inactivityCounter,
          activeTabId: state.activeTabId,
          tabCount: state.editorTabs.length,
          noteId: state.id
        });
        new Set([...state.editorTabs.map(tab => tab.id), state.id].filter(Boolean))
          .forEach(id => closeNote(state, id));
        // Unload current note
        state.id = '';
        state.noteType = 'note';
        state.name = '';
        state.content = '';
        state.count = 0;
        state.lastSavedAt = null;
        state.rawText = '';
        state.updateLock = false;
        state.inactivityCounter = 0;
        state.lastTimeoutClearedAt = Date.now();
        // Close all tabs
        state.editorTabs = [];
        state.activeTabId = null;
        state.persistedPinnedNoteTabIds = [];
        persistPinnedNoteTabIds(state.persistedPinnedNoteTabIds);
        logInactivityDebug('[inactivity] active editor session cleared', {
          lastTimeoutClearedAt: state.lastTimeoutClearedAt
        });
      }
    },
    resetInactivityCounter(state){
      state.inactivityCounter = 0;
    },
    // Tab mutations
    addOrReplaceTab(state, payload){
      const details = registerNote(state, payload);
      openNoteSession(payload.id, details);
      // payload: { id, title, pinned }
      const shouldPin = payload.pinned === true || state.persistedPinnedNoteTabIds.includes(payload.id);
      const existingIndex = state.editorTabs.findIndex(t => t.id === payload.id);
      if(existingIndex !== -1){
        state.editorTabs[existingIndex] = {
          ...state.editorTabs[existingIndex], ...details,
          title: payload.title ?? state.editorTabs[existingIndex].title,
          pinned: state.editorTabs[existingIndex].pinned || shouldPin
        };
        state.activeTabId = payload.id;
        return;
      }
      // Find unpinned, saved tab to replace
      const unpinnedIndex = state.editorTabs.findIndex(t => !t.pinned && t.id !== NEW_NOTE_TAB_ID && t.id === state.activeTabId);
      if(unpinnedIndex !== -1){
        closeNote(state, state.editorTabs[unpinnedIndex].id);
        // Replace the active unpinned tab
        state.editorTabs.splice(unpinnedIndex, 1, { id: payload.id, title: payload.title, pinned: shouldPin, ...details });
      } else {
        // Add new tab (pinned and unsaved notes stay open)
        state.editorTabs.push({ id: payload.id, title: payload.title, pinned: shouldPin, ...details });
      }
      if (shouldPin) {
        state.persistedPinnedNoteTabIds = sanitizePinnedNoteTabIds([...state.persistedPinnedNoteTabIds, payload.id]);
        persistPinnedNoteTabIds(state.persistedPinnedNoteTabIds);
      }
      state.activeTabId = payload.id;
    },
    addPinnedTab(state, payload){
      // Add as a new pinned tab (from double-click on tab)
      if (!isPersistablePinnedTabId(payload.id)) {
        return;
      }

      const existingIndex = state.editorTabs.findIndex(t => t.id === payload.id);
      if(existingIndex !== -1){
        state.editorTabs[existingIndex].pinned = true;
        state.persistedPinnedNoteTabIds = sanitizePinnedNoteTabIds([...state.persistedPinnedNoteTabIds, payload.id]);
        persistPinnedNoteTabIds(state.persistedPinnedNoteTabIds);
      }
    },
    finalizeNewNoteTab(state, payload){
      const details = registerNote(state, payload);
      openNoteSession(payload.id, details);
      const newNoteIndex = state.editorTabs.findIndex(tab => tab.id === NEW_NOTE_TAB_ID);
      if (newNoteIndex !== -1) {
        const previousTab = state.editorTabs[newNoteIndex];
        state.editorTabs.splice(newNoteIndex, 1, {
          ...previousTab, ...details,
          id: payload.id,
          title: payload.title ?? previousTab.title,
          pinned: false
        });
        if (state.activeTabId === NEW_NOTE_TAB_ID) {
          state.activeTabId = payload.id;
        }
        return;
      }

      const existingIndex = state.editorTabs.findIndex(tab => tab.id === payload.id);
      if (existingIndex !== -1) {
        state.editorTabs[existingIndex] = {
          ...state.editorTabs[existingIndex],
          title: payload.title ?? state.editorTabs[existingIndex].title
        };
      } else {
        state.editorTabs.push({
          id: payload.id,
          title: payload.title,
          pinned: false
        });
      }
      state.activeTabId = payload.id;
    },
    restorePinnedTabs(state, payload){
      const tabs = Array.isArray(payload.tabs) ? payload.tabs : [];
      const nextPinnedIds = [...state.persistedPinnedNoteTabIds];

      tabs.forEach(tab => {
        if (!isPersistablePinnedTabId(tab?.id)) {
          return;
        }
        const details = registerNote(state, tab);
        openNoteSession(tab.id, details);

        const existingIndex = state.editorTabs.findIndex(existingTab => existingTab.id === tab.id);
        if (existingIndex !== -1) {
          state.editorTabs[existingIndex] = {
            ...state.editorTabs[existingIndex], ...details,
            title: tab.title ?? state.editorTabs[existingIndex].title,
            pinned: true
          };
        } else {
          state.editorTabs.push({
            id: tab.id,
            title: tab.title,
            ...details,
            pinned: true
          });
        }

        nextPinnedIds.push(tab.id);
      });

      state.persistedPinnedNoteTabIds = sanitizePinnedNoteTabIds(nextPinnedIds);
      persistPinnedNoteTabIds(state.persistedPinnedNoteTabIds);
    },
    closeTab(state, payload){
      closeNote(state, payload.id);
      const index = state.editorTabs.findIndex(t => t.id === payload.id);
      if(index !== -1){
        state.editorTabs.splice(index, 1);
        state.persistedPinnedNoteTabIds = state.persistedPinnedNoteTabIds.filter(id => id !== payload.id);
        persistPinnedNoteTabIds(state.persistedPinnedNoteTabIds);
        // If we closed the active tab, activate another
        if(state.activeTabId === payload.id){
          if(state.editorTabs.length > 0){
            const newIndex = Math.min(index, state.editorTabs.length - 1);
            state.activeTabId = state.editorTabs[newIndex].id;
          } else {
            state.activeTabId = null;
            state.id = '';
            state.noteType = 'note';
            state.name = '';
            state.content = '';
            state.count = 0;
            state.lastSavedAt = null;
          }
        }
      }
    },
    setActiveTab(state, payload){
      state.activeTabId = payload.id;
    },
    updateTabTitle(state, payload){
      const tab = state.editorTabs.find(t => t.id === payload.id);
      if(tab){
        tab.title = payload.title;
      }
    },
    clearAllTabs(state){
      new Set([...state.editorTabs.map(tab => tab.id), state.id].filter(Boolean))
        .forEach(id => closeNote(state, id));
      state.prefetchedNote = null;
      state.editorTabs = [];
      state.activeTabId = null;
      state.persistedPinnedNoteTabIds = [];
      persistPinnedNoteTabIds(state.persistedPinnedNoteTabIds);
    }
  },
  getters: {
    attachmentCount(state) {
      return state.attachmentNoteId === state.id ? state.attachmentCount : 0;
    },
    attachmentBladeOpen(state) {
      return state.attachmentBladeOpen;
    },
    count (state) {
      return state.count;
    },
    name(state){
      return state.name;
    },
    content(state){
      return state.content;
    },
    limit(state){
      return state.limit;
    },
    id(state){
      return state.id;
    },
    noteType(state){
      return state.noteType;
    },
    draftNoteType(state){
      return state.draftNoteType;
    },
    order(state){
      return state.order;
    },
    noteCount(state){
      return state.noteCount;
    },
    loggedIn(state){
      return state.loggedIn;
    },
    bucketName(state){
      return state.bucketName;
    },
    bucketUuid(state){
      return state.bucketUuid;
    },
    lastSavedAt(state){
      return state.lastSavedAt;
    },
    isSaving(state){
      return state.isSaving;
    },
    errorLoadingNote(state){
      return state.errorLoadingNote;
    },
    canSave(state){
      return state.updateLock;
    },
    autoSaveJobId(state){
      return state.autoSaveJobId;
    },
    autoSaveEnabled(state){
      return state.autoSaveEnabled;
    },
    authLoading(state){
      return state.authLoading;
    },
    bucketsLoading(state){
      return state.bucketsLoading;
    },
    notesLoading(state){
      return state.notesLoading;
    },
    loadingError(state){
      return state.loadingError;
    },
    drawerOpen(state){
      return state.drawerOpen;
    },
    prefetchedNote(state){
      return state.prefetchedNote;
    },
    inactivityCounter(state){
      return state.inactivityCounter;
    },
    lastTimeoutClearedAt(state){
      return state.lastTimeoutClearedAt;
    },
    hasActiveEditorSession(state){
      return hasActiveEditorSession(state);
    },
    editorTabs(state){
      return state.editorTabs;
    },
    activeTabId(state){
      return state.activeTabId;
    },
    persistedPinnedNoteTabIds(state){
      return state.persistedPinnedNoteTabIds;
    }
  }
});
app.use(store);

app.mount('#app')
