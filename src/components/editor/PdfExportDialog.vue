<template>
  <div class="pdf-backdrop" @keydown.esc.prevent="close">
    <section class="pdf-dialog" role="dialog" aria-modal="true" aria-labelledby="pdf-export-title" :aria-busy="busy">
      <h2 id="pdf-export-title">{{ $t('pdf.title') }}</h2>
      <p>{{ note.title }}</p>
      <template v-if="!artifact && !confirmationToken">
        <label for="pdf-destination">{{ $t('pdf.destination') }}</label>
        <select id="pdf-destination" v-model="destination" class="browser-default" :disabled="busy">
          <option value="download">{{ $t('pdf.download') }}</option>
          <option value="store">{{ $t('pdf.store') }}</option>
        </select>
        <label v-if="destination === 'store'" class="pdf-attach">
          <input v-model="attachToNote" type="checkbox" :disabled="busy">
          <span>{{ $t('pdf.attach') }}</span>
        </label>
      </template>
      <p v-if="confirmationToken" role="alert">{{ $t('pdf.plaintextWarning') }}</p>
      <p v-if="busy" role="status">{{ $t('pdf.progress') }}</p>
      <p v-if="errorKey" role="alert">{{ $t(errorKey) }}</p>
      <p v-if="resultKey" role="status">{{ $t(resultKey) }}</p>
      <div class="pdf-actions">
        <button ref="cancel" class="btn-action" type="button" @click="close">{{ $t(completed ? 'common.close' : 'common.cancel') }}</button>
        <button v-if="confirmationToken" type="button" class="btn-action" :disabled="busy || blocked" @click="run(confirmationToken)">
          {{ $t('pdf.confirmPlaintext') }}
        </button>
        <button v-else-if="!completed && !expired" type="button" class="btn-action" :disabled="busy || blocked" @click="run()">
          {{ $t(artifact ? 'pdf.retry' : 'pdf.export') }}
        </button>
      </div>
    </section>
  </div>
</template>

<script>
import { createPdfExport, downloadPdfExport, storePdfExport, savePdfBlob } from '@/services/pdfExportService';

export default {
  props: { note: { type: Object, required: true }, blocked: Boolean },
  emits: ['close', 'attached'],
  data: () => ({
    destination: 'download', attachToNote: false, busy: false, artifact: null,
    confirmationToken: null, errorKey: '', resultKey: '', completed: false,
    expired: false, disposed: false, controller: null, attachmentPending: false
  }),
  mounted() {
    this.previousFocus = document.activeElement;
    this.$refs.cancel.focus();
    document.addEventListener('keydown', this.trapFocus, true);
  },
  beforeUnmount() {
    this.disposed = true;
    this.controller?.abort();
    this.confirmationToken = null;
    document.removeEventListener('keydown', this.trapFocus, true);
    this.previousFocus?.focus?.();
  },
  methods: {
    trapFocus(event) {
      if (event.key !== 'Tab') return;
      const controls = [...this.$el.querySelectorAll('button:not(:disabled), select:not(:disabled), input:not(:disabled)')];
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    },
    close() {
      this.disposed = true;
      this.controller?.abort();
      this.confirmationToken = null;
      this.$emit('close');
    },
    async run(token) {
      if (this.busy || this.disposed || this.expired || this.completed) return;
      if (this.blocked) { this.errorKey = 'pdf.saveFirst'; return; }
      this.busy = true;
      this.errorKey = '';
      this.resultKey = '';
      this.controller = new AbortController();
      try {
        if (!this.artifact) {
          this.confirmationToken = null;
          this.artifact = await createPdfExport(this.note.id, token, this.controller.signal);
        }
        if (this.disposed) return;
        if (Date.parse(this.artifact.expiresAt) <= Date.now() && !this.attachmentPending) {
          this.expired = true;
          this.errorKey = 'pdf.expired';
          return;
        }
        if (this.destination === 'download') {
          const result = await downloadPdfExport(this.note.id, this.artifact.exportId, this.controller.signal);
          if (this.disposed) return;
          savePdfBlob(result, this.note.title);
          this.resultKey = 'pdf.downloaded';
          this.completed = true;
        } else {
          const result = await storePdfExport(this.note.id, this.artifact.exportId, this.attachToNote, this.controller.signal);
          if (this.disposed) return;
          if (result.stored !== true) throw new Error('Unconfirmed storage');
          this.attachmentPending = result.attachmentPending === true || (this.attachToNote && !result.attached);
          this.resultKey = this.attachmentPending ? 'pdf.attachmentPending' : 'pdf.stored';
          this.completed = !this.attachmentPending;
          if (result.attached) this.$emit('attached');
        }
      } catch (error) {
        if (this.disposed || error.name === 'AbortError') return;
        if (error.status === 409 && error.payload?.code === 'masked_confirmation_required' && error.payload.confirmationToken) {
          this.confirmationToken = error.payload.confirmationToken;
        } else {
          this.expired = error.status === 410 || error.status === 404 ||
            (error.status === 409 && error.payload?.code === 'export_consumed');
          this.errorKey = this.expired ? 'pdf.expired' : error.status === 429 ? 'pdf.busy' : 'pdf.failed';
        }
      } finally {
        if (!this.disposed) this.busy = false;
      }
    }
  }
};
</script>

<style scoped>
.pdf-backdrop { position: fixed; inset: 0; z-index: 3000; background: #0008; display: flex; align-items: center; justify-content: center; padding: 1rem; }
.pdf-dialog { background: var(--color-background, white); color: var(--color-text, #222); border-radius: 12px; padding: 1.5rem; max-width: 520px; width: 100%; max-height: 90vh; overflow: auto; }
.pdf-dialog h2 { font-size: 1.5rem; margin-top: 0; }
.pdf-actions { display: flex; gap: .75rem; justify-content: flex-end; margin-top: 1.5rem; }
.pdf-attach { display: block; margin-top: 1rem; }
.pdf-attach input { position: static; opacity: 1; pointer-events: auto; }
</style>
