<template>
  <transition name="attachment-blade">
    <aside
      v-if="visible"
      ref="blade"
      class="attachment-blade"
      :class="{ pinned: pinned }"
      aria-label="Note attachments"
      @scroll.passive="handleScroll"
    >
      <header class="attachment-header">
        <div>
          <strong>Attachments</strong>
          <small v-if="noteId">Browse and attach files from PikaCore</small>
        </div>
        <div class="attachment-header-actions">
          <button class="attachment-pin-button" type="button" title="Pin or unpin" @click="pinned = !pinned">
            <span class="material-symbols-outlined">dock_to_left</span>
          </button>
          <button type="button" title="Close" @click="$emit('close')">
            <span class="material-symbols-outlined">close</span>
          </button>
        </div>
      </header>

      <div v-if="!noteId" class="attachment-empty">Save the note before adding attachments.</div>
      <template v-else>
        <label class="attachment-upload">
          <span>{{ uploading ? 'Uploading…' : 'Upload file' }}</span>
          <input type="file" :disabled="uploading" hidden @change="upload" />
        </label>

        <div class="attachment-controls">
          <select v-model="categoryId" @change="loadObjects">
            <option value="" disabled>Category</option>
            <option v-for="category in categories" :key="category.id" :value="category.id">{{ category.name }}</option>
          </select>
          <input v-model="search" placeholder="Search files or tag: <tag>" />
        </div>

        <p v-if="error" class="attachment-error" role="alert">{{ error }}</p>
        <p v-if="loading && !objects.length" role="status">Loading…</p>
        <div class="attachment-list">
          <div v-for="object in objects" :key="object.fullName" class="attachment-row">
            <span class="material-symbols-outlined">description</span>
            <span class="attachment-name" :title="object.humanName">{{ object.humanName }}</span>
            <button type="button" title="Attach" @click="attach(object)">Add</button>
          </div>
          <p v-if="!objects.length && !error">No files found.</p>
          <p v-if="loadingMore" role="status">Loading more…</p>
        </div>

        <section class="attached-section">
          <strong>Attached to this note</strong>
          <div v-for="attachment in attachments" :key="attachment.id" class="attachment-row">
            <span class="attachment-name">{{ attachment.displayName }}</span>
            <button type="button" :disabled="downloading" @click="download(attachment)">Download</button>
            <button type="button" @click="goTo(attachment)">Go to</button>
          </div>
        </section>
      </template>
    </aside>
  </transition>
</template>

<script>
import attachmentService from '@/services/attachmentService';
import storageService from '@/services/storageService';
import { authFetch } from '@/services/fetchClient';
import { prepareBufferedAttachment } from '@/services/bufferedAttachment.mjs';

export default {
  name: 'AttachmentBlade',
  props: {
    visible: { type: Boolean, default: false },
    noteId: { type: String, default: '' },
    bucketId: { type: String, default: '' }
  },
  emits: ['close'],
  data() {
    return {
      pinned: false,
      categories: [],
      objects: [],
      attachments: [],
      categoryId: '',
      search: '',
      loading: false,
      uploading: false,
      downloading: false,
      downloadController: null,
      error: '',
      searchTimer: null,
      page: 1,
      pageSize: 10,
      hasNextPage: false,
      loadingMore: false,
      resizeObserver: null
    };
  },
  watch: {
    visible(value) {
      if (value) {
        this.$nextTick(() => this.observeResize());
        this.load();
      } else {
        this.downloadController?.abort();
      }
    },
    noteId() {
      this.downloadController?.abort();
      if (this.visible) this.load();
    },
    bucketId() {
      if (this.visible) {
        this.categories = [];
        this.categoryId = '';
        this.objects = [];
        this.resetObjectList();
        this.loadCategories();
      }
    },
    search() {
      clearTimeout(this.searchTimer);
      this.searchTimer = setTimeout(() => this.resetObjectList(), 250);
    }
  },
  methods: {
    async load() {
      if (!this.noteId) return;
      this.error = '';
      try {
        this.attachments = await attachmentService.list(this.noteId);
        this.resetObjectList();
        await this.loadCategories();
      } catch (error) {
        this.error = error.message;
      }
    },
    async loadCategories() {
      if (!this.bucketId) return;
      try {
        this.categories = await storageService.categories(this.bucketId);
        this.categoryId = this.categories[0]?.id || '';
        await this.loadObjects();
      } catch (error) {
        this.error = error.message;
      }
    },
    async loadObjects() {
      if (!this.bucketId || !this.categoryId) return;
      this.loading = true;
      const blade = this.$refs.blade;
      const scrollTop = blade?.scrollTop || 0;
      const appending = this.page > 1;
      try {
        await this.$nextTick();
        this.pageSize = this.calculatePageSize();
        const searchQuery = this.parseSearchQuery(this.search);
        const result = await storageService.objects(this.bucketId, this.categoryId, {
          page: this.page,
          pageSize: this.pageSize,
          search: searchQuery.search,
          tag: searchQuery.tag
        });
        this.objects = this.page === 1
          ? (result.objects || [])
          : [...this.objects, ...(result.objects || [])];
        this.hasNextPage = result.pagination?.hasNextPage === true;
        await this.$nextTick();
        if (appending && blade) {
          blade.scrollTop = scrollTop;
        }
        if (this.page === 1 && this.hasNextPage) {
          this.loadMoreIfNeeded();
        }
      } catch (error) {
        this.error = error.message;
      } finally {
        this.loading = false;
      }
    },
    async loadMore() {
      if (this.loading || this.loadingMore || !this.hasNextPage) return;
      this.loadingMore = true;
      this.page += 1;
      try {
        await this.loadObjects();
      } catch (error) {
        this.page -= 1;
      } finally {
        this.loadingMore = false;
      }
    },
    resetObjectList() {
      this.page = 1;
      this.hasNextPage = false;
      this.objects = [];
      if (this.bucketId && this.categoryId) {
        this.loadObjects();
      }
    },
    calculatePageSize() {
      const blade = this.$refs.blade;
      const firstRow = blade?.querySelector('.attachment-row');
      const rowHeight = firstRow?.getBoundingClientRect().height || 52;
      const list = blade?.querySelector('.attachment-list');
      const listTop = list?.getBoundingClientRect().top || 0;
      const availableHeight = Math.max(0, window.innerHeight - listTop - 16);
      const visibleRows = Math.max(1, Math.ceil(availableHeight / rowHeight));
      return Math.min(100, visibleRows + 10);
    },
    parseSearchQuery(value) {
      const query = value.trim();
      const tagMatch = query.match(/^tag:\s*(.*)$/i);

      if (tagMatch) {
        return {
          search: '',
          tag: tagMatch[1].trim() || '.*'
        };
      }

      return {
        search: query,
        tag: '.*'
      };
    },
    handleScroll() {
      const blade = this.$refs.blade;
      if (!blade || blade.scrollTop + blade.clientHeight < blade.scrollHeight - 200) return;
      this.loadMore();
    },
    loadMoreIfNeeded() {
      const blade = this.$refs.blade;
      if (!blade || !this.hasNextPage || this.loadingMore) return;
      if (blade.scrollHeight <= blade.clientHeight + 200) {
        this.loadMore();
      }
    },
    observeResize() {
      if (typeof ResizeObserver === 'undefined' || !this.$refs.blade) return;
      this.disconnectResizeObserver();
      this.resizeObserver = new ResizeObserver(() => {
        if (this.visible && this.categoryId && !this.loadingMore) {
          this.pageSize = this.calculatePageSize();
        }
      });
      this.resizeObserver.observe(this.$refs.blade);
    },
    disconnectResizeObserver() {
      this.resizeObserver?.disconnect();
      this.resizeObserver = null;
    },
    async attach(object) {
      try {
        await attachmentService.add(this.noteId, {
          categoryId: this.categoryId,
          objectPath: object.fullName,
          displayName: object.humanName,
          size: object.size,
          lastModified: object.lastModified
        });
        this.attachments = await attachmentService.list(this.noteId);
      } catch (error) {
        this.error = error.message;
      }
    },
    async upload(event) {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file || !this.bucketId) return;
      this.uploading = true;
      try {
        await storageService.upload(this.bucketId, file);
        await this.loadObjects();
      } catch (error) {
        this.error = error.message;
      } finally {
        this.uploading = false;
      }
    },
    async download(attachment) {
      this.downloadController?.abort();
      const controller = new AbortController();
      let timedOut = false;
      const timeout = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, 120000);
      this.downloadController = controller;
      this.downloading = true;
      this.error = '';
      try {
        const noteId = this.noteId;
        const url = await prepareBufferedAttachment(
          signal => attachmentService.actions(noteId, attachment.id, 'download', signal),
          authFetch,
          controller.signal
        );
        const link = document.createElement('a');
        link.href = url;
        link.rel = 'noopener';
        document.body.appendChild(link);
        link.click();
        link.remove();
      } catch (error) {
        if (timedOut) this.error = 'Attachment download timed out';
        else if (error.name !== 'AbortError') this.error = error.message;
      } finally {
        clearTimeout(timeout);
        if (this.downloadController === controller) {
          this.downloading = false;
          this.downloadController = null;
        }
      }
    },
    async goTo(attachment) {
      const tab = window.open('about:blank', '_blank');
      if (!tab) {
        this.error = 'Please allow pop-ups to open PikaCore.';
        return;
      }
      tab.opener = null;
      try {
        const actions = await attachmentService.actions(this.noteId, attachment.id, 'goto');
        if (!actions.goToUrl) throw new Error('Attachment browser link is unavailable');
        tab.location.href = actions.goToUrl;
      } catch (error) {
        tab.close();
        this.error = error.message;
      }
    }
  },
  mounted() {
    this.observeResize();
  },
  beforeUnmount() {
    clearTimeout(this.searchTimer);
    this.downloadController?.abort();
    this.disconnectResizeObserver();
  }
};
</script>

<style scoped>
.attachment-blade { position: fixed; z-index: 1200; top: 0; right: 0; bottom: 0; width: min(420px, 92vw); padding: 1rem; overflow-y: auto; background: var(--color-background); border-left: 1px solid var(--color-border); box-shadow: -8px 0 24px rgba(0,0,0,.18); }
.attachment-blade.pinned { position: relative; inset: auto; z-index: 1; flex: 0 0 min(420px, 30vw); width: auto; height: 100%; box-sizing: border-box; box-shadow: none; }
.attachment-header, .attachment-header-actions, .attachment-row { display: flex; align-items: center; gap: .6rem; }
.attachment-header { justify-content: space-between; margin-bottom: 1rem; }
.attachment-header small { display: block; color: var(--color-text-soft); font-size: .75rem; }
.attachment-header button, .attachment-row button { border: 0; background: transparent; cursor: pointer; color: inherit; }
.attachment-upload { display: block; padding: .7rem; margin-bottom: .8rem; border: 1px dashed var(--color-primary); text-align: center; cursor: pointer; }
.attachment-controls { display: grid; gap: .5rem; }
.attachment-controls select, .attachment-controls input { width: 100%; box-sizing: border-box; padding: .55rem; }
.attachment-list, .attached-section { display: grid; gap: .5rem; margin-top: 1rem; }
.attachment-row { min-width: 0; padding: .55rem; border-bottom: 1px solid var(--color-border); font-size: .82rem; }
.attachment-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.attachment-row a { white-space: nowrap; font-size: .75rem; }
.attachment-error { color: var(--color-error); }
@media (max-width: 700px) {
  .attachment-blade,
  .attachment-blade.pinned {
    position: fixed;
    inset: 0;
    width: 100vw;
    height: 100vh;
    flex: none;
    box-shadow: none;
  }

  .attachment-pin-button { display: none; }
}
</style>
