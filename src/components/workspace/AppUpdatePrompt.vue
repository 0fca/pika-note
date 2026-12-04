<template>
  <dialog ref="dialog" class="update-dialog" aria-labelledby="update-title" @cancel.prevent="$emit('later')">
    <h2 id="update-title">{{ $t(update?.manualRefresh ? 'update.manualTitle' : 'update.available') }}</h2>
    <p v-if="update?.manualRefresh">
      {{ $t('update.manualHelp') }}
    </p>
    <p v-else>{{ $t('update.ready') }}</p>
    <p v-if="unsaved" role="status">{{ $t('update.unsaved') }}</p>
    <p v-else-if="saving" role="status">{{ $t('update.saving') }}</p>
    <p>
      <a class="update-changelog" href="https://blog.lukas-bownik.net/posts/pika-cloud-changelog/#pika-note" target="_blank" rel="noopener noreferrer">{{ $t('about.changelog') }}</a>
    </p>
    <div class="update-actions">
      <button type="button" autofocus @click="$emit('later')">{{ $t('update.later') }}</button>
      <button v-if="!update?.manualRefresh" type="button" :disabled="unsaved || saving" @click="$emit('update')">{{ $t('update.now') }}</button>
    </div>
  </dialog>
</template>

<script>
export default {
  name: 'AppUpdatePrompt',
  props: {
    update: { type: Object, default: null },
    unsaved: Boolean,
    saving: Boolean
  },
  emits: ['later', 'update'],
  watch: {
    update: {
      handler() { this.$nextTick(this.syncDialog); },
      immediate: true
    }
  },
  methods: {
    syncDialog() {
      const dialog = this.$refs.dialog;
      if (!dialog) return;
      if (this.update && !dialog.open) dialog.showModal();
      else if (!this.update && dialog.open) dialog.close();
    }
  }
};
</script>

<style scoped>
.update-dialog {
  position: fixed;
  inset: 0;
  margin: auto;
  width: min(440px, calc(100vw - 48px));
  height: fit-content;
  max-height: calc(100vh - 48px);
  max-height: calc(100dvh - 48px);
  overflow-y: auto;
  box-sizing: border-box;
  padding: 24px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-card-bg);
  color: var(--color-text);
}
.update-dialog::backdrop { background: rgba(0, 0, 0, .6); }
h2 { font-size: 1.4rem; margin-top: 0; }
p { line-height: 1.6; overflow-wrap: anywhere; }
.update-changelog { color: var(--color-primary); text-decoration: underline; }
.update-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 12px; }
button {
  min-height: 44px;
  padding: 8px 16px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-background-soft);
  color: var(--color-text);
  cursor: pointer;
}
button:disabled { opacity: .5; cursor: default; }
button:focus-visible,
.update-changelog:focus-visible { outline: 2px solid var(--color-primary); outline-offset: 2px; }
</style>
