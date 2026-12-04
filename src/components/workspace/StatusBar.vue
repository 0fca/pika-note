<template>
  <footer
    class="stats-footer"
    :class="{ 'stats-footer-compact': compact }"
    @pointerdown="onPointerDown"
    @pointermove="gesture.move($event)"
    @pointerup="gesture.up($event)"
    @pointercancel="gesture.reset()"
    @dblclick="onDoubleClick"
  >
    <button
      v-if="narrow"
      id="status-bar-toggle"
      type="button"
      class="stats-toggle"
      :aria-label="$t(compact ? 'status.expand' : 'status.collapse')"
      :title="$t(compact ? 'status.expand' : 'status.collapse')"
      :aria-expanded="!compact"
      aria-controls="status-bar-details"
      @click.stop="setCollapsed(!compact)"
    >
      <span class="material-symbols-outlined" aria-hidden="true">{{ compact ? 'expand_less' : 'expand_more' }}</span>
    </button>
    <div class="stats-grid">
      <div class="stats-item stats-saved">
        <small v-if="!$store.getters.isSaving">
          <strong>{{ $t('status.lastSaved') }}</strong>
          <span>{{ formatDate($store.getters.lastSavedAt) ?? $t('status.neverSaved') }}</span>
        </small>
        <small v-else role="status">
          <span class="material-symbols-outlined animate-rotation stats-saving-icon" aria-hidden="true">autorenew</span>
          <span>{{ $t('status.saving') }}</span>
        </small>
      </div>
      <div class="stats-item stats-characters">
        <small><strong>{{ $t('status.characters') }}</strong> {{ $store.getters.count }}</small>
      </div>
      <div v-show="!compact" id="status-bar-details" class="stats-details">
        <div class="stats-item">
          <button
            type="button"
            class="stats-attachments"
            :disabled="!$store.getters.id"
            :aria-expanded="$store.getters.attachmentBladeOpen"
            aria-controls="note-attachments"
            @click="$emit('open-attachments')"
          >
            <span class="material-symbols-outlined" aria-hidden="true">attach_file</span>
            <span>{{ $t('status.attachments', { count: $store.getters.attachmentCount }, $store.getters.attachmentCount) }}</span>
          </button>
        </div>
        <div class="stats-item">
          <small>
            <span class="material-symbols-outlined stats-saving-icon" aria-hidden="true">{{ $store.getters.autoSaveEnabled ? 'check' : 'block' }}</span>
            <span>{{ $t($store.getters.autoSaveEnabled ? 'status.autoSaveEnabled' : 'status.autoSaveDisabled') }}</span>
          </small>
        </div>
        <div class="stats-item">
          <small v-if="$store.getters.bucketName">
            <span class="material-symbols-outlined stats-saving-icon" aria-hidden="true">folder</span>
            <span>{{ $store.getters.bucketName }}</span>
          </small>
          <small v-else>{{ $t('status.noBucket') }}</small>
        </div>
      </div>
    </div>
  </footer>
</template>

<script>
import { formatDate } from '@/i18n';
import { createStatusBarGesture, readStatusBarPreference, writeStatusBarPreference } from '@/services/statusBarService.mjs';

export default {
  name: 'StatusBar',
  props: { narrow: Boolean },
  emits: ['open-attachments'],
  data() {
    return {
      collapsed: readStatusBarPreference(() => localStorage),
      gesture: createStatusBarGesture(() => this.setCollapsed(false))
    };
  },
  computed: {
    compact() {
      return this.narrow && this.collapsed;
    }
  },
  watch: {
    compact() {
      this.gesture.reset();
    }
  },
  beforeUnmount() {
    this.gesture.reset();
  },
  methods: {
    formatDate,
    setCollapsed(collapsed) {
      if (!this.narrow) return;
      this.collapsed = collapsed;
      writeStatusBarPreference(() => localStorage, collapsed);
    },
    isInteractive(event) {
      return !!event.target.closest('button, a, input, select, textarea');
    },
    onPointerDown(event) {
      if (!this.compact || event.isPrimary === false || this.isInteractive(event)) {
        this.gesture.reset();
        return;
      }
      this.gesture.down(event);
      if (event.isPrimary !== false && event.pointerType !== 'mouse') {
        event.currentTarget.setPointerCapture?.(event.pointerId);
      }
    },
    onDoubleClick(event) {
      if (this.compact && !this.isInteractive(event)) this.setCollapsed(false);
    }
  }
};
</script>
