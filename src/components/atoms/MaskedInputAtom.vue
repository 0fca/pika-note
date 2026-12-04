<template>
  <span
    ref="group"
    class="masked-input-atom"
    :class="{ 'is-disabled': disabled }"
    @pointerenter="onPointerEnter"
    @pointerleave="onPointerLeave"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="cancelGesture"
    @focusout="onFocusOut"
    @keydown.esc="hide"
  >
    <input
      ref="input"
      v-bind="$attrs"
      class="masked-input-atom__input"
      :type="revealed ? 'text' : 'password'"
      :value="modelValue"
      :aria-label="accessibleLabel"
      :readonly="readonly"
      :disabled="disabled"
      @input="onInput"
      @change="$emit('change', $event.target.value)"
      @copy="onCopy"
      @cut="onCut"
      @keydown="onClipboardKeyDown"
      @compositionstart="composing = true"
      @compositionend="onCompositionEnd"
    >
    <button
      ref="toggle"
      class="masked-input-atom__toggle"
      type="button"
      :disabled="disabled"
      :aria-pressed="revealed"
      :aria-label="$t('atoms.reveal')"
      @click="toggle"
    >{{ $t(revealed ? 'atoms.hide' : 'atoms.show') }}</button>
  </span>
</template>

<script>
import { createMaskedRevealController } from '@/services/maskedRevealService';

export default {
  name: 'MaskedInputAtom',
  inheritAttrs: false,
  expose: ['focus', 'hide', 'revealForPointer', 'toggleReveal', 'handlePointerDown', 'handlePointerUp'],
  props: {
    modelValue: { type: String, default: '' },
    label: { type: String, default: '' },
    readonly: { type: Boolean, default: false },
    disabled: { type: Boolean, default: false }
  },
  emits: ['update:modelValue', 'change', 'reveal-change'],
  data() {
    return { revealed: false, composing: false, revealController: null };
  },
  computed: {
    accessibleLabel() {
      return this.$attrs['aria-label'] ||
        (this.$attrs['aria-labelledby'] ? undefined : this.label || this.$t('atoms.maskedValue'));
    }
  },
  watch: {
    disabled(value) {
      if (value) this.hide();
    }
  },
  mounted() {
    this.revealController = createMaskedRevealController({
      canHover: () => window.matchMedia?.('(any-hover: hover)').matches === true,
      onChange: value => {
        this.revealed = value;
        this.$emit('reveal-change', value);
      }
    });
    document.addEventListener('pointerdown', this.onOutsidePointer, true);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    window.addEventListener('blur', this.hide);
  },
  beforeUnmount() {
    this.hide();
    this.revealController = null;
    document.removeEventListener('pointerdown', this.onOutsidePointer, true);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('blur', this.hide);
  },
  methods: {
    focus(options) {
      this.$refs.input?.focus(options);
    },
    hide() {
      this.revealController?.hide();
    },
    revealForPointer(event) {
      this.onPointerEnter(event);
    },
    toggleReveal() {
      this.toggle();
    },
    handlePointerDown(event) {
      this.onPointerDown(event);
    },
    handlePointerUp(event) {
      this.onPointerUp(event);
    },
    toggle() {
      if (!this.disabled) this.revealController?.toggle();
    },
    onPointerEnter(event) {
      if (!this.disabled) this.revealController?.pointerEnter(event);
    },
    onPointerLeave(event) {
      this.revealController?.pointerLeave(event);
    },
    onPointerDown(event) {
      if (!this.disabled) {
        this.revealController?.pointerDown(event, !this.$refs.toggle?.contains(event.target));
      }
    },
    onPointerMove(event) {
      this.revealController?.pointerMove(event);
    },
    onPointerUp(event) {
      if (!this.disabled) this.revealController?.pointerUp(event);
    },
    cancelGesture() {
      this.revealController?.cancelGesture();
    },
    onOutsidePointer(event) {
      if (!this.$refs.group?.contains(event.target)) this.hide();
    },
    onFocusOut(event) {
      if (!this.$refs.group?.contains(event.relatedTarget)) this.hide();
    },
    onVisibilityChange() {
      if (document.hidden) this.hide();
    },
    copySelection(event) {
      if (this.disabled || !event.clipboardData) return false;
      const { value, selectionStart: start, selectionEnd: end } = event.target;
      if (start === null || end === null || start === end) return false;
      event.clipboardData.setData('text/plain', value.slice(start, end));
      event.preventDefault();
      return true;
    },
    onCopy(event) {
      this.copySelection(event);
    },
    onCut(event) {
      if (!this.copySelection(event) || this.readonly) return;
      event.target.setRangeText('', event.target.selectionStart, event.target.selectionEnd, 'start');
      this.$emit('update:modelValue', event.target.value);
      this.$emit('change', event.target.value);
    },
    async writeClipboardText(text) {
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
          return true;
        }
      } catch {
        // Older/insecure contexts may still permit the user-initiated copy command.
      }
      if (!document.execCommand || !document.body) return false;
      const active = document.activeElement;
      const selection = active && typeof active.selectionStart === 'number'
        ? [active.selectionStart, active.selectionEnd, active.selectionDirection]
        : null;
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.readOnly = true;
      textarea.tabIndex = -1;
      textarea.setAttribute('aria-hidden', 'true');
      textarea.style.cssText = 'position:fixed;left:-10000px;top:0;opacity:0;';
      try {
        document.body.appendChild(textarea);
        textarea.select();
        return document.execCommand('copy');
      } catch {
        return false;
      } finally {
        textarea.remove();
        if (active?.isConnected) {
          active.focus({ preventScroll: true });
          if (selection) active.setSelectionRange(...selection);
        }
      }
    },
    async onClipboardKeyDown(event) {
      const key = event.key.toLowerCase();
      if (this.disabled || this.composing || event.isComposing ||
          !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey ||
          (key !== 'c' && key !== 'x')) return;
      const input = event.target;
      const { value, selectionStart: start, selectionEnd: end } = input;
      if (start === null || end === null || start === end) return;
      // Password fields can suppress copy/cut events altogether.
      event.preventDefault();
      event.stopPropagation();
      const copied = await this.writeClipboardText(value.slice(start, end));
      if (!copied || key !== 'x' || this.disabled || this.readonly ||
          this.$refs.input !== input || input.value !== value ||
          input.selectionStart !== start || input.selectionEnd !== end) return;
      input.setRangeText('', start, end, 'start');
      this.$emit('update:modelValue', input.value);
      this.$emit('change', input.value);
    },
    onInput(event) {
      if (!this.composing && !event.isComposing) {
        this.$emit('update:modelValue', event.target.value);
      }
    },
    onCompositionEnd(event) {
      if (!this.composing) return;
      this.composing = false;
      this.$emit('update:modelValue', event.target.value);
    }
  }
};
</script>

<style scoped>
.masked-input-atom {
  display: inline-flex;
  align-items: stretch;
  min-width: 0;
  max-width: 100%;
  min-height: 44px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-background);
  color: var(--color-text);
  vertical-align: middle;
}

.masked-input-atom:focus-within {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.masked-input-atom .masked-input-atom__input {
  box-sizing: border-box;
  flex: 1 1 8rem;
  min-width: 0;
  width: 100%;
  height: auto;
  min-height: 44px;
  margin: 0;
  padding: var(--spacing-sm);
  border: 0;
  border-radius: var(--radius-sm) 0 0 var(--radius-sm);
  background: transparent;
  box-shadow: none;
  color: inherit;
  font: inherit;
  font-size: max(16px, 1em);
}

.masked-input-atom .masked-input-atom__input:focus {
  border: 0;
  box-shadow: none;
  outline: none;
}

.masked-input-atom__toggle {
  flex: 0 0 auto;
  min-width: 44px;
  min-height: 44px;
  padding: var(--spacing-xs) var(--spacing-sm);
  border: 0;
  border-left: 1px solid var(--color-border);
  border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
  background: var(--color-background-soft);
  color: var(--color-primary);
  font: inherit;
  cursor: pointer;
}

.masked-input-atom__toggle:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: -3px;
}

.masked-input-atom.is-disabled {
  opacity: 0.6;
}

.masked-input-atom__toggle:disabled {
  cursor: not-allowed;
}
</style>
