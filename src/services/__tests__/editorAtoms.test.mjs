import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Element, Text, Document, Node, NodeWithChildren } from 'domhandler';
import { parseDocument } from 'htmlparser2';
import * as dom from 'domutils';

const source = await readFile(new URL('../editorAtomContentService.js', import.meta.url), 'utf8');
const {
  canonicalizeEditorElement, createCheckbox, createMaskedField,
  extractEditorText, serializeEditorContent
} = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

// Adapt the HTML parser already used by the build tooling to the small DOM contract
// of the pure content service. Selection/reveal interactions still require a browser.
const document = {
  createElement: name => new Element(name, {}),
  createTextNode: value => new Text(value),
  createDocumentFragment: () => new Document([])
};
Object.defineProperties(Node.prototype, {
  ownerDocument: { get: () => document },
  nodeValue: { get() { return this.data; } }
});
Object.assign(NodeWithChildren.prototype, {
  appendChild(node) {
    if (node instanceof Document) {
      for (const child of [...node.children]) this.appendChild(child);
    } else {
      dom.removeElement(node);
      dom.appendChild(this, node);
    }
    return node;
  },
  removeChild(node) { dom.removeElement(node); return node; },
  replaceChild(next, previous) { dom.replaceElement(previous, next); return previous; },
  getElementsByTagName(tag) {
    return dom.findAll(node => node instanceof Element && (tag === '*' || node.name === tag), this.children);
  },
});
Object.assign(Element.prototype, {
  setAttribute(name, value) { this.attribs[name] = String(value); },
  getAttribute(name) { return this.attribs[name] ?? null; },
  hasAttribute(name) { return Object.hasOwn(this.attribs, name); },
  removeAttribute(name) { delete this.attribs[name]; }
});
Object.defineProperties(Element.prototype, {
  innerHTML: { get() { return dom.getInnerHTML(this, { encodeEntities: 'utf8' }); } },
  outerHTML: { get() { return dom.getOuterHTML(this, { encodeEntities: 'utf8' }); } },
  value: {
    get() { return this._value ?? this.getAttribute('value') ?? ''; },
    set(value) { this._value = value; }
  },
  checked: {
    get() { return this._checked ?? this.hasAttribute('checked'); },
    set(value) { this._checked = value; }
  }
});
function fromHTML(html) {
  const root = document.createElement('div');
  for (const node of [...parseDocument(html).children]) root.appendChild(node);
  return root;
}

test('canonical masked fields escape Unicode, quotes, markup and line breaks without losing values', () => {
  const value = 'π 🔐 "quotes" & <tag>\r\nsecond line';
  const root = document.createElement('div');
  root.appendChild(createMaskedField(document, value));
  root.getElementsByTagName('input')[0].value = value.replace(/[\r\n]/g, '');
  const html = serializeEditorContent(root);
  assert.match(html, /type="password"/);
  assert.match(html, /&quot;quotes&quot;/);
  assert.match(html, /&lt;tag(?:&gt;|>)/);
  assert.match(html, /&#13;&#10;/);
  assert.equal(extractEditorText(fromHTML(html)), value);
  assert.equal(serializeEditorContent(fromHTML(html)), html);
});

test('a wholly masked note has its actual logical text and is not empty', () => {
  const root = fromHTML('<p><span data-pika-mask="1"><input type="password" value="only secret"></span></p>');
  assert.equal(extractEditorText(root), 'only secret');
  assert.equal(extractEditorText(root).length, 11);
});

test('serialization takes live edits and checked properties, discarding reveal and Vue controls', () => {
  const root = fromHTML('<p><span data-pika-checkbox="1"><span data-pika-control="1" data-v-app=""><input type="checkbox"><b>runtime</b></span><span data-pika-label="1"><strong>Task</strong> <span data-pika-mask="1" data-v-app=""><span><input type="text" value="old"><button aria-pressed="true">Hide</button></span></span></span></span></p>');
  const inputs = Array.from(root.getElementsByTagName('input'));
  inputs[0].checked = true;
  inputs[1].value = 'edited & hidden';
  const html = serializeEditorContent(root);
  assert.match(html, /\schecked(?:=""|(?=>))/);
  assert.match(html, /type="password"/);
  assert.match(html, /value="edited &amp; hidden"/);
  assert.match(html, /<strong>Task<\/strong>/);
  assert.doesNotMatch(html, /data-v-app|button|aria-pressed|runtime|type="text"/);
  assert.equal(extractEditorText(root), 'Task edited & hidden');
  inputs[0].checked = false;
  assert.doesNotMatch(serializeEditorContent(root), /checked=/);
  assert.equal(inputs[1].getAttribute('type'), 'text', 'canonicalization must not alter live reveal');
});

test('canonical checkbox labels retain formatting and nested masks with real native inputs', () => {
  const root = document.createElement('div');
  const label = document.createDocumentFragment();
  const strong = document.createElement('strong');
  strong.appendChild(document.createTextNode('Pay '));
  label.appendChild(strong);
  label.appendChild(createMaskedField(document, '€42'));
  root.appendChild(createCheckbox(document, label, { checked: true }));
  const canonical = canonicalizeEditorElement(root);
  assert.equal(canonical.getElementsByTagName('input').length, 2);
  const labelElement = Array.from(canonical.getElementsByTagName('span'))
    .find(node => node.hasAttribute('data-pika-label'));
  assert.equal(canonical.getElementsByTagName('input')[0].getAttribute('aria-labelledby'), labelElement.getAttribute('id'));
  assert.equal(extractEditorText(fromHTML(serializeEditorContent(root))), 'Pay €42');
  assert.match(serializeEditorContent(root), /<strong>Pay <\/strong>/);
});

test('logical clipboard text includes masked input values and paragraph/item boundaries, not checkbox UI', () => {
  const root = fromHTML('<p>Before <em>formatted</em></p><ul data-pika-checklist="1"><li data-pika-item="1"><span data-pika-control="1"><input type="checkbox" checked></span><span data-pika-label="1">One <span data-pika-mask="1"><input type="password" value="α&amp;β"></span></span></li><li data-pika-item="1"><span data-pika-control="1"><input type="checkbox"></span><span data-pika-label="1">Two</span></li></ul><p>After<br>end</p>');
  assert.equal(extractEditorText(root), 'Before formatted\nOne α&β\nTwo\nAfter\nend');
});

test('legacy formatting remains unchanged and transient runtime nodes are excluded', () => {
  const root = fromHTML('<p><a href="/example">Link</a> <b>bold</b></p><ul><li>Ordinary bullet</li></ul><span data-pika-runtime="1"><button>Transient</button></span>');
  const html = serializeEditorContent(root);
  assert.match(html, /<ul><li>Ordinary bullet<\/li><\/ul>/);
  assert.match(html, /href="\/example"/);
  assert.doesNotMatch(html, /Transient|data-pika-runtime/);
  assert.equal(extractEditorText(root), 'Link bold\nOrdinary bullet');
});
