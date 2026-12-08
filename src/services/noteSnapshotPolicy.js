export function isSnapshotContentEligible(note) {
  let content = note?.content;
  for (let depth = 0; depth < 10; depth += 1) {
    if (typeof content === 'string') {
      try {
        const parsed = JSON.parse(content);
        if (typeof parsed === 'string' || (parsed && typeof parsed === 'object')) {
          content = parsed;
          continue;
        }
      } catch {
        // Ordinary rich-text HTML and legacy sheet text are not JSON.
      }
      if (!content.includes('<')) return true;
      const root = document.createElement('template');
      root.innerHTML = content;
      return !root.content.querySelector('[data-pika-mask], input[type="password" i]');
    }
    if (!content || typeof content !== 'object') return false;
    if (content.presentation?.maskedCells &&
        Object.values(content.presentation.maskedCells).some(fields => Array.isArray(fields) && fields.length)) {
      return false;
    }
    if (Object.prototype.hasOwnProperty.call(content, 'content')) {
      content = content.content;
      continue;
    }
    if (typeof content.csv === 'string') {
      content = content.csv;
      continue;
    }
    return Array.isArray(content) || Array.isArray(content.rows);
  }
  return false;
}
