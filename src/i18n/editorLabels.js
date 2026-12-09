import { t } from './index.js';

// The spreadsheet renders these labels as HTML. Never pass user-owned data unescaped.
const escapeHtml = value => String(value).replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[character]));

export function createSheetLabels() {
  const labels = Object.fromEntries([
    'first', 'previous', 'next', 'last', 'processing', 'tableSetting',
    'exportExcel', 'importExcel', 'back', 'reset', 'sortingAndFiltering',
    'sortAscending', 'sortDescending', 'near', 'exactMatch', 'notMatch',
    'greaterThan', 'greaterThanOrEqualTo', 'lessThan', 'lessThanOrEqualTo',
    'regularExpression', 'customFilter', 'apply', 'noRecordIsRead',
    'readonlyColumnDetected', 'noMatchedColumnName', 'invalidInputValue',
    'missingKeyColumn', 'noRecordIndicator'
  ].map(key => [key, escapeHtml(t(`excel.${key}`))]));
  labels.footerRight = Object.fromEntries(['selected', 'filtered', 'loaded']
    .map(key => [key, escapeHtml(t(`excel.${key}`))]));
  labels.footerLeft = (top, bottom, total) => escapeHtml(t('excel.footerLeft', { top, bottom, total }));
  labels.listFirstNValuesOnly = count => escapeHtml(t('excel.listFirstNValuesOnly', { count }));
  labels.columnHasValidationError = (name, error) => escapeHtml(t('excel.columnHasValidationError', { name, error }));
  labels.rowHasValidationError = (row, name, error) => escapeHtml(t('excel.rowHasValidationError', { row, name, error }));
  return labels;
}

export function createMediumOptions() {
  const names = ['bold', 'italic', 'underline', 'strikethrough', 'quote', 'anchor',
    'justifyLeft', 'justifyCenter', 'justifyRight', 'justifyFull', 'orderedlist',
    'unorderedlist', 'outdent', 'indent', 'h2', 'h3', 'h4', 'h5', 'h6'];
  return {
    toolbar: {
      buttons: [
        ...names.map(name => ({
          name,
          aria: /^h\d$/.test(name) ? t('format.heading', { level: name.slice(1) }) : t(`format.${name}`)
        })),
        'pikaCheckbox', 'pikaChecklist', 'pikaMask'
      ]
    },
    anchor: {
      placeholderText: t('format.linkPlaceholder'),
      targetCheckboxText: t('format.newWindow'),
      customClassOptionText: t('format.linkButton')
    }
  };
}
