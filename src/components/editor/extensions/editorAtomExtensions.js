export function createEditorAtomExtensions(MediumEditor, getAdapter) {
  const extensions = {};
  for (const [name, title, icon] of [
    ['pikaCheckbox', 'Checkbox', 'check_box'],
    ['pikaChecklist', 'Checklist', 'checklist'],
    ['pikaMask', 'Mask/Unmask', 'password']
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
