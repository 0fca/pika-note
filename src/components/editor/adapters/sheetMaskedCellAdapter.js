import { isSheetCellMasked, SHEET_ROW_ID } from '@/services/sheetMaskService';

export function resolveRenderedSheetCell(editor, element) {
  const cell = element?.closest?.('tbody td:not(.first-col)');
  if (!cell) return null;
  const row = cell.parentElement;
  if (!row?.parentElement) return null;
  const rowPosition = Array.from(row.parentElement.children).indexOf(row);
  const columnPosition = Array.from(row.children).indexOf(cell) - 1;
  const record = editor?.table?.[(editor.pageTop || 0) + rowPosition];
  const field = editor?.fields?.[columnPosition]?.name;
  return record && field ? { record, field, cell, rowPosition, columnPosition } : null;
}

export default class SheetMaskedCellAdapter {
  constructor(view) {
    this.view = view;
    this.frame = view.$refs.sheetFrame;
    this.onPointerOver = this.onPointerOver.bind(this);
    this.onPointerDown = this.onPointerDown.bind(this);
    this.onOutside = this.onOutside.bind(this);
    this.onCopy = this.onCopy.bind(this);
    this.onScroll = this.onScroll.bind(this);
    this.onPointerUp = this.onPointerUp.bind(this);
    this.onPointerMove = this.onPointerMove.bind(this);
    this.onPointerLeave = this.onPointerLeave.bind(this);
    this.frame.addEventListener('pointerover', this.onPointerOver);
    this.frame.addEventListener('pointerleave', this.onPointerLeave);
    this.frame.addEventListener('pointerdown', this.onPointerDown, true);
    this.frame.addEventListener('copy', this.onCopy, true);
    this.frame.addEventListener('cut', this.onCopy, true);
    this.frame.addEventListener('scroll', this.onScroll, true);
    document.addEventListener('pointerdown', this.onOutside, true);
    document.addEventListener('pointerup', this.onPointerUp, true);
    document.addEventListener('pointermove', this.onPointerMove, true);
    window.addEventListener('resize', this.onScroll);
    window.addEventListener('blur', this.onScroll);
  }

  get editor() { return this.view.$refs.sheetEditor; }

  isOverlayTarget(target) {
    return Boolean(target?.closest?.('.sheet-masked-cell-component'));
  }

  resolve(event) {
    let target = event.target;
    if (!target?.closest?.('tbody td') && typeof document.elementsFromPoint === 'function') {
      target = document.elementsFromPoint(event.clientX, event.clientY)
        .find(element => element.matches('tbody td:not(.first-col)'));
    }
    return resolveRenderedSheetCell(this.editor, target);
  }

  masked(target) {
    return target && isSheetCellMasked(this.view.maskedCells, target.record, target.field);
  }

  open(target, focus = false, pointer = null) {
    if (!this.masked(target)) return;
    const current = this.view.maskedCellTarget;
    if (current && (current.rowId !== target.record[SHEET_ROW_ID] || current.field !== target.field)) this.close();
    const rect = target.cell.getBoundingClientRect();
    const frameRect = this.frame.getBoundingClientRect();
    const width = Math.min(rect.width, frameRect.width);
    const left = Math.max(0, Math.min(rect.left - frameRect.left, frameRect.width - width));
    this.view.maskedCellTarget = {
      rowId: target.record[SHEET_ROW_ID],
      field: target.field,
      rowPosition: target.rowPosition,
      columnPosition: target.columnPosition,
      style: {
        left: `${left + this.frame.scrollLeft}px`,
        top: `${rect.top - frameRect.top + this.frame.scrollTop}px`,
        width: `${width}px`
      }
    };
    this.view.$nextTick(() => {
      const component = this.view.$refs.maskedCell;
      if (focus) {
        // The native grid textarea starts with display bullets, never a value to commit.
        this.editor.inputBoxChanged = false;
        this.editor.inputBoxShow = 0;
        this.editor.focused = false;
        component?.focus();
      }
      if (pointer) component?.revealForPointer(pointer);
    });
  }

  close(commit = true) {
    if (!this.view.maskedCellTarget) return;
    if (commit) this.view.$refs.maskedCell?.commit();
    this.view.$refs.maskedCell?.hide();
    this.view.maskedCellTarget = null;
  }

  onCellFocus(event) {
    const target = resolveRenderedSheetCell(this.editor, event.cell);
    if (this.masked(target)) this.open(target, true);
    else this.close();
  }

  onPointerOver(event) {
    if (this.isOverlayTarget(event.target) || event.pointerType === 'touch') return;
    if (this.editor?.inputBoxShow || this.view.isMultiSelecting || this.view.isFillDragging) return;
    const target = this.resolve(event);
    if (this.masked(target)) this.open(target, false, event);
    else if (!this.frame.querySelector('.sheet-masked-cell-component:focus-within')) this.close();
  }

  onPointerDown(event) {
    if (this.isOverlayTarget(event.target)) return;
    const target = this.resolve(event);
    if (!this.masked(target)) {
      this.close();
      return;
    }
    if (event.button > 0) return;
    if (event.pointerType === 'touch') {
      this.pendingTouch = event;
      event.preventDefault();
      this.editor.moveInputSquare(target.rowPosition, target.columnPosition);
    }
    // Let the grid select cells/ranges normally; cell-focus hands editing to the overlay.
    this.open(target, false);
  }

  onPointerMove(event) {
    if (this.pendingTouch && Math.hypot(event.clientX - this.pendingTouch.clientX, event.clientY - this.pendingTouch.clientY) > 10) {
      this.pendingTouch = null;
    }
  }

  onPointerUp(event) {
    const down = this.pendingTouch;
    this.pendingTouch = null;
    if (!down || down.pointerId !== event.pointerId) return;
    this.view.$refs.maskedCell?.forwardTouch(down, event);
  }

  onOutside(event) {
    if (!this.frame.contains(event.target)) this.close();
  }

  onPointerLeave() {
    if (!this.frame.querySelector('.sheet-masked-cell-component:focus-within')) this.close();
  }

  onScroll() { this.close(); }

  handleKeydown(event) {
    if (this.isOverlayTarget(event.target)) return true;
    const editor = this.editor;
    if (!editor?.focused || !this.frame.contains(event.target)) return false;
    const target = resolveRenderedSheetCell(editor, editor.currentCell);
    if (!this.masked(target)) return false;
    if ((event.ctrlKey || event.metaKey) && ['c', 'x'].includes(event.key.toLowerCase())) return false;
    if (event.ctrlKey || event.metaKey || event.altKey || event.key.startsWith('Arrow')) return false;
    if (['Tab', 'Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return false;
    this.open(target, true);
    if (event.key.length === 1 || ['Enter', 'Backspace', 'Delete'].includes(event.key)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.view.$nextTick(() => {
        const component = this.view.$refs.maskedCell;
        if (event.key.length === 1) component.draft = event.key;
        if (event.key === 'Delete' || event.key === 'Backspace') component.draft = '';
        component?.focus();
      });
      return true;
    }
    return false;
  }

  onCopy(event) {
    if (this.isOverlayTarget(event.target)) return;
    const editor = this.editor;
    if (editor?.inputBoxShow) return;
    const target = resolveRenderedSheetCell(editor, editor?.currentCell);
    const text = this.view.multiSelectRange
      ? this.view.copyMultiSelection()
      : target ? `${target.record[target.field] ?? ''}` : null;
    if (text === null || !event.clipboardData) return;
    event.clipboardData.setData('text/plain', text);
    event.preventDefault();
    event.stopPropagation();
    if (event.type === 'cut') {
      if (this.view.multiSelectRange) this.view.deleteMultiSelection();
      else {
        target.record[target.field] = '';
        this.view.finalizeSheetMutation({ checkRowExpansion: false });
      }
    }
  }

  destroy() {
    this.close(false);
    this.frame.removeEventListener('pointerover', this.onPointerOver);
    this.frame.removeEventListener('pointerleave', this.onPointerLeave);
    this.frame.removeEventListener('pointerdown', this.onPointerDown, true);
    this.frame.removeEventListener('copy', this.onCopy, true);
    this.frame.removeEventListener('cut', this.onCopy, true);
    this.frame.removeEventListener('scroll', this.onScroll, true);
    document.removeEventListener('pointerdown', this.onOutside, true);
    document.removeEventListener('pointerup', this.onPointerUp, true);
    document.removeEventListener('pointermove', this.onPointerMove, true);
    window.removeEventListener('resize', this.onScroll);
    window.removeEventListener('blur', this.onScroll);
  }
}
