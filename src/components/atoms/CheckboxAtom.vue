<template>
  <label class="checkbox-atom" :class="{ 'is-disabled': disabled }">
    <input
      v-bind="$attrs"
      class="checkbox-atom__input"
      type="checkbox"
      :checked="modelValue"
      :disabled="disabled"
      :aria-label="accessibleLabel"
      @change="onChange"
    >
    <span v-if="label" class="checkbox-atom__label">{{ label }}</span>
  </label>
</template>

<script>
export default {
  name: 'CheckboxAtom',
  inheritAttrs: false,
  props: {
    modelValue: { type: Boolean, default: false },
    label: { type: String, default: '' },
    disabled: { type: Boolean, default: false }
  },
  emits: ['update:modelValue', 'change'],
  computed: {
    accessibleLabel() {
      return this.$attrs['aria-label'] ||
        (this.$attrs['aria-labelledby'] || this.label ? undefined : this.$t('atoms.checkbox'));
    }
  },
  methods: {
    onChange(event) {
      const checked = event.target.checked;
      this.$emit('update:modelValue', checked);
      this.$emit('change', checked);
    }
  }
};
</script>

<style scoped>
.checkbox-atom {
  display: inline-flex;
  align-items: center;
  gap: var(--spacing-sm);
  min-width: 44px;
  min-height: 44px;
  max-width: 100%;
  color: var(--color-text);
  cursor: pointer;
  vertical-align: middle;
}

.checkbox-atom .checkbox-atom__input[type="checkbox"] {
  appearance: auto;
  position: static;
  opacity: 1;
  pointer-events: auto;
  flex: 0 0 20px;
  width: 20px;
  height: 20px;
  margin: 0;
  accent-color: var(--color-primary);
}

.checkbox-atom__input:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 3px;
}

.checkbox-atom .checkbox-atom__input + .checkbox-atom__label {
  min-width: 0;
  height: auto;
  padding: 0;
  line-height: var(--line-height-normal);
  overflow-wrap: anywhere;
}

.checkbox-atom .checkbox-atom__input + .checkbox-atom__label::before,
.checkbox-atom .checkbox-atom__input + .checkbox-atom__label::after {
  content: none;
}

.checkbox-atom.is-disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
</style>
