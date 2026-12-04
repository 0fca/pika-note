<template>
  <div class="sheet-mask-toolbar-component" role="group" aria-label="Cell masking">
    <button type="button" :disabled="disabled" title="Select a cell or rectangular range" @pointerdown.prevent @click="$emit('mask', true)">Mask selection</button>
    <button type="button" :disabled="disabled" title="Select a cell or rectangular range" @pointerdown.prevent @click="$emit('mask', false)">Unmask selection</button>
    <span class="sheet-mask-hint">Visual masking only. Copied values are not hidden.</span>
  </div>
</template>

<script>
export default {
  name: 'SheetMaskToolbarComponent',
  props: { disabled: Boolean },
  emits: ['mask']
};
</script>

<style scoped>
.sheet-mask-toolbar-component {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--spacing-sm, 8px);
  margin-bottom: var(--spacing-sm, 8px);
}
button {
  min-height: 44px;
  padding: 8px 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm, 4px);
  background: var(--color-card-bg);
  color: var(--color-text);
  cursor: pointer;
}
button:focus-visible { outline: 2px solid var(--color-primary); outline-offset: 2px; }
button:disabled { opacity: .5; cursor: default; }
.sheet-mask-hint { font-size: .85rem; color: var(--color-text); }
</style>
