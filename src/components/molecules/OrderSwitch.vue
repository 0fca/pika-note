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
}

.order-switch-btn:hover {
  background: whitesmoke !important;
  color: var(--color-primary) !important;
}
</style>