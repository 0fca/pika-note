<template>
  <transition name="confirm-fade">
    <div v-if="visible" class="confirm-overlay" :class="{ 'confirm-overlay-critical': discardText }" @click.self="cancel">
      <div ref="dialog" class="confirm-dialog" role="dialog" aria-modal="true"
        :aria-label="message || $t('common.confirm')" @keydown.esc.stop.prevent="cancel" @keydown.tab="trapFocus">
        <p class="confirm-message">{{ message || $t('common.confirm') }}</p>
        <div class="confirm-actions">
          <button class="btn-confirm-cancel" @click="cancel">{{ $t('common.cancel') }}</button>
          <button v-if="discardText" class="btn-confirm-cancel" @click="$emit('discard')">{{ discardText }}</button>
          <button class="btn-confirm-ok" @click="confirm">{{ confirmText || $t('common.delete') }}</button>
        </div>
      </div>
    </div>
  </transition>
</template>

<script>
export default {
  name: 'ConfirmDialog',
  props: {
    visible: { type: Boolean, default: false },
    message: { type: String, default: '' },
    confirmText: { type: String, default: '' },
    discardText: { type: String, default: '' }
  },
  emits: ['confirm', 'cancel', 'discard'],
  watch: {
    visible(value) {
      if (value) {
        this.previousFocus = document.activeElement;
        this.$nextTick(() => this.$refs.dialog?.querySelector('button')?.focus());
      } else if (this.previousFocus?.isConnected) {
        this.previousFocus.focus();
      }
    }
  },
  methods: {
    trapFocus(event) {
      const buttons = this.$refs.dialog.querySelectorAll('button');
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      if ((event.shiftKey && document.activeElement === first) || (!event.shiftKey && document.activeElement === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    },
    confirm() {
      this.$emit('confirm');
    },
    cancel() {
      this.$emit('cancel');
    }
  }
}
</script>

<style scoped>
.confirm-overlay {
  position: fixed;
  top: 0;
  left: 0;
  width: 100vw;
  height: 100vh;
  background-color: rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 2000;
}

.confirm-dialog {
  background-color: var(--color-background);
  border-radius: var(--radius-lg);
  padding: var(--spacing-xl);
  min-width: 300px;
  max-width: 400px;
  box-shadow: var(--shadow-xl);
}

.confirm-overlay-critical {
  z-index: 11000;
}

.confirm-message {
  font-size: var(--font-size-base);
  color: var(--color-text);
  margin-bottom: var(--spacing-lg);
  text-align: center;
}

.confirm-actions {
  display: flex;
  gap: var(--spacing-sm);
  justify-content: flex-end;
}

.btn-confirm-cancel {
  background: none;
  border: 1px solid var(--color-border);
  padding: 8px 20px;
  border-radius: var(--radius-md);
  cursor: pointer;
  font-size: var(--font-size-sm);
  color: var(--color-text);
  transition: background-color var(--transition-fast);
}

.btn-confirm-cancel:hover {
  background-color: var(--color-background-soft);
}

.btn-confirm-ok {
  background-color: var(--color-error);
  border: none;
  padding: 8px 20px;
  border-radius: var(--radius-md);
  cursor: pointer;
  font-size: var(--font-size-sm);
  color: white;
  font-weight: var(--font-weight-medium);
  transition: background-color var(--transition-fast);
}

.btn-confirm-ok:hover {
  background-color: var(--color-error-soft);
}

.confirm-fade-enter-active,
.confirm-fade-leave-active {
  transition: opacity 0.2s ease;
}

.confirm-fade-enter-from,
.confirm-fade-leave-to {
  opacity: 0;
}
</style>
