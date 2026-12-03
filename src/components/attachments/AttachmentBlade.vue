<template>
  <transition name="attachment-blade">
    <aside v-if="visible" class="attachment-blade" :class="{ pinned: pinned }" aria-label="Note attachments">
      <header class="attachment-header">
        <div>
          <strong>Attachments</strong>
          <small v-if="noteId">Browse and attach files from PikaCore</small>
        </div>
        <div class="attachment-header-actions">
          <button type="button" title="Pin or unpin" @click="pinned = !pinned">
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
          <input v-model="search" placeholder="Search files" @input="loadObjects" />
        </div>

        <p v-if="error" class="attachment-error" role="alert">{{ error }}</p>
        <p v-if="loading" role="status">Loading…</p>
        <div v-else class="attachment-list">
          <div v-for="object in objects" :key="object.fullName" class="attachment-row">
            <span class="material-symbols-outlined">description</span>
            <span class="attachment-name" :title="object.humanName">{{ object.humanName }}</span>
            <button type="button" title="Attach" @click="attach(object)">Add</button>
          </div>
          <p v-if="!objects.length && !error">No files found.</p>
        </div>

        <section class="attached-section">
          <strong>Attached to this note</strong>
          <div v-for="attachment in attachments" :key="attachment.id" class="attachment-row">
            <span class="attachment-name">{{ attachment.displayName }}</span>
            <button type="button" @click="download(attachment)">Download</button>
            <a :href="attachment.goToUrl" target="_blank" rel="noopener">Go to</a>
          </div>
        </section>
      </template>
    </aside>
  </transition>
</template>

<script>
import attachmentService from '@/services/attachmentService';
import storageService from '@/services/storageService';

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
      error: '',
      searchTimer: null
    };
  },
  watch: {
    visible(value) {
      if (value) this.load();
    },
    noteId() {
      if (this.visible) this.load();
    },
    bucketId() {
      if (this.visible) {
        this.categories = [];
        this.categoryId = '';
        this.objects = [];
        this.loadCategories();
      }
    },
    search() {
      clearTimeout(this.searchTimer);
      this.searchTimer = setTimeout(() => this.loadObjects(), 250);
    }
  },
  methods: {
    async load() {
      if (!this.noteId) return;
      this.error = '';
      try {
        this.attachments = await attachmentService.list(this.noteId);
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
      try {
        const result = await storageService.objects(this.bucketId, this.categoryId, this.search);
        this.objects = result.objects || [];
      } catch (error) {
        this.error = error.message;
      } finally {
        this.loading = false;
      }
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
      try {
        if (!attachment.downloadUrl) throw new Error('Attachment does not contain a download URL');
        window.open(attachment.downloadUrl, '_blank', 'noopener');
      } catch (error) {
        this.error = error.message;
      }
    }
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
@media (max-width: 700px) { .attachment-blade { width: 100vw; } }
</style>
