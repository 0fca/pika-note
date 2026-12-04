<template>
  <div class="empty-editor-state">
    <!-- Desktop view -->
    <div v-if="!isTouchScreen" class="empty-desktop">
      <img src="@/assets/pika_note.png" width="1024" height="1024" loading="eager" decoding="async" fetchpriority="low" :alt="$t('empty.mascot')" class="mascot-image" />
      <p class="empty-description">
        {{ $t('empty.intro') }}
        <button type="button" class="empty-create" @click="$emit('create-note')">{{ $t('empty.create') }}</button>
        {{ $t('empty.outro') }}
      </p>
    </div>
    <!-- Mobile view -->
    <div v-else class="empty-mobile">
      <span class="material-symbols-outlined empty-mobile-icon">note_stack</span>
      <p class="empty-mobile-text">{{ $t('empty.mobile') }}</p>
      <button type="button" class="empty-create" @click="$emit('create-note')">{{ $t('empty.create') }}</button>
    </div>
    <p v-if="!hasBucket" class="empty-bucket-hint">{{ $t('empty.chooseBucket') }}</p>
  </div>
</template>

<script>
import MobileDetectService from '@/services/mobileDetectService';

export default {
  name: 'EmptyEditorState',
  props: { hasBucket: Boolean },
  emits: ['create-note'],
  data() {
    return {
      isTouchScreen: MobileDetectService.isTouchScreen()
    }
  }
}
</script>

<style scoped>
.empty-editor-state {
  display: flex;
  flex-direction: column;
  gap: var(--spacing-md);
  align-items: center;
  justify-content: center;
  height: 100%;
  min-height: 60vh;
  user-select: none;
}

/* Desktop layout */
.empty-desktop {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--spacing-lg);
}

.mascot-image {
  max-width: 280px;
  width: 100%;
  height: auto;
  opacity: 0.9;
}

.empty-description {
  color: #999;
  font-size: var(--font-size-base);
  text-align: center;
  margin: 0;
  max-width: 320px;
  line-height: var(--line-height-relaxed);
  opacity: 0.85;
}

.empty-create {
  border: 0;
  background: transparent;
  padding: 4px;
  font: inherit;
  color: var(--color-primary-soft);
  font-weight: var(--font-weight-medium);
  text-decoration: underline;
  cursor: pointer;
}

.empty-create:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 3px;
}

.empty-bucket-hint {
  color: var(--color-text-muted);
  text-align: center;
}

/* Mobile layout */
.empty-mobile {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--spacing-md);
  padding: var(--spacing-xl);
}

.empty-mobile-icon {
  font-size: 64px;
  color: #b0b0b0;
}

.empty-mobile-text {
  color: #999;
  font-size: var(--font-size-base);
  text-align: center;
  margin: 0;
  max-width: 240px;
  line-height: var(--line-height-relaxed);
}
</style>
