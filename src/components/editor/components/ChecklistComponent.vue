<template>
  <CheckboxAtom :model-value="modelValue" aria-label="Checklist item" @update:model-value="$emit('update:modelValue', $event)" />
</template>

<script>
import CheckboxAtom from '@/components/atoms/CheckboxAtom.vue';

export default {
  components: { CheckboxAtom },
  props: { modelValue: Boolean },
  emits: ['update:modelValue']
};
</script>
