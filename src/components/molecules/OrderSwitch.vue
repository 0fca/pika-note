<template>
    <button type="button" class="btn-action order-switch-btn" v-on:click="$emit('orderChange')">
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
  margin-left: auto;
  min-height: 36px;
  padding: 8px 10px;
  font-size: var(--font-size-xs);
  flex-shrink: 0;
  background: transparent !important;
  color: var(--color-text-secondary, #a0a0a0) !important;
  box-shadow: none !important;
  border: none !important;
}

.order-switch-btn:hover,
.order-switch-btn:active,
.order-switch-btn:focus {
  background: transparent !important;
  color: var(--color-text-secondary, #a0a0a0) !important;
  box-shadow: none !important;
}

.order-switch-btn:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}
</style>