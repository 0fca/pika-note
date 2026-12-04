export const SHEET_ROW_ID = '$pikaRowId';
export const SHEET_MASK_TEXT = '\u2022\u2022\u2022\u2022\u2022\u2022';

let nextRowId = 0;

function createRowId() {
  nextRowId += 1;
  return `row-${Date.now().toString(36)}-${nextRowId.toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

export function ensureSheetRowIds(rows) {
  const seen = new Set();
  rows.forEach(row => {
    let id = row[SHEET_ROW_ID];
    if (typeof id !== 'string' || !/^row-[a-z0-9-]+$/.test(id) || seen.has(id)) {
      id = createRowId();
      row[SHEET_ROW_ID] = id;
    }
    seen.add(id);
  });
  return rows;
}

export function isSheetCellMasked(masks, row, field) {
  const fields = masks?.[row?.[SHEET_ROW_ID]];
  return Array.isArray(fields) && fields.includes(field) && canMaskSheetValue(row?.[field]);
}

export function canMaskSheetValue(value) {
  const text = `${value ?? ''}`;
  return text !== '' && !/[\r\n]/.test(text);
}

export function normalizeSheetMasks(rows, columns, masks) {
  const normalized = Object.create(null);
  rows.forEach(row => {
    const fields = masks?.[row[SHEET_ROW_ID]];
    if (!Array.isArray(fields)) return;
    const selected = columns.map(column => column.field)
      .filter(field => fields.includes(field) && canMaskSheetValue(row[field]));
    if (selected.length) normalized[row[SHEET_ROW_ID]] = selected;
  });
  return normalized;
}

export function setSheetCellMask(masks, row, field, masked) {
  const id = row?.[SHEET_ROW_ID];
  if (!id) return;
  const fields = new Set(Array.isArray(masks[id]) ? masks[id] : []);
  if (masked && canMaskSheetValue(row[field])) fields.add(field);
  else fields.delete(field);
  if (fields.size) masks[id] = [...fields];
  else delete masks[id];
}

export function buildSheetPresentation(rows, columns, masks) {
  const maskedCells = normalizeSheetMasks(rows, columns, masks);
  if (!Object.keys(maskedCells).length) return undefined;
  return {
    version: 1,
    rowIds: rows.map(row => row[SHEET_ROW_ID]),
    maskedCells
  };
}

export function restoreSheetPresentation(rows, columns, presentation) {
  if (presentation?.version !== 1 || !Array.isArray(presentation.rowIds)) return Object.create(null);
  rows.forEach((row, index) => {
    row[SHEET_ROW_ID] = presentation.rowIds[index];
  });
  ensureSheetRowIds(rows);
  return normalizeSheetMasks(rows, columns, presentation.maskedCells);
}
