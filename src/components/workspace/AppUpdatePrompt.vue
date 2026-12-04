<template>
  <dialog ref="dialog" class="update-dialog" aria-labelledby="update-title" @cancel.prevent="$emit('later')">
    <h2 id="update-title">{{ update?.manualRefresh ? 'Manual refresh needed' : 'Pika Note update available' }}</h2>
    <p v-if="update?.manualRefresh">
      The latest version did not load. After saving your notes, press <strong>Ctrl+F5</strong> or
      <strong>Ctrl+Shift+R</strong>. On mobile, close and reopen this tab or clear this site's cached files.
    </p>
    <p v-else>A new version is ready. Updating will reload this tab.</p>
    <p v-if="unsaved" role="status">You have unsaved edits. Choose Later and save your note before updating.</p>
    <p v-else-if="saving" role="status">Wait for your note to finish saving before updating.</p>
    <div class="update-actions">
      <button type="button" autofocus @click="$emit('later')">Later</button>
      <button v-if="!update?.manualRefresh" type="button" :disabled="unsaved || saving" @click="$emit('update')">Update now</button>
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
  width: min(440px, calc(100vw - 48px));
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
button:focus-visible { outline: 2px solid var(--color-primary); outline-offset: 2px; }
</style>
