<template>
  <transition name="attachment-blade">
    <aside
      v-if="visible"
      id="note-attachments"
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
        <div v-if="error" class="attachment-error card-panel" role="alert">
          <span>{{ error }}</span>
          <button type="button" aria-label="Dismiss attachment error" @click="error = ''">
            <span class="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </div>

        <section class="anchor-pane card-panel attached-section" aria-labelledby="attached-heading">
          <h2 id="attached-heading">Attached to this note</h2>
          <p v-if="!attachments.length">No attachments yet.</p>
          <div v-for="attachment in attachments" :key="attachment.id" class="attachment-row">
            <span class="attachment-name">{{ attachment.displayName }}</span>
            <button type="button" :disabled="downloading" @click="download(attachment)">Download</button>
            <button type="button" :disabled="!!navigationController" @click="goTo(attachment)">Go to</button>
          </div>
          <div v-for="pending in currentPendingUploads" :key="pending.id" class="pending-attachment">
            <strong>{{ pending.displayName }}</strong>
            <p role="status">{{ pendingMessage(pending) }}</p>
            <button v-if="pending.id === activePendingId" type="button" @click="cancelPendingWork">Pause</button>
            <button v-else type="button" :disabled="uploading || !!activePendingId" @click="retryPending(pending)">Retry</button>
          </div>
        </section>

        <section class="anchor-pane card-panel attachment-browser" aria-labelledby="attachment-browser-heading">
          <h2 id="attachment-browser-heading">Browse PikaCore files</h2>
          <label class="attachment-upload">
            <span>{{ uploading ? 'Uploading…' : 'Upload file' }}</span>
            <input type="file" :disabled="uploading || !!activePendingId" hidden @change="upload" />
          </label>
          <div class="attachment-controls">
            <select v-model="categoryId" aria-label="Category" @change="resetObjectList">
              <option value="" disabled>Category</option>
              <option v-for="category in categories" :key="category.id" :value="category.id">{{ category.name }}</option>
            </select>
            <input v-model="search" aria-label="Search files" placeholder="Search files or tag: <tag>" />
          </div>
          <p v-if="loading && !objects.length" role="status">Loading…</p>
          <div class="attachment-list">
            <div v-for="object in objects" :key="object.fullName" class="attachment-row">
              <span class="material-symbols-outlined">description</span>
              <span class="attachment-name" :title="object.humanName">{{ object.humanName }}</span>
              <button type="button" title="Attach" @click="attach(object)">Add</button>
            </div>
            <p v-if="!objects.length && !error && !loading">No files found.</p>
            <p v-if="loadingMore" role="status">Loading more…</p>
          </div>
        </section>
      </template>
      <ConfirmDialog
        :visible="!!navigationRecovery"
        :message="recoveryMessage"
        :confirm-text="navigationRecovery?.verified ? 'Open in PikaCore' : 'Open candidate'"
        @confirm="confirmNavigation"
        @cancel="cancelNavigation"
      />
    </aside>
  </transition>
</template>

<script>
import ConfirmDialog from '@/components/molecules/ConfirmDialog.vue';
import attachmentService from '@/services/attachmentService';
import storageService from '@/services/storageService';
import { authFetch } from '@/services/fetchClient';
import { prepareBufferedAttachment } from '@/services/bufferedAttachment.mjs';
import { waitForIndexedAttachment, resolveAttachmentNavigation } from '@/services/attachmentCategory.mjs';
import { loadPendingAttachments, savePendingAttachments } from '@/services/pendingAttachments.mjs';

export default {
  name: 'AttachmentBlade',
  components: { ConfirmDialog },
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
      pendingUploads: loadPendingAttachments(),
      activePendingId: '',
      resolutionController: null,
      navigationController: null,
      navigationTab: null,
      navigationRecovery: null,
      workVersion: 0,
      disposed: false,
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
  computed: {
    currentPendingUploads() {
      return this.pendingUploads.filter(item => item.noteId === this.noteId && item.bucketId === this.bucketId);
    },
    recoveryMessage() {
      const recovery = this.navigationRecovery;
      if (!recovery) return '';
      if (recovery.verified) return `Open "${recovery.displayName}" in PikaCore?`;
      return `The saved category is no longer available. A possible match for "${recovery.displayName}" was found in "${recovery.categoryName}" (${recovery.objectName}). Its identity cannot be verified from this saved attachment. Open it? This only fixes navigation, not the saved attachment.`;
    }
  },
  watch: {
    visible(value) {
      if (value) {
        this.$nextTick(() => {
          if (this.$refs.blade) this.$refs.blade.scrollTop = 0;
          this.observeResize();
        });
        this.load();
      } else {
        this.downloadController?.abort();
        this.cancelAttachmentWork();
      }
    },
    noteId: {
      immediate: true,
      handler() {
        this.downloadController?.abort();
        this.cancelAttachmentWork();
        this.attachments = [];
        return this.load();
      }
    },
    bucketId() {
      this.cancelAttachmentWork();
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
    persistPending() {
      if (!savePendingAttachments(this.pendingUploads)) {
        this.error = 'Pending upload details could not be saved in this browser. Pending items may not survive a reload.';
      }
    },
    pendingMessage(pending) {
      if (pending.phase === 'waiting') return 'Stored on PikaCore. Waiting for indexing before attaching…';
      if (pending.phase === 'attaching') return 'Indexing confirmed. Adding attachment…';
      if (pending.phase === 'failed') return 'Stored on PikaCore, but not confirmed attached. Retry without uploading again.';
      return 'Stored on PikaCore. Attachment pending; Retry checks indexing without uploading again.';
    },
    cancelPendingWork() {
      this.resolutionController?.abort();
      const pending = this.pendingUploads.find(item => item.id === this.activePendingId);
      if (pending) pending.phase = 'pending';
      this.resolutionController = null;
      this.activePendingId = '';
    },
    cancelNavigation() {
      this.navigationController?.abort();
      this.navigationTab?.close();
      this.navigationController = null;
      this.navigationTab = null;
      this.navigationRecovery = null;
    },
    cancelAttachmentWork() {
      this.workVersion += 1;
      this.cancelPendingWork();
      this.cancelNavigation();
    },
    async load() {
      this.error = '';
      const noteId = this.noteId;
      if (!noteId) return;
      try {
        await this.loadAttachments(noteId);
      } catch (error) {
        if (noteId === this.noteId) this.error = error.message;
      }
      if (this.visible && noteId === this.noteId) {
        await this.loadCategories();
      }
    },
    async loadAttachments(noteId) {
      const attachments = await attachmentService.list(noteId);
      if (noteId !== this.noteId) return;
      this.attachments = attachments;
      this.$store.commit({ type: 'setAttachmentCount', noteId, count: attachments.length });
    },
    async loadCategories() {
      if (!this.bucketId) return;
      try {
        this.categories = await storageService.categories(this.bucketId);
        this.categoryId = this.categories[0]?.id || '';
        this.page = 1;
        this.hasNextPage = false;
        this.objects = [];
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
      const firstRow = blade?.querySelector('.attachment-list .attachment-row');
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
      this.error = '';
      try {
        await this.addAttachment(this.noteId, {
          categoryId: this.categoryId,
          objectPath: object.fullName,
          displayName: object.humanName,
          size: object.size,
          lastModified: object.lastModified
        });
      } catch (error) {
        this.error = error.message;
      }
    },
    async addAttachment(noteId, metadata, signal) {
      await attachmentService.add(noteId, metadata, signal);
      await this.loadAttachments(noteId);
    },
    async retryPending(pending) {
      if (this.activePendingId || pending.noteId !== this.noteId || pending.bucketId !== this.bucketId || !this.visible) return;
      const controller = new AbortController();
      this.resolutionController = controller;
      this.activePendingId = pending.id;
      pending.phase = 'waiting';
      this.error = '';
      this.persistPending();
      try {
        const result = await waitForIndexedAttachment(storageService, pending.bucketId, pending, {
          signal: controller.signal,
          preferredCategoryId: this.categoryId
        });
        if (controller.signal.aborted) return;
        if (result.status !== 'found') {
          pending.phase = 'pending';
          if (result.status === 'incomplete') {
            this.error = 'The category lookup could not finish within its limits. The file is still pending; Retry or select it in the browser once indexing completes.';
          }
          return;
        }
        pending.phase = 'attaching';
        const saved = await attachmentService.add(pending.noteId, result.attachment, controller.signal);
        if (controller.signal.aborted) return;
        await this.loadAttachments(pending.noteId);
        if (controller.signal.aborted) return;
        this.pendingUploads = this.pendingUploads.filter(item => item.id !== pending.id);
        this.persistPending();
        if (saved?.categoryId && saved.categoryId !== result.attachment.categoryId) {
          this.error = 'This file was already attached with a different saved category. The saved category cannot be repaired here; Go to can help locate a matching file.';
        }
        await this.loadCategories();
      } catch (error) {
        if (controller.signal.aborted || error.name === 'AbortError') return;
        pending.phase = 'failed';
        this.error = `File stored on PikaCore, but attachment completion failed: ${error.message}`;
      } finally {
        if (this.resolutionController === controller) {
          this.resolutionController = null;
          this.activePendingId = '';
        }
      }
    },
    async upload(event) {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file) return;
      this.error = '';
      if (!this.bucketId || !this.noteId) {
        this.error = 'Select a bucket and save the note before uploading an attachment.';
        return;
      }
      const noteId = this.noteId;
      const bucketId = this.bucketId;
      const version = this.workVersion;
      this.uploading = true;
      try {
        const receipt = await storageService.upload(bucketId, file);
        const pending = {
          ...receipt, id: crypto.randomUUID(), noteId, bucketId, phase: 'pending'
        };
        if (this.disposed) this.pendingUploads = loadPendingAttachments();
        this.pendingUploads.push(pending);
        this.persistPending();
        // Preserve the receipt even if the user left while the remote upload completed.
        if (!this.disposed && version === this.workVersion && this.visible
          && noteId === this.noteId && bucketId === this.bucketId) {
          await this.retryPending(this.pendingUploads.find(item => item.id === pending.id));
        }
      } catch (error) {
        if (!this.disposed && version === this.workVersion) this.error = error.message;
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
      this.cancelNavigation();
      const knownCategory = this.categories.some(category => category.id === attachment.categoryId);
      const tab = knownCategory ? window.open('about:blank', '_blank') : null;
      if (knownCategory && !tab) {
        this.error = 'Please allow pop-ups to open PikaCore.';
        return;
      }
      if (tab) tab.opener = null;
      const controller = new AbortController();
      const noteId = this.noteId;
      const bucketId = attachment.bucketId || this.bucketId;
      this.navigationController = controller;
      this.navigationTab = tab;
      this.error = '';
      try {
        const actions = await attachmentService.actions(noteId, attachment.id, 'goto', controller.signal);
        if (controller.signal.aborted) return;
        if (!actions.goToUrl) throw new Error('Attachment browser link is unavailable');
        const url = new URL(actions.goToUrl);
        const categoryKeys = [...url.searchParams.keys()].filter(key => key.toLowerCase() === 'categoryid');
        const result = await resolveAttachmentNavigation(storageService, bucketId, {
          ...attachment,
          categoryId: attachment.categoryId || url.searchParams.get(categoryKeys[0])
        }, { signal: controller.signal });
        if (controller.signal.aborted) return;
        url.searchParams.set('search', attachment.displayName);
        if (result.status === 'candidate') {
          tab?.close();
          this.navigationTab = null;
          const { category, object, info } = result.candidate;
          categoryKeys.forEach(key => url.searchParams.delete(key));
          url.searchParams.set('categoryId', category.id);
          this.navigationRecovery = {
            url: url.href, displayName: object.humanName, objectName: info.name,
            categoryName: category.name || category.id, noteId, bucketId: this.bucketId
          };
          return;
        }
        if (result.status !== 'valid') {
          throw new Error('The saved category is unavailable and the correct file could not be identified unambiguously. Wait for indexing or locate the file directly in PikaCore. The saved category cannot be repaired here.');
        }
        categoryKeys.forEach(key => url.searchParams.delete(key));
        url.searchParams.set('categoryId', result.categoryId);
        if (!tab) {
          this.navigationRecovery = {
            url: url.href, displayName: attachment.displayName, verified: true,
            noteId, bucketId: this.bucketId
          };
          return;
        }
        tab.location.href = url.href;
        this.navigationTab = null;
      } catch (error) {
        tab?.close();
        if (!controller.signal.aborted) this.error = error.message;
      } finally {
        if (this.navigationController === controller && !this.navigationRecovery) {
          this.navigationController = null;
          this.navigationTab = null;
        }
      }
    },
    confirmNavigation() {
      const recovery = this.navigationRecovery;
      if (!recovery || this.navigationController?.signal.aborted
        || recovery.noteId !== this.noteId || recovery.bucketId !== this.bucketId) {
        this.cancelNavigation();
        return;
      }
      const tab = window.open(recovery.url, '_blank');
      if (!tab) {
        this.error = 'Please allow pop-ups to open PikaCore.';
        return;
      }
      tab.opener = null;
      this.cancelNavigation();
    }
  },
  mounted() {
    this.observeResize();
  },
  beforeUnmount() {
    this.disposed = true;
    this.cancelAttachmentWork();
    clearTimeout(this.searchTimer);
    this.downloadController?.abort();
    this.disconnectResizeObserver();
  }
};
</script>

<style scoped>
.attachment-blade { position: fixed; z-index: 1200; top: 0; right: 0; bottom: 0; width: min(420px, 92vw); box-sizing: border-box; padding: 1rem; overflow-y: auto; background: var(--color-background); border-left: 1px solid var(--color-border); box-shadow: -8px 0 24px rgba(0,0,0,.18); }
.attachment-blade.pinned { position: relative; inset: auto; z-index: 1; flex: 0 0 min(420px, 30vw); width: auto; height: 100%; box-sizing: border-box; box-shadow: none; }
.attachment-header, .attachment-header-actions, .attachment-row { display: flex; align-items: center; gap: .6rem; }
.attachment-header { justify-content: space-between; margin-bottom: 1rem; }
.attachment-header small { display: block; color: var(--color-text-soft); font-size: .75rem; }
.attachment-header button, .attachment-row button, .attachment-error button { border: 0; background: transparent; cursor: pointer; color: inherit; }
.anchor-pane { padding: .8rem; }
.anchor-pane h2 { margin: 0 0 .8rem; font-size: .95rem; font-weight: 600; }
.attachment-upload { display: block; padding: .7rem; margin-bottom: .8rem; border: 1px dashed var(--color-primary); text-align: center; cursor: pointer; }
.attachment-controls { display: grid; gap: .5rem; }
.attachment-controls select, .attachment-controls input { width: 100%; box-sizing: border-box; padding: .55rem; }
.attachment-list { display: grid; gap: .5rem; margin-top: 1rem; }
.attachment-row { min-width: 0; padding: .55rem; border-bottom: 1px solid var(--color-border); font-size: .82rem; }
.attachment-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.attachment-row a { white-space: nowrap; font-size: .75rem; }
.pending-attachment { margin-top: .8rem; padding: .8rem; border: 1px dashed var(--color-border); border-radius: var(--radius-md); overflow-wrap: anywhere; font-size: .82rem; }
.pending-attachment p { margin: .4rem 0; }
.pending-attachment button { cursor: pointer; }
.attachment-error { display: flex; align-items: flex-start; justify-content: space-between; gap: .6rem; padding: .8rem; overflow-wrap: anywhere; background-color: var(--color-error-mute) !important; color: var(--color-text); border-left: 4px solid var(--color-error); }
@media (min-width: 701px) {
  .attachment-blade.pinned .attachment-browser { margin-bottom: calc(var(--status-bar-height, 0px) + 1rem) !important; }
}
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
