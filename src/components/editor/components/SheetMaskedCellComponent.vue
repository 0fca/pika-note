<template>
  <div class="sheet-masked-cell-component" @keydown.stop="onKeydown" @paste.stop @copy.stop @cut.stop @mousedown.stop @contextmenu.stop @pointerdown.stop>
    <MaskedInputAtom
      ref="input"
      v-model="draft"
      :label="label"
      @change="commit"
    />
  </div>
</template>

<script>
import MaskedInputAtom from '@/components/atoms/MaskedInputAtom.vue';

export default {
  name: 'SheetMaskedCellComponent',
  components: { MaskedInputAtom },
  props: {
    modelValue: { type: String, default: '' },
    label: { type: String, required: true }
  },
  emits: ['commit', 'navigate', 'close'],
  data() {
    return { draft: this.modelValue };
  },
  watch: {
    modelValue(value) { this.draft = value; }
  },
  methods: {
    commit() {
      if (this.draft !== this.modelValue) this.$emit('commit', this.draft);
    },
    focus() { this.$refs.input?.focus(); },
    hide() { this.$refs.input?.hide(); },
    revealForPointer(event) { this.$refs.input?.revealForPointer(event); },
    forwardTouch(down, up) {
      this.$refs.input?.handlePointerDown(down);
      this.$refs.input?.handlePointerUp(up);
    },
    onKeydown(event) {
      if (event.isComposing) return;
      const isButton = Boolean(event.target?.closest?.('button'));
      if (event.key === 'Enter' && isButton) return;
      if (event.key === 'Tab' && ((!isButton && !event.shiftKey) || (isButton && event.shiftKey))) return;
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        this.commit();
        this.$emit('navigate', { key: event.key, backwards: event.shiftKey });
      } else if (event.key === 'Escape') {
        this.hide();
        this.$emit('close');
      }
    }
  }
};
</script>

<style scoped>
.sheet-masked-cell-component {
  position: absolute;
  z-index: 8;
  min-width: 0;
  min-height: 44px;
  background: var(--color-card-bg);
  border: 2px solid var(--color-primary);
  border-radius: var(--radius-sm, 4px);
  box-sizing: border-box;
}
.sheet-masked-cell-component :deep(input) {
  min-width: 0;
  width: 100%;
}
</style>
