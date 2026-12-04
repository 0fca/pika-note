<template>
  <MaskedInputAtom ref="field" :model-value="modelValue" :label="$t('atoms.maskedText')" @update:model-value="$emit('update:modelValue', $event)" />
</template>

<script>
import MaskedInputAtom from '@/components/atoms/MaskedInputAtom.vue';

export default {
  components: { MaskedInputAtom },
  props: { modelValue: { type: String, default: '' } },
  emits: ['update:modelValue'],
  methods: {
    focus() { this.$refs.field?.focus(); },
    hide() { this.$refs.field?.hide(); }
  }
};
</script>
