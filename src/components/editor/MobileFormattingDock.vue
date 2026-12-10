<template>
  <div class="pika-mobile-format-host">
  <Teleport to="body">
    <div v-if="mobile && root && (editing || manual)" ref="dock" class="pika-mobile-dock"
      :style="dockStyle" @pointerdown="preservePointer" @focusout="onFocusOut">
      <div v-if="expanded" class="pika-mobile-panel">
        <div v-for="group in groups" :key="group.name" class="pika-mobile-group">
          <span class="pika-ribbon-label">{{ group.label }}</span>
          <div class="pika-mobile-actions">
            <button v-for="action in group.actions" :key="action.name" type="button" class="pika-format-button"
              :class="{ 'is-active': state[action.name] }" :aria-pressed="Boolean(state[action.name])"
              :aria-label="action.label" :title="action.label" @click="$emit('format', action.name)">
              <span v-if="action.symbol" class="pika-format-symbol" :class="action.name">{{ action.symbol }}</span>
              <span v-else class="material-symbols-outlined" aria-hidden="true">{{ action.icon }}</span>
            </button>
          </div>
        </div>
        <div class="pika-mobile-group">
          <span class="pika-ribbon-label">{{ $t('editor.fields') }}</span>
          <div class="pika-mobile-actions">
            <button v-for="action in atomActions" :key="action.name" type="button" class="pika-format-button"
              :disabled="!atomStatuses[action.name]?.enabled" :aria-label="action.label"
              :title="atomStatuses[action.name]?.reason || action.label" @click="$emit('atom', action.name)">
              <span class="material-symbols-outlined" aria-hidden="true">{{ action.icon }}</span>
            </button>
          </div>
        </div>
      </div>
      <div class="pika-mobile-quick" role="toolbar" :aria-label="$t('format.toolbar')">
        <button v-for="action in quickActions" :key="action.name" type="button" class="pika-format-button"
          :class="{ 'is-active': state[action.name] }" :aria-pressed="Boolean(state[action.name])"
          :aria-label="action.label" :title="action.label" @click="$emit('format', action.name)">
          <span v-if="action.symbol" class="pika-format-symbol" :class="action.name">{{ action.symbol }}</span>
          <span v-else class="material-symbols-outlined" aria-hidden="true">{{ action.icon }}</span>
        </button>
        <button type="button" class="pika-format-button" :aria-label="$t('format.undo')" @click="$emit('format', 'undo')">↶</button>
        <button type="button" class="pika-format-button" :aria-label="$t(expanded ? 'format.less' : 'format.more')"
          :aria-expanded="expanded" @click="expanded = !expanded">{{ expanded ? '⌄' : '⋯' }}</button>
      </div>
    </div>
  </Teleport>
  <button v-if="mobile && root && !editing && !manual" type="button" class="pika-mobile-format-trigger"
    :aria-label="$t('format.toolbar')" @click="activate">Aa</button>
  </div>
</template>

<script>
import { createViewportTracker } from './mobileViewport.mjs';

export default {
  name: 'MobileFormattingDock',
  props: { root: { default: null }, groups: Array, state: Object, atomActions: Array, atomStatuses: Object },
  emits: ['preserve', 'format', 'atom', 'active'],
  data: () => ({ mobile: false, editing: false, manual: false, expanded: false, viewport: { bottom: 0, left: 0, width: 0, height: 0, keyboard: false }, tracker: null }),
  computed: {
    active() { return this.mobile && !!this.root && (this.editing || this.manual); },
    quickActions() {
      const actions = this.groups.flatMap(group => group.actions);
      return ['bold','italic','underline','h2','unorderedlist'].map(name => actions.find(action => action.name === name)).filter(Boolean);
    },
    dockStyle() {
      return { bottom: this.viewport.bottom + 'px', left: this.viewport.left + 'px',
        width: this.viewport.width ? this.viewport.width + 'px' : '100%',
        '--pika-visible-height': this.viewport.height + 'px',
        '--pika-dock-safe': this.viewport.keyboard ? '0px' : 'env(safe-area-inset-bottom, 0px)' };
    }
  },
  watch: {
    active(value) { this.$emit('active', value); },
    root() { this.expanded = false; this.manual = false; this.syncFocus(); }
  },
  mounted() {
    this.tracker = createViewportTracker(window, state => {
      const wasKeyboard = this.viewport.keyboard;
      this.viewport = state;
      this.mobile = state.mobile;
      if (wasKeyboard && !state.keyboard) { this.editing = false; this.manual = false; this.expanded = false; }
      if (!state.mobile) { this.manual = false; this.expanded = false; }
    });
    document.addEventListener('focusin', this.syncFocus);
    document.addEventListener('focusout', this.onFocusOut);
    document.addEventListener('pointerdown', this.onDocumentPointer, true);
    this.syncFocus();
  },
  beforeUnmount() {
    this.tracker?.destroy();
    document.removeEventListener('focusin', this.syncFocus);
    document.removeEventListener('focusout', this.onFocusOut);
    document.removeEventListener('pointerdown', this.onDocumentPointer, true);
    this.$emit('active', false);
  },
  methods: {
    syncFocus() {
      const focused = document.activeElement;
      if (focused === this.root) { this.editing = true; this.manual = false; }
      else if (!this.$refs.dock?.contains(focused)) { this.editing = false; this.manual = false; this.expanded = false; }
    },
    onFocusOut() { this.$nextTick(() => this.syncFocus()); },
    onDocumentPointer(event) {
      if (this.root?.contains(event.target) && !event.target.closest('input,button,[contenteditable="false"]')) {
        this.editing = true;
      } else if (!this.$refs.dock?.contains(event.target) && !event.target.closest('.pika-mobile-format-trigger')) {
        this.editing = false; this.manual = false; this.expanded = false;
      }
    },
    preservePointer(event) {
      if (event.target.closest('button')) { this.$emit('preserve'); event.preventDefault(); }
    },
    activate() {
      this.manual = true; this.root?.focus({ preventScroll: true });
    }
  }
};
</script>
