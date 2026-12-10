import { createApp, h, shallowReactive } from 'vue';
import { t, i18n } from '@/i18n';
import InlineCheckboxComponent from '../components/InlineCheckboxComponent.vue';
import ChecklistComponent from '../components/ChecklistComponent.vue';
import TextMaskedFieldComponent from '../components/TextMaskedFieldComponent.vue';
import {
  ATOM_SELECTORS as S,
  canonicalizeEditorElement,
  createCheckbox,
  createMaskedField,
  extractEditorText,
  serializeEditorContent
} from '@/services/editorAtomContentService';

const BLOCK = 'p,li,h1,h2,h3,h4,h5,h6,blockquote,div';
const CONTAINER = `${S.checkbox},${S.item}`;
const selectionElement = node => node?.nodeType === 1 ? node : node?.parentElement;

export function createTextEditorAtomAdapter({
  root, onChange, onSelection = () => {}, explain = () => {},
  onContentReplaced = () => {}
}) {
  const document = root.ownerDocument;
  const islands = new Map();
  const undo = [];
  const redo = [];
  const listeners = [];
  let savedRange = null;
  let lastHTML = serializeEditorContent(root);
  let destroyed = false;
  let restoring = false;
  let pending = false;
  let composing = false;
  let bridgeHistory = Boolean(root.querySelector(`${S.mask},${CONTAINER}`));
  let inputCaret = null;

  function caretKey() {
    const current = document.getSelection();
    if (!current?.isCollapsed || !current.rangeCount || !root.contains(current.anchorNode)) return null;
    const path = [];
    let node = current.anchorNode;
    while (node !== root) {
      path.unshift(Array.prototype.indexOf.call(node.parentNode.childNodes, node));
      node = node.parentNode;
    }
    return `${path.join('.')}:${current.anchorOffset}`;
  }

  function listen(target, name, handler, options) {
    target.addEventListener(name, handler, options);
    listeners.push(() => target.removeEventListener(name, handler, options));
  }

  function range() {
    const selection = document.getSelection();
    const current = selection?.rangeCount ? selection.getRangeAt(0) : savedRange;
    return current && root.contains(current.commonAncestorContainer) ? current : savedRange;
  }

  function rememberSelection() {
    const selection = document.getSelection();
    if (selection?.rangeCount && root.contains(selection.getRangeAt(0).commonAncestorContainer)) {
      savedRange = selection.getRangeAt(0).cloneRange();
    }
  }

  function restoreSelection() {
    if (!savedRange || !root.contains(savedRange.commonAncestorContainer)) return;
    if (!root.contains(document.activeElement)) root.focus({ preventScroll: true });
    const selection = document.getSelection();
    selection.removeAllRanges();
    selection.addRange(savedRange);
  }

  function selectContents(node, collapse = false, atStart = false) {
    const next = document.createRange();
    next.selectNodeContents(node);
    if (collapse) next.collapse(atStart);
    const selection = document.getSelection();
    selection.removeAllRanges();
    selection.addRange(next);
    savedRange = next.cloneRange();
  }

  function closest(node, selector) {
    const match = selectionElement(node)?.closest(selector);
    return match && root.contains(match) ? match : null;
  }

  function selected(selector) {
    const current = range();
    if (!current) return [];
    return Array.from(root.querySelectorAll(selector)).filter(node => {
      if (current.collapsed) return node.contains(current.startContainer);
      return current.intersectsNode(node);
    });
  }

  function masks() {
    const focused = closest(document.activeElement, S.mask);
    return focused ? [focused] : selected(S.mask);
  }

  function paragraph(node) {
    const block = closest(node, BLOCK);
    return block || root;
  }

  function singleParagraph() {
    const current = range();
    return current && paragraph(current.startContainer) === paragraph(current.endContainer)
      && !selected(BLOCK).some(node => node !== paragraph(current.startContainer)
        && !node.contains(current.startContainer) && !node.contains(current.endContainer));
  }

  function selectedText(current) {
    const holder = document.createElement('div');
    holder.appendChild(current.cloneContents());
    return extractEditorText(holder);
  }

  function actionStatus(action) {
    const current = range();
    if (action === 'mask' && masks().length) return { enabled: true };
    if (!current || !root.contains(current.commonAncestorContainer)) {
      return { enabled: false, reason: t('atoms.selectFirst') };
    }
    if (action === 'checkbox' && selected(CONTAINER).length) return { enabled: true };
    if (action === 'checklist' && (selected(CONTAINER).length || !current.collapsed)) return { enabled: true };
    if (current.collapsed || !selectedText(current).trim()) {
      return { enabled: false, reason: t('atoms.selectNonempty') };
    }
    if (!singleParagraph()) return { enabled: false, reason: t('atoms.selectParagraph') };
    if (action === 'mask' && /[\r\n]/.test(selectedText(current))) {
      return { enabled: false, reason: t('atoms.singleLine') };
    }
    if (action === 'mask' && (closest(current.startContainer, S.mask) || selected(S.mask).length)) {
      return { enabled: false, reason: t('atoms.noNestedMasks') };
    }
    if (action === 'checkbox' && closest(current.startContainer, CONTAINER)) {
      return { enabled: false, reason: t('atoms.noNestedCheckboxes') };
    }
    return { enabled: true };
  }

  function notify() {
    if (destroyed || restoring) return;
    const html = serializeEditorContent(root);
    if (html !== lastHTML) {
      lastHTML = html;
      onChange(html, extractEditorText(root));
    }
    onSelection();
  }

  function hydrate() {
    if (destroyed) return;
    for (const [node, island] of islands) {
      if (!root.contains(node)) {
        island.app.unmount();
        islands.delete(node);
      }
    }
    for (const node of root.querySelectorAll(`${S.control},${S.mask}`)) {
      if (islands.has(node)) continue;
      const input = node.querySelector('input');
      const mask = node.matches(S.mask);
      const value = mask ? node.pikaMaskValue ?? input?.getAttribute('value') ?? input?.value ?? ''
        : Boolean(input?.checked);
      if (mask) node.pikaMaskValue = value;
      const component = mask ? TextMaskedFieldComponent
        : node.parentElement.matches(S.item) ? ChecklistComponent : InlineCheckboxComponent;
      const label = mask ? null : node.parentElement.querySelector(S.label);
      if (label && (!label.id || document.getElementById(label.id) !== label)) {
        label.id = `pika-label-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
      }
      const labelId = label?.id;
      node.setAttribute('contenteditable', 'false');
      const state = shallowReactive({ value });
      let instance;
      const update = next => {
          const before = lastHTML;
          state.value = next;
          if (mask) node.pikaMaskValue = next;
          // Persist live input properties, never a revealed type or the Vue controls.
          const current = node.querySelector('input');
          if (current) {
            if (mask) current.value = next;
            else current.checked = next;
          }
          record(before, { kind: mask ? 'value' : 'atom', target: node });
      };
      node.replaceChildren();
      const app = createApp({
        render: () => h(component, {
          modelValue: state.value,
          ...(labelId ? { 'aria-labelledby': labelId } : {}),
          'onUpdate:modelValue': update,
          ref: value => { instance = value; }
        })
      });
      app.use(i18n);
      app.mount(node);
      islands.set(node, { app, hide: () => instance?.hide?.() });
    }
  }

  function record(before, { kind = 'atom', inputType, target } = {}) {
    const after = serializeEditorContent(root);
    if (before !== after) {
      if (kind !== 'native') bridgeHistory = true;
      const previous = undo[undo.length - 1];
      const now = Date.now();
      const group = previous?.after === before && now - previous.time < 1000 && (
        (kind === 'value' && previous.kind === kind && previous.target === target) ||
        (kind === 'native' && previous.kind === kind && previous.inputType === inputType
          && /^(insertText|deleteContentBackward|deleteContentForward)$/.test(inputType)
          && inputCaret !== null && previous.caret === inputCaret)
      );
      if (group) {
        previous.after = after;
        previous.time = now;
        previous.caret = caretKey();
      } else {
        undo.push({ before, after, kind, inputType, target, time: now, caret: caretKey() });
      }
      if (undo.length > 100) undo.shift();
      redo.length = 0;
    }
    notify();
  }

  function transact(operation) {
    restoreSelection();
    const before = serializeEditorContent(root);
    operation();
    record(before);
    hydrate();
    rememberSelection();
  }

  function unwrap(wrapper) {
    const label = wrapper.querySelector(S.label);
    if (!label) return;
    const fragment = document.createDocumentFragment();
    while (label.firstChild) fragment.appendChild(label.firstChild);
    if (wrapper.matches(S.item)) {
      const paragraph = document.createElement('p');
      paragraph.appendChild(fragment);
      splitList(wrapper, paragraph);
      selectContents(paragraph);
      return paragraph;
    } else {
      const marker = document.createTextNode('');
      wrapper.parentNode.insertBefore(marker, wrapper);
      wrapper.replaceWith(fragment);
      const parent = marker.parentNode;
      selectContents(parent);
      marker.remove();
      return parent;
    }
  }

  // Splitting, rather than inserting paragraphs into a UL, keeps mixed toggles valid HTML.
  function splitList(item, replacement) {
    const list = item.parentNode;
    const tail = list.cloneNode(false);
    while (item.nextSibling) tail.appendChild(item.nextSibling);
    list.parentNode.insertBefore(replacement, list.nextSibling);
    if (tail.childNodes.length) replacement.after(tail);
    item.remove();
    if (!list.childNodes.length) list.remove();
  }

  function selectedBlocks() {
    const current = range();
    if (!current) return [];
    if (current.collapsed) return [paragraph(current.startContainer)];
    return Array.from(root.querySelectorAll(BLOCK)).filter(node => {
      if (!current.intersectsNode(node)) return false;
      if (node.contains(current.endContainer) && current.endOffset === 0 && !node.contains(current.startContainer)) return false;
      return !Array.from(node.querySelectorAll(BLOCK)).some(child => current.intersectsNode(child));
    });
  }

  function checkbox() {
    const wrappers = selected(CONTAINER);
    if (wrappers.length) {
      wrappers.forEach(unwrap);
      return;
    }
    const current = range();
    const wrapper = createCheckbox(document, current.extractContents());
    current.insertNode(wrapper);
    selectContents(wrapper.querySelector(S.label));
  }

  function checklist() {
    const wrappers = selected(CONTAINER);
    if (wrappers.length && wrappers.every(node => node.matches(S.item))) {
      wrappers.forEach(unwrap);
      return;
    }
    let blocks = selectedBlocks();
    if (!blocks.length || blocks[0] === root) {
      const paragraph = document.createElement('p');
      while (root.firstChild) paragraph.appendChild(root.firstChild);
      root.appendChild(paragraph);
      blocks = [paragraph];
    }
    let first = null;
    let last = null;
    for (const block of blocks) {
      // Reusing a checkbox's label permits masks without nesting containers.
      const content = canonicalizeEditorElement(block);
      for (const control of content.querySelectorAll(S.control)) control.remove();
      for (const wrapper of content.querySelectorAll(CONTAINER)) {
        const label = wrapper.querySelector(S.label);
        if (label) wrapper.replaceWith(...label.childNodes);
      }
      const fragment = document.createDocumentFragment();
      while (content.firstChild) fragment.appendChild(content.firstChild);
      const item = createCheckbox(document, fragment, { item: true });
      const list = document.createElement('ul');
      list.setAttribute('data-pika-checklist', '1');
      list.appendChild(item);
      if (block.tagName === 'LI') splitList(block, list);
      else block.replaceWith(list);
      first ||= item;
      last = item;
    }
    // Merge adjacent checklist fragments, leaving ordinary lists untouched.
    for (const list of root.querySelectorAll(S.checklist)) {
      while (list.nextSibling?.nodeType === 1 && list.nextSibling.matches(S.checklist)) {
        const next = list.nextSibling;
        list.append(...next.childNodes);
        next.remove();
      }
    }
    if (first) {
      const current = document.createRange();
      current.setStart(first.querySelector(S.label), 0);
      current.setEnd(last.querySelector(S.label), last.querySelector(S.label).childNodes.length);
      const selection = document.getSelection();
      selection.removeAllRanges();
      selection.addRange(current);
    }
  }

  function mask() {
    const existing = masks();
    if (existing.length) {
      for (const field of existing) {
        const text = document.createTextNode(field.pikaMaskValue ?? field.querySelector('input')?.value ?? '');
        field.replaceWith(text);
        const next = document.createRange();
        next.selectNode(text);
        document.getSelection().removeAllRanges();
        document.getSelection().addRange(next);
      }
      return;
    }
    const current = range();
    const field = createMaskedField(document, current.toString());
    current.deleteContents();
    current.insertNode(field);
    const next = document.createRange();
    next.setStartAfter(field);
    next.collapse(true);
    document.getSelection().removeAllRanges();
    document.getSelection().addRange(next);
  }

  function action(name) {
    const status = actionStatus(name);
    if (!status.enabled) {
      explain(status.reason);
      return;
    }
    transact({ checkbox, checklist, mask }[name]);
  }

  function replaceContent(html, { resetHistory = true } = {}) {
    restoring = true;
    for (const { app } of islands.values()) app.unmount();
    islands.clear();
    root.innerHTML = html || '';
    for (const mask of root.querySelectorAll(S.mask)) {
      mask.pikaMaskValue = mask.querySelector('input')?.getAttribute('value') || '';
    }
    savedRange = null;
    lastHTML = serializeEditorContent(root);
    if (resetHistory) {
      undo.length = 0;
      redo.length = 0;
      bridgeHistory = Boolean(root.querySelector(`${S.mask},${CONTAINER}`));
    }
    hydrate();
    restoring = false;
    onContentReplaced();
    onSelection();
  }

  function history(event, forward) {
    // Native history stays native for ordinary notes. Once atom DOM operations
    // occur, a shadow journal bridges the boundary: restoring HTML otherwise
    // invalidates the browser's earlier contenteditable node references.
    if (!bridgeHistory) return false;
    const stack = forward ? redo : undo;
    const transaction = stack[stack.length - 1];
    const current = serializeEditorContent(root);
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!transaction || current !== (forward ? transaction.before : transaction.after)) return true;
    stack.pop();
    (forward ? undo : redo).push(transaction);
    replaceContent(forward ? transaction.after : transaction.before, { resetHistory: false });
    onChange(lastHTML, extractEditorText(root));
    root.focus({ preventScroll: true });
    selectContents(root, true);
    return true;
  }

  function enter(event) {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || composing) return;
    if (closest(document.activeElement, S.mask)) return;
    const current = range();
    const item = current && closest(current.startContainer, S.item);
    if (!item) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    transact(() => {
      const label = item.querySelector(S.label);
      if (!extractEditorText(label).trim()) {
        const paragraph = document.createElement('p');
        paragraph.appendChild(document.createElement('br'));
        splitList(item, paragraph);
        selectContents(paragraph, true);
        return;
      }
      current.deleteContents();
      const tail = document.createRange();
      tail.selectNodeContents(label);
      tail.setStart(current.startContainer, current.startOffset);
      const fragment = tail.extractContents();
      if (!fragment.childNodes.length) fragment.appendChild(document.createElement('br'));
      const next = createCheckbox(document, fragment, { item: true });
      item.after(next);
      selectContents(next.querySelector(S.label), true, true);
    });
  }

  function clipboard(event) {
    // The shared masked-input atom owns clipboard events inside its native input.
    if (event.defaultPrevented || closest(event.target, S.mask)) return;
    const current = range();
    if (!current || current.collapsed || !event.clipboardData) return;
    const fragment = current.cloneContents();
    const holder = document.createElement('div');
    holder.appendChild(fragment);
    if (!holder.querySelector(`${S.mask},${S.control}`)) return;
    const sourceMasks = selected(S.mask);
    Array.from(holder.querySelectorAll(S.mask)).forEach((field, index) => {
      field.pikaMaskValue = sourceMasks[index]?.pikaMaskValue;
    });
    // Range cloning inputs copies their live values; serializer removes the controls.
    const text = extractEditorText(holder);
    event.clipboardData.setData('text/plain', text);
    event.preventDefault();
    if (event.type === 'cut') {
      transact(() => current.deleteContents());
    }
  }

  function queueRefresh() {
    if (pending || destroyed) return;
    pending = true;
    queueMicrotask(() => {
      pending = false;
      if (destroyed) return;
      hydrate();
      record(lastHTML, { kind: 'native', inputType: 'externalMutation' });
    });
  }

  function nativeInput(event) {
    if (composing || event.isComposing) return;
    const html = serializeEditorContent(root);
    if (!bridgeHistory && /^history(Undo|Redo)$/.test(event.inputType)) {
      const forward = event.inputType === 'historyRedo';
      const source = forward ? redo : undo;
      const destination = forward ? undo : redo;
      const index = source.map(entry => forward ? entry.after : entry.before).lastIndexOf(html);
      if (index >= 0) destination.push(...source.splice(index).reverse());
      else {
        undo.length = 0;
        redo.length = 0;
      }
      notify();
    } else {
      record(lastHTML, { kind: 'native', inputType: event.inputType });
    }
    queueRefresh();
  }

  listen(document, 'selectionchange', () => { rememberSelection(); onSelection(); });
  listen(root, 'focusin', onSelection);
  listen(root, 'input', nativeInput);
  listen(root, 'paste', () => setTimeout(queueRefresh, 0));
  listen(root, 'copy', clipboard);
  listen(root, 'cut', clipboard);
  listen(root, 'compositionstart', () => { composing = true; });
  listen(root, 'compositionend', () => {
    composing = false;
    nativeInput({ inputType: 'insertCompositionText' });
  });
  listen(root, 'beforeinput', event => {
    inputCaret = caretKey();
    if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
      history(event, event.inputType === 'historyRedo');
    }
  }, true);
  listen(root, 'keydown', event => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey) {
      const key = event.key.toLowerCase();
      if (key === 'z' || key === 'y') {
        if (history(event, key === 'y' || event.shiftKey)) return;
      }
    }
    if (event.key === 'Backspace' && !closest(document.activeElement, S.mask)) {
      const current = range();
      const item = current?.collapsed && closest(current.startContainer, S.item);
      if (item) {
        const prefix = document.createRange();
        prefix.selectNodeContents(item.querySelector(S.label));
        try { prefix.setEnd(current.startContainer, current.startOffset); } catch { return; }
        const holder = document.createElement('div');
        holder.appendChild(prefix.cloneContents());
        if (!extractEditorText(holder)) {
          event.preventDefault();
          transact(() => {
            const paragraph = unwrap(item);
            selectContents(paragraph, true, true);
          });
          return;
        }
      }
    }
    if (event.key === 'Delete' && !closest(document.activeElement, S.mask)) {
      const current = range();
      const item = current?.collapsed && closest(current.startContainer, S.item);
      const next = item?.nextElementSibling;
      if (next?.matches(S.item)) {
        const label = item.querySelector(S.label);
        const tail = document.createRange();
        tail.selectNodeContents(label);
        try { tail.setStart(current.startContainer, current.startOffset); } catch { return; }
        const holder = document.createElement('div');
        holder.appendChild(tail.cloneContents());
        if (!extractEditorText(holder)) {
          event.preventDefault();
          event.stopImmediatePropagation();
          transact(() => {
            const offset = label.childNodes.length;
            label.append(...next.querySelector(S.label).childNodes);
            next.remove();
            const caret = document.createRange();
            caret.setStart(label, offset);
            caret.collapse(true);
            document.getSelection().removeAllRanges();
            document.getSelection().addRange(caret);
          });
          return;
        }
      }
    }
    enter(event);
  }, true);
  const observer = new MutationObserver(queueRefresh);
  observer.observe(root, { childList: true, subtree: true });
  hydrate();

  return {
    action,
    actionStatus,
    rememberSelection,
    restoreSelection,
    formatHistory(forward) {
      const event = { preventDefault() {}, stopImmediatePropagation() {} };
      if (!history(event, forward)) document.execCommand(forward ? 'redo' : 'undo', false, null);
    },
    replaceContent,
    refresh: queueRefresh,
    serialize: () => serializeEditorContent(root),
    text: () => extractEditorText(root),
    clear() { transact(() => root.replaceChildren()); },
    destroy() {
      destroyed = true;
      observer.disconnect();
      listeners.forEach(remove => remove());
      for (const { app, hide } of islands.values()) {
        hide();
        app.unmount();
      }
      islands.clear();
    }
  };
}
