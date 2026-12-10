// Shared formatting engine for both ribbon presentations. Native commands are
// intentionally isolated here so a future editor engine can replace them.
export function createFormattingController({ root, groups, adapter, onState, onChange, linkPrompt }) {
  const commands = { orderedlist: 'insertOrderedList', unorderedlist: 'insertUnorderedList' };
  const doc = root.ownerDocument;
  function selection() {
    const value = doc.getSelection();
    return value?.rangeCount && root.contains(value.getRangeAt(0).commonAncestorContainer) ? value : null;
  }
  function update() {
    const current = selection();
    if (!current) return;
    const element = current.anchorNode?.nodeType === 1 ? current.anchorNode : current.anchorNode?.parentElement;
    const state = {};
    for (const group of groups()) for (const action of group.actions) {
      const name = action.name;
      if (/^h[2-6]$/.test(name) || name === 'quote' || name === 'normal') {
        state[name] = name === 'normal' ? !element?.closest('h2,h3,h4,h5,h6,blockquote') : Boolean(element?.closest(name === 'quote' ? 'blockquote' : name));
      } else if (name === 'anchor') state[name] = Boolean(element?.closest('a'));
      else if (!['unlink','undo','redo','removeFormat','indent','outdent'].includes(name)) {
        try { state[name] = doc.queryCommandState(commands[name] || name); } catch { state[name] = false; }
      }
    }
    onState(state);
  }
  function apply(name) {
    if (!root.isConnected) return;
    if (!selection() || !root.contains(doc.activeElement)) adapter.restoreSelection();
    if (doc.activeElement !== root) root.focus({ preventScroll: true });
    if (!selection()) {
      const range = doc.createRange(); range.selectNodeContents(root); range.collapse(false);
      doc.getSelection().removeAllRanges(); doc.getSelection().addRange(range);
    }
    const current = selection();
    if (!current) return;
    const element = current.anchorNode?.nodeType === 1 ? current.anchorNode : current.anchorNode?.parentElement;
    if (element?.closest('[contenteditable="false"]') || current.getRangeAt(0).intersectsNode && Array.from(root.querySelectorAll('[data-pika-control],[data-pika-mask]')).some(node => current.getRangeAt(0).intersectsNode(node))) return;
    if (name === 'anchor') {
      const saved = current.getRangeAt(0).cloneRange();
      const input = linkPrompt();
      root.focus({ preventScroll: true }); current.removeAllRanges(); current.addRange(saved);
      if (input === null) return;
      let url;
      try { url = new URL(input.trim()); } catch { return; }
      if (!['https:', 'http:', 'mailto:'].includes(url.protocol)) return;
      if (current.isCollapsed) {
        const anchor = doc.createElement('a'); anchor.href = url.href; anchor.textContent = url.href;
        doc.execCommand('insertHTML', false, anchor.outerHTML);
      } else doc.execCommand('createLink', false, url.href);
    } else if (name === 'undo' || name === 'redo') {
      adapter.formatHistory(name === 'redo');
    } else if (/^h[2-6]$/.test(name) || ['quote','normal'].includes(name)) {
      doc.execCommand('formatBlock', false, name === 'normal' ? 'P' : name === 'quote' ? 'BLOCKQUOTE' : name.toUpperCase());
    } else doc.execCommand(commands[name] || name, false, null);
    adapter.rememberSelection(); update(); onChange();
  }
  return { update, apply };
}
