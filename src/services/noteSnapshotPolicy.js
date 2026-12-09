// Fail closed for unknown envelopes and malformed presentation metadata.
export function isSnapshotContentEligible(note) {
  let content = note?.content;
  for (let depth = 0; depth < 10; depth++) {
    if (typeof content === 'string') {
      const trimmed = content.trim();
      // Conservative marker detection also covers nested template markup and malformed HTML.
      if (/data-pika-mask|maskedCells|<input\b[^>]*\btype\s*=\s*(?:"password"|'password'|password\b)/i.test(content)) return false;
      if (/^[{["]/.test(trimmed)) {
        try {
          const parsed = JSON.parse(trimmed);
          if (typeof parsed === 'string' || (parsed && typeof parsed === 'object')) {
            content = parsed;
            continue;
          }
          return false;
        } catch { return false; }
      }
      if (content.includes('<')) {
        try {
          const template = document.createElement('template');
          template.innerHTML = content;
          if (template.content.querySelector('[data-pika-mask], input[type="password" i], template')) return false;
        } catch { return false; }
      }
      return true;
    }
    if (!content || typeof content !== 'object') return false;
    if (Object.prototype.hasOwnProperty.call(content, 'presentation')) {
      const presentation = content.presentation;
      if (!presentation || typeof presentation !== 'object' || presentation.version !== 1) return false;
      const masks = presentation.maskedCells;
      if (!masks || typeof masks !== 'object' || Array.isArray(masks) ||
          Object.values(masks).some(fields => !Array.isArray(fields) || fields.length > 0)) return false;
    }
    if (Object.prototype.hasOwnProperty.call(content, 'maskedCells')) return false;
    if (Object.prototype.hasOwnProperty.call(content, 'content')) {
      content = content.content;
      continue;
    }
    if (typeof content.csv === 'string') { content = content.csv; continue; }
    // Only recognized sheet shapes with scalar cells are eligible.
    const rows = Array.isArray(content) ? content : content.rows;
    if (!Array.isArray(rows)) return false;
    return rows.every(row => row && typeof row === 'object' &&
      Object.values(row).every(value => value == null || ['string', 'number', 'boolean'].includes(typeof value)));
  }
  return false;
}
