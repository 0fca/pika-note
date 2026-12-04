import { t } from '@/i18n';

export function createEditorAtomExtensions(MediumEditor, getAdapter) {
  const extensions = {};
  const Anchor = MediumEditor.extensions.anchor.extend({
    createForm() {
      const form = MediumEditor.extensions.anchor.prototype.createForm.call(this);
      for (const [selector, key] of [
        ['input.medium-editor-toolbar-input', 'format.anchor'],
        ['.medium-editor-toolbar-save', 'format.saveLink'],
        ['.medium-editor-toolbar-close', 'common.close']
      ]) {
        const element = form.querySelector(selector);
        element.setAttribute('aria-label', t(key));
        element.setAttribute('title', t(key));
      }
      return form;
    }
  });
  extensions.anchor = new Anchor({
    placeholderText: t('format.linkPlaceholder'),
    targetCheckboxText: t('format.newWindow'),
    customClassOptionText: t('format.linkButton'),
    aria: t('format.anchor')
  });
  for (const [name, title, icon] of [
    ['pikaCheckbox', t('atoms.checkbox'), 'check_box'],
    ['pikaChecklist', t('atoms.checklist'), 'checklist'],
    ['pikaMask', t('atoms.mask'), 'password']
  ]) {
    const action = { pikaCheckbox: 'checkbox', pikaChecklist: 'checklist', pikaMask: 'mask' }[name];
    const Button = MediumEditor.Extension.extend({
      name,
      init() {
        this.button = this.document.createElement('button');
        this.button.type = 'button';
        this.button.className = 'medium-editor-action pika-atom-action';
        const symbol = this.document.createElement('span');
        symbol.className = 'material-symbols-outlined';
        symbol.textContent = icon;
        symbol.setAttribute('aria-hidden', 'true');
        this.button.appendChild(symbol);
        this.button.setAttribute('aria-label', title);
        this.button.title = title;
        this.on(this.button, 'pointerdown', event => {
          getAdapter()?.rememberSelection();
          event.preventDefault();
        });
        this.on(this.button, 'click', event => {
          event.preventDefault();
          getAdapter()?.action(action);
        });
      },
      getButton() { return this.button; },
      checkState() {
        const status = getAdapter()?.actionStatus(action);
        this.button.disabled = !status?.enabled;
        this.button.title = status?.reason || title;
      }
    });
    extensions[name] = new Button();
  }
  return extensions;
}
