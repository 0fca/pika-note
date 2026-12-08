import { isSnapshotContentEligible } from './noteSnapshotPolicy';

const NOTE_CACHE_PREFIX = 'pika-note:note-cache:';
const LEGACY_NOTE_CONTENT_KEY = 'content';
const LEGACY_SHEET_UNDO_KEY = 'pika-note-sheet-editor-undo-snapshots';
const CACHE_MAX_AGE_MS = 2 * 24 * 60 * 60 * 1000;
const sessions = new Map();
const metadata = new Map();
let nextSession = 0;

export function openNoteSession(noteId, details = {}) {
  if (!noteId) return null;
  if (!sessions.get(noteId)) sessions.set(noteId, ++nextSession);
  setNoteCacheMetadata(noteId, details);
  return sessions.get(noteId);
}

export function getNoteSession(noteId) {
  return sessions.get(noteId) || null;
}

export function isNoteSessionActive(noteId, session) {
  return Boolean(session) && sessions.get(noteId) === session;
}

export function deactivateNoteSession(noteId) {
  if (noteId) sessions.set(noteId, null);
}

export function setNoteCacheMetadata(noteId, details = {}) {
  if (!noteId) return;
  const previous = metadata.get(noteId) || {};
  metadata.set(noteId, {
    ...previous,
    ...(details.bucketId ? { bucketId: details.bucketId } : {}),
    ...(Object.prototype.hasOwnProperty.call(details, 'encrypted')
      ? { encrypted: typeof details.encrypted === 'boolean' ? details.encrypted : null } : {})
  });
}

export function closeNoteSession(noteId, details = {}) {
  const cached = getCachedNote(noteId);
  const policy = { ...cached, ...metadata.get(noteId), ...details };
  deactivateNoteSession(noteId);
  metadata.delete(noteId);
  if (policy.encrypted !== false) clearNoteCache(noteId);
}

export function reconcileNoteCacheAtStartup() {
  clearStaleNoteCache();
  const keys = [];
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (key?.startsWith(NOTE_CACHE_PREFIX)) keys.push(key);
  }
  keys.forEach(key => {
    const note = parseCacheRecord(localStorage.getItem(key))?.note;
    if (note?.encrypted !== false || !isSnapshotContentEligible(note)) {
      localStorage.removeItem(key);
    }
  });
}

function getCacheTimestamp(record) {
  if (!record || typeof record.cachedAt !== 'string') {
    return null;
  }

  const timestamp = Date.parse(record.cachedAt);
  return Number.isNaN(timestamp) ? null : timestamp;
}

function isStaleCacheRecord(record, now = Date.now()) {
  const timestamp = getCacheTimestamp(record);
  return timestamp === null || now - timestamp >= CACHE_MAX_AGE_MS;
}

function parseCacheRecord(value) {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export function cacheNote(note, session = getNoteSession(note?.id)) {
  if (!note?.id) {
    return;
  }
  if (!isNoteSessionActive(note.id, session)) return;
  const previous = getCachedNote(note.id);
  const merged = { ...previous, ...note, ...metadata.get(note.id) };
  if (!isSnapshotContentEligible(merged)) {
    clearNoteCache(note.id);
    return;
  }

  const unchanged = previous && previous.content === merged.content &&
    previous.humanName === merged.humanName &&
    (previous.noteType ?? 'note') === (merged.noteType ?? 'note') &&
    (previous.timestamp ?? null) === (merged.timestamp ?? null);
  localStorage.setItem(`${NOTE_CACHE_PREFIX}${note.id}`, JSON.stringify({
    cachedAt: unchanged
      ? parseCacheRecord(localStorage.getItem(`${NOTE_CACHE_PREFIX}${note.id}`)).cachedAt
      : new Date().toISOString(),
    note: merged
  }));
}

export function getCachedNote(noteId) {
  if (!noteId) {
    return null;
  }

  const key = `${NOTE_CACHE_PREFIX}${noteId}`;
  const record = parseCacheRecord(localStorage.getItem(key));
  if (isStaleCacheRecord(record) || !record?.note || record.note.id !== noteId ||
      !isSnapshotContentEligible(record.note)) {
    localStorage.removeItem(key);
    return null;
  }

  return record.note;
}

export function clearNoteCache(noteId) {
  if (noteId) {
    localStorage.removeItem(`${NOTE_CACHE_PREFIX}${noteId}`);
  }

  // These legacy entries are not associated with a note or a timestamp, so they
  // cannot safely be reused or retained.
  localStorage.removeItem(LEGACY_NOTE_CONTENT_KEY);
  localStorage.removeItem(LEGACY_SHEET_UNDO_KEY);
}

export function clearAllNoteCache() {
  sessions.forEach((value, key) => sessions.set(key, null));
  metadata.clear();
  const cacheKeys = [];

  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (key?.startsWith(NOTE_CACHE_PREFIX)) {
      cacheKeys.push(key);
    }
  }

  cacheKeys.forEach(key => localStorage.removeItem(key));
  clearNoteCache();
}

export function clearStaleNoteCache() {
  const now = Date.now();
  const cacheKeys = [];

  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (key?.startsWith(NOTE_CACHE_PREFIX)) {
      cacheKeys.push(key);
    }
  }

  cacheKeys.forEach(key => {
    const record = parseCacheRecord(localStorage.getItem(key));
    if (isStaleCacheRecord(record, now)) {
      localStorage.removeItem(key);
    }
  });

  localStorage.removeItem(LEGACY_NOTE_CONTENT_KEY);
  localStorage.removeItem(LEGACY_SHEET_UNDO_KEY);
}
