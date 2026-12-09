// Only these markers are persistent. Vue controls and reveal state are disposable.
export const ATOM_VERSION = '1';
let labelSequence = 0;
export const ATOM_SELECTORS = {
  checkbox: '[data-pika-checkbox]',
  checklist: '[data-pika-checklist]',
  item: '[data-pika-item]',
  mask: '[data-pika-mask]',
  label: '[data-pika-label]',
  control: '[data-pika-control]'
};

function elements(root, attribute) {
  return Array.from(root.getElementsByTagName('*'))
    .filter(node => node.hasAttribute(attribute));
}

function firstInput(node) {
  return Array.from(node.getElementsByTagName('input'))[0];
}

export function createMaskedField(document, value) {
  const field = document.createElement('span');
  field.setAttribute('data-pika-mask', ATOM_VERSION);
  field.setAttribute('contenteditable', 'false');
  field.pikaMaskValue = String(value);
  const input = document.createElement('input');
  input.setAttribute('type', 'password');
  input.setAttribute('value', String(value));
  input.setAttribute('aria-label', 'Masked text');
  field.appendChild(input);
  return field;
}

export function createCheckbox(document, fragment, { item = false, checked = false } = {}) {
  const wrapper = document.createElement(item ? 'li' : 'span');
  wrapper.setAttribute(item ? 'data-pika-item' : 'data-pika-checkbox', ATOM_VERSION);
  const control = document.createElement('span');
  control.setAttribute('data-pika-control', ATOM_VERSION);
  control.setAttribute('contenteditable', 'false');
  const input = document.createElement('input');
  input.setAttribute('type', 'checkbox');
  input.setAttribute('aria-label', item ? 'Checklist item' : 'Checkbox');
  if (checked) input.setAttribute('checked', '');
  control.appendChild(input);
  const label = document.createElement('span');
  label.setAttribute('data-pika-label', ATOM_VERSION);
  label.setAttribute('id', `pika-label-${Date.now().toString(36)}-${++labelSequence}`);
  input.setAttribute('aria-labelledby', label.getAttribute('id'));
  label.appendChild(fragment);
  wrapper.appendChild(control);
  wrapper.appendChild(label);
  return wrapper;
}

export function canonicalizeEditorElement(root) {
  const clone = root.cloneNode(true);
  const sourceMasks = elements(root, 'data-pika-mask');
  elements(clone, 'data-pika-mask').forEach((mask, index) => {
    const input = firstInput(sourceMasks[index]);
    const value = sourceMasks[index].pikaMaskValue
      ?? (input ? input.value ?? input.getAttribute('value') ?? '' : '');
    const replacement = createMaskedField(clone.ownerDocument, value);
    mask.parentNode.replaceChild(replacement, mask);
  });
  const sourceControls = elements(root, 'data-pika-control');
  elements(clone, 'data-pika-control').forEach((control, index) => {
    const source = firstInput(sourceControls[index]);
    const checked = source && (typeof source.checked === 'boolean'
      ? source.checked : source.hasAttribute('checked'));
    while (control.firstChild) control.removeChild(control.firstChild);
    const input = clone.ownerDocument.createElement('input');
    input.setAttribute('type', 'checkbox');
    input.setAttribute('aria-label', 'Checkbox');
    const label = Array.from(sourceControls[index].parentNode.childNodes)
      .find(node => node.nodeType === 1 && node.hasAttribute('data-pika-label'));
    if (label?.getAttribute('id')) input.setAttribute('aria-labelledby', label.getAttribute('id'));
    if (checked) input.setAttribute('checked', '');
    control.appendChild(input);
    control.setAttribute('contenteditable', 'false');
  });
  for (const element of Array.from(clone.getElementsByTagName('*'))) {
    if (element.hasAttribute('data-pika-runtime')) {
      element.parentNode.removeChild(element);
      continue;
    }
    // Vue's island mount marker is never part of a note.
    element.removeAttribute('data-v-app');
  }
  return clone;
}

export function serializeEditorContent(root) {
  const canonical = canonicalizeEditorElement(root);
  let html = canonical.innerHTML;
  for (const input of Array.from(canonical.getElementsByTagName('input'))) {
    if (/[\r\n]/.test(input.getAttribute('value') || '')) {
      // HTML parsing normalizes literal CR characters, even in attributes.
      const markup = input.outerHTML;
      html = html.replace(markup, markup.replace(/\r/g, '&#13;').replace(/\n/g, '&#10;'));
    }
  }
  return html;
}

export function extractEditorText(root) {
  const canonical = canonicalizeEditorElement(root);
  const blocks = new Set(['P', 'DIV', 'LI', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6']);
  function read(node) {
    if (node.nodeType === 3) return node.nodeValue;
    if (node.nodeType !== 1) return Array.from(node.childNodes || []).map(read).join('');
    const tag = node.tagName.toUpperCase();
    if (['SCRIPT', 'STYLE', 'BUTTON'].includes(tag)) return '';
    if (tag === 'INPUT') return node.getAttribute('type') === 'checkbox' ? '' : node.getAttribute('value') || '';
    if (tag === 'BR') return '\n';
    const text = Array.from(node.childNodes).map(read).join('');
    return blocks.has(tag) ? text + '\n' : text;
  }
  return Array.from(canonical.childNodes).map(read).join('').replace(/\n$/, '');
}

export function parseEditorContent(html, ownerDocument) {
  const root = (ownerDocument || document).createElement('div');
  root.innerHTML = html || '';
  for (const mask of elements(root, 'data-pika-mask')) {
    // Password inputs sanitize line breaks in their live .value; retain the
    // original characters until the user actually edits the field.
    mask.pikaMaskValue = firstInput(mask)?.getAttribute('value') || '';
  }
  return root;
}
