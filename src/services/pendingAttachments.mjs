const key = 'pika-note:pending-attachments';

function record(value) {
  const fields = ['id', 'noteId', 'bucketId', 'objectPath', 'displayName'];
  if (!value || fields.some(field => typeof value[field] !== 'string' || !value[field])) return null;
  return {
    ...Object.fromEntries(fields.map(field => [field, value[field]])),
    ...(Number.isFinite(value.size) && value.size >= 0 ? { size: value.size } : {}),
    ...(typeof value.lastModified === 'string' ? { lastModified: value.lastModified } : {}),
    phase: 'pending'
  };
}

export function loadPendingAttachments(storage) {
  try {
    storage ??= typeof sessionStorage === 'undefined' ? null : sessionStorage;
    const values = JSON.parse(storage?.getItem(key) || '[]');
    return Array.isArray(values) ? values.map(record).filter(Boolean) : [];
  } catch {
    return [];
  }
}

export function savePendingAttachments(values, storage) {
  try {
    storage ??= typeof sessionStorage === 'undefined' ? null : sessionStorage;
    if (!storage) return false;
    storage.setItem(key, JSON.stringify(values.map(record).filter(Boolean)));
    return true;
  } catch {
    return false;
  }
}
