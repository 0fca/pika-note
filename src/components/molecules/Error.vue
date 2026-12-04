<template>
  <div class="row card-panel error-panel">
    <p class="flow-text">{{ $t('common.unknownError') }}</p>
  </div>
</template>

<script>
export default {
  name: "Error",
}
</script>

<style scoped>
.error-panel {
  background-color: var(--color-error-mute) !important;
  color: var(--color-text) !important;
  border-left: 4px solid var(--color-error);
}
</style>
