<template>
    <button type="button" class="order-switch-btn" v-on:click="$emit('orderChange')">
        <span>{{ $t(this.$store.getters.order == 1 ? 'workspace.newestFirst' : 'workspace.oldestFirst') }}</span>
        <span class="material-symbols-outlined" aria-hidden="true">swap_vert</span>
    </button>
</template>
<script>
export default {
    name: 'OrderSwitch',
    emits: ['orderChange']
}
</script>

<style scoped>
.order-switch-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  margin-left: auto;
  min-height: 36px;
  padding: 8px 10px;
  border: none;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--color-text-muted);
  font-family: inherit;
  font-size: var(--font-size-xs);
  font-weight: 600;
  line-height: 1;
  flex-shrink: 0;
  cursor: pointer;
}

.order-switch-btn:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 2px;
}
</style>