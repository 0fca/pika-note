<template>
  <transition name="search-overlay">
    <div v-if="visible" class="search-overlay-backdrop" @click.self="close">
      <div id="note-search-palette" class="search-overlay-panel" role="dialog" aria-modal="true" :aria-label="$t('common.search')">
        <div class="search-input-wrapper">
          <span class="material-symbols-outlined search-icon">search</span>
          <input
            ref="searchInput"
            type="text"
            v-model="query"
            :placeholder="$t(useAiSearch ? 'search.aiPlaceholder' : 'search.placeholder')"
            :aria-label="$t('common.search')"
            class="search-input"
            @input="onInput"
            @keydown.esc="close"
            @keydown.enter="onEnterKey"
            :maxlength="useAiSearch ? 500 : undefined"
          />
          <label class="ai-toggle" :title="$t(useAiSearch ? 'search.keyword' : 'search.ai')">
            <input type="checkbox" v-model="useAiSearch" @change="onAiToggle" :aria-label="$t('search.aiLabel')" />
            <span class="ai-toggle-label">{{ $t('search.aiLabel') }}</span>
          </label>
          <button v-if="useAiSearch" type="button" class="ask-action ask-submit" :disabled="!query.trim() || !bucketId || aiState === 'loading'" @click="performAiSearch">{{ $t('search.askSubmit') }}</button>
          <button v-if="query" type="button" class="clear-btn" :aria-label="$t('search.clear')" @click="clearQuery">
            <span class="material-symbols-outlined">close</span>
          </button>
        </div>
        <div class="search-results">
          <template v-if="useAiSearch">
            <div v-if="aiState === 'loading'" class="search-status" role="status" aria-live="polite">
              <div class="search-spinner" aria-hidden="true"></div>
              <span>{{ $t('search.askLoading') }}</span>
              <button type="button" class="ask-action" @click="resetAsk">{{ $t('search.askCancel') }}</button>
            </div>
            <div v-else-if="aiState === 'error'" class="ai-response" role="alert">
              <div class="ai-error-message">{{ $t(aiErrorKey) }}</div>
            </div>
            <div v-else-if="aiResult" class="ai-response" role="status" aria-live="polite">
              <div class="ask-status-label">
                <span class="material-symbols-outlined" aria-hidden="true">{{ aiState === 'found' ? 'check_circle' : aiState === 'not_found' ? 'search_off' : 'info' }}</span>
                {{ $t(aiState === 'found' ? 'search.askFound' : aiState === 'not_found' ? 'search.askNotFound' : 'search.askUncertain') }}
              </div>
              <div class="ai-response-text">{{ aiResult.answer }}</div>
              <div v-if="aiResult.sources.length" class="ask-sources">
                <div class="ask-source-heading">{{ $t('search.askSources') }}</div>
                <ul>
                  <li v-for="source in aiResult.sources" :key="source.noteId || source.title">
                    <a v-if="source.noteId && aiState === 'found'" class="ask-source-link"
                      :href="$router.resolve('/editor/' + source.noteId).href"
                      @click.prevent="selectSource(source)">{{ source.title }}</a>
                    <span v-else>{{ source.title }}</span>
                  </li>
                </ul>
              </div>
              <p v-if="!aiResult.retrievalComplete" class="ask-coverage">
                {{ $t('search.askIncomplete') }}
              </p>
            </div>
            <div v-else class="search-status" role="status">
              <span class="material-symbols-outlined" aria-hidden="true">psychology</span>
              <span>{{ $t('search.askHelp') }}</span>
            </div>
          </template>
          <template v-else>
          <div v-if="loading" class="search-status">
            <div class="search-spinner"></div>
            <span>{{ $t('search.searching') }}</span>
          </div>
          <div v-else-if="searchError" class="search-status" role="alert">
            <span class="material-symbols-outlined">error</span>
            <span>{{ searchError }}</span>
          </div>
          <div v-else-if="query && results.length === 0 && searched" class="search-status">
            <span class="material-symbols-outlined">search_off</span>
            <span>{{ $t('search.noResults') }}</span>
          </div>
          <div v-else-if="!query" class="search-status">
            <span class="material-symbols-outlined">lightbulb</span>
            <span>{{ $t('search.help') }}</span>
          </div>
          <div
            v-for="note in results"
            :key="note.id"
            class="search-result-item"
            role="button"
            tabindex="0"
            @keydown.enter.prevent="selectNote(note)"
            @keydown.space.prevent="selectNote(note)"
            @click="selectNote(note)"
          >
            <div class="result-name">{{ note.humanName }}</div>
            <div class="result-date">{{ formatDate(note.timestamp) }}</div>
          </div>
          </template>
        </div>
      </div>
    </div>
  </transition>
</template>

<script>
import { t, formatDate } from '@/i18n';
import NoteService from '@/services/noteService';
import NoteAskService, { askErrorKey } from '@/services/noteAskService';

export default {
  name: 'SearchOverlay',
  emits: ['close', 'note-selected'],
  props: {
    visible: { type: Boolean, default: false },
    bucketId: { type: String, default: '' }
  },
  data() {
    return {
      query: '', results: [], loading: false, searched: false, searchError: '',
      searchRequestId: 0, debounceTimer: null, noteService: new NoteService(),
      useAiSearch: false, aiState: 'idle', aiResult: null, aiErrorKey: '',
      openingSource: false, askRequestId: 0, askController: null, noteAskService: new NoteAskService()
    };
  },
  watch: {
    visible(val) {
      if (val) this.$nextTick(() => this.$refs.searchInput?.focus());
      else this.resetSearch(true);
    },
    bucketId() {
      this.resetSearch(true);
    }
  },
  methods: {
    resetAsk() {
      this.askRequestId++;
      this.askController?.abort();
      this.askController = null;
      this.aiState = 'idle';
      this.aiResult = null;
      this.aiErrorKey = '';
    },
    resetSearch(clear = false) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
      this.searchRequestId++;
      this.loading = false;
      this.results = [];
      this.searched = false;
      this.searchError = '';
      this.resetAsk();
      if (clear) this.query = '';
    },
    onInput() {
      this.resetSearch();
      if (this.useAiSearch || !this.query.trim()) return;
      this.debounceTimer = setTimeout(() => this.search(), 300);
    },
    onEnterKey(event) {
      if (!this.useAiSearch || event?.isComposing) return;
      event?.preventDefault();
      this.performAiSearch();
    },
    onAiToggle() {
      this.resetSearch();
      if (!this.useAiSearch && this.query.trim())
        this.debounceTimer = setTimeout(() => this.search(), 300);
    },
    async performAiSearch() {
      const question = this.query.trim();
      const bucketId = this.bucketId;
      if (!this.visible || !this.useAiSearch || !bucketId || !question || this.aiState === 'loading') return;
      this.resetAsk();
      if (question.length > 500) {
        this.aiState = 'error';
        this.aiErrorKey = 'search.askInvalid';
        return;
      }
      const requestId = this.askRequestId;
      const controller = new AbortController();
      this.askController = controller;
      this.aiState = 'loading';
      const current = () => requestId === this.askRequestId && !controller.signal.aborted &&
        this.visible && this.useAiSearch && this.bucketId === bucketId && this.query.trim() === question;
      try {
        const result = await this.noteAskService.ask(bucketId, question, controller.signal);
        if (!current()) return;
        this.aiResult = result;
        this.aiState = result.status;
      } catch (error) {
        if (!current() || error?.name === 'AbortError') return;
        this.aiErrorKey = askErrorKey(error);
        this.aiState = 'error';
      } finally {
        if (requestId === this.askRequestId) this.askController = null;
      }
    },
    async search() {
      if (!this.query.trim() || !this.bucketId || this.useAiSearch) return;
      const requestId = ++this.searchRequestId;
      this.loading = true;
      this.searchError = '';
      try {
        const results = await this.noteService.searchNotes(this.bucketId, this.query.trim());
        if (requestId !== this.searchRequestId) return;
        this.results = results;
        this.searched = true;
      } catch {
        if (requestId !== this.searchRequestId) return;
        this.results = [];
        this.searched = false;
        this.searchError = t('search.failed');
      } finally {
        if (requestId === this.searchRequestId) this.loading = false;
      }
    },
    clearQuery() {
      this.resetSearch(true);
      this.$refs.searchInput?.focus();
    },
    close() {
      this.resetSearch(true);
      this.$emit('close');
    },
    async selectSource(source) {
      if (!this.visible || this.aiState !== 'found' || !source.noteId || this.openingSource) return;
      const requestId = this.askRequestId;
      const bucketId = this.bucketId;
      this.openingSource = true;
      try {
        const note = await this.noteService.getNote(source.noteId);
        if (!this.visible || requestId !== this.askRequestId || bucketId !== this.bucketId) return;
        if (!note || note.bucketId !== bucketId) throw new Error('Invalid source scope');
        this.selectNote({ ...note, id: source.noteId });
      } catch {
        if (this.visible && requestId === this.askRequestId) {
          this.aiState = 'error';
          this.aiErrorKey = 'search.askFailed';
        }
      } finally { this.openingSource = false; }
    },
    selectNote(note) {
      this.$emit('note-selected', note);
      this.close();
    },
    formatDate
  },
  beforeUnmount() { this.resetSearch(true); }
};
</script>

<style scoped>
.search-overlay-backdrop {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.5);
  z-index: 2000;
  display: flex;
  justify-content: center;
  padding-top: 10vh;
}

.search-overlay-panel {
  background: var(--color-background, #fff);
  border-radius: 12px;
  width: 90%;
  max-width: 560px;
  max-height: 70vh;
  display: flex;
  flex-direction: column;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.2);
  overflow: hidden;
  align-self: flex-start;
  position: relative;
}

.search-input-wrapper {
  display: flex;
  align-items: center;
  padding: 12px 16px;
  border-bottom: 1px solid var(--color-border, #e0e0e0);
  gap: 8px;
}

.search-icon {
  color: var(--color-text-secondary, #888);
  font-size: 24px;
}

.search-input {
  flex: 1;
  border: none !important;
  outline: none !important;
  box-shadow: none !important;
  font-size: 16px;
  color: var(--color-text, #333);
  background: transparent;
  margin: 0 !important;
  padding: 4px 0 !important;
  height: auto !important;
}

.search-input::placeholder {
  color: var(--color-text-secondary, #aaa);
}

.clear-btn {
  background: none;
  border: none;
  cursor: pointer;
  padding: 4px;
  color: var(--color-text-secondary, #888);
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
}

.clear-btn:hover {
  background: var(--color-background-soft, #f0f0f0);
}

.ai-toggle {
  display: flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  user-select: none;
  padding: 4px 8px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-secondary, #888);
  transition: background 0.15s, color 0.15s;
}

.ai-toggle:has(input:checked) {
  background: var(--color-primary, #0a4492);
  color: #fff;
}


.ai-toggle-label {
  pointer-events: none;
}

.ai-response {
  padding: 16px;
}

.ai-response-text {
  font-size: 14px;
  line-height: 1.7;
  color: var(--color-text, #333);
  white-space: pre-wrap;
  word-break: break-word;
}

.ask-status-label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-secondary, #777);
  margin-bottom: 10px;
}
.ask-status-label .material-symbols-outlined { font-size: 18px; }
.ask-sources, .ask-coverage {
  margin-top: 12px;
  font-size: 12px;
  color: var(--color-text-secondary, #777);
  overflow-wrap: anywhere;
}
.ask-source-link { color: var(--color-primary, #0a4492); text-decoration: underline; cursor: pointer; display: inline-block; padding: 5px 0; }
.ask-source-link:focus-visible { outline: 2px solid var(--color-primary, #0a4492); outline-offset: 2px; }
.ask-source-heading { font-weight: 600; }
.ask-sources ul { padding-left: 18px; margin: 4px 0; }
.ask-coverage { border-top: 1px solid var(--color-border, #ddd); padding-top: 10px; }
.ask-action {
  flex-shrink: 0;
  border: 1px solid var(--color-border, #ddd);
  border-radius: 6px;
  background: transparent;
  color: var(--color-text, #333);
  cursor: pointer;
  padding: 6px 9px;
  font-size: 12px;
}
.ask-submit { background: var(--color-primary, #0a4492); color: #fff; }
.ask-action:disabled { opacity: .5; cursor: default; }
.ai-error-message { color: #b91c1c; font-size: 13px; overflow-wrap: anywhere; }
.search-input { min-width: 0; }
.ai-toggle input {
  display: block;
  width: 1px;
  height: 1px;
  position: absolute;
  opacity: 0;
}
.ai-toggle:focus-within, .ask-action:focus-visible, .search-result-item:focus-visible {
  outline: 2px solid var(--color-primary, #0a4492);
  outline-offset: 2px;
}
@media (max-width: 480px) {
  .search-input-wrapper { padding: 10px; gap: 5px; }
  .search-overlay-panel { width: 96%; max-height: 80vh; }
  .search-status { flex-wrap: wrap; }
  .ask-action { padding: 6px; }
}

.search-results {
  flex: 1;
  overflow-y: auto;
  padding: 8px 0;
}

.search-status {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 24px 16px;
  color: var(--color-text-secondary, #888);
  font-size: 14px;
}

.search-spinner {
  width: 18px;
  height: 18px;
  border: 2px solid var(--color-border, #ddd);
  border-top-color: var(--color-primary, #0a4492);
  border-radius: 50%;
  animation: spin 0.6s linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

.search-result-item {
  padding: 12px 16px;
  cursor: pointer;
  transition: background 0.15s;
}

.search-result-item:hover {
  background: var(--color-background-soft, #f5f5f5);
}

.result-name {
  font-weight: 500;
  color: var(--color-text, #333);
  font-size: 14px;
}

.result-date {
  font-size: 12px;
  color: var(--color-text-secondary, #888);
  margin-top: 2px;
}

/* Transitions */
.search-overlay-enter-active {
  transition: opacity 0.2s ease;
}
.search-overlay-leave-active {
  transition: opacity 0.15s ease;
}
.search-overlay-enter-from,
.search-overlay-leave-to {
  opacity: 0;
}

.search-overlay-enter-active .search-overlay-panel {
  transition: transform 0.2s ease, opacity 0.2s ease;
}
.search-overlay-leave-active .search-overlay-panel {
  transition: transform 0.15s ease, opacity 0.15s ease;
}
.search-overlay-enter-from .search-overlay-panel {
  transform: scale(0.95);
  opacity: 0;
}
.search-overlay-leave-to .search-overlay-panel {
  transform: scale(0.95);
  opacity: 0;
}
</style>
