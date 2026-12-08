import { isSnapshotContentEligible } from './noteSnapshotPolicy';

const NOTE_CACHE_PREFIX = 'pika-note:note-cache:';
const LEGACY_NOTE_CONTENT_KEY = 'content';
const LEGACY_SHEET_UNDO_KEY = 'pika-note-sheet-editor-undo-snapshots';
const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const sessions = new Map();
const metadata = new Map();
const snapshots = new Map();
let nextSession = 0;

function storageGet(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function storageRemove(key) {
  try { localStorage.removeItem(key); } catch { /* Storage may be disabled. */ }
}
function cacheKeys() {
  const keys = [];
  try {
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (key?.startsWith(NOTE_CACHE_PREFIX)) keys.push(key);
    }
  } catch { /* Storage may be disabled. */ }
  return keys;
}
function clearLegacy() {
  storageRemove(LEGACY_NOTE_CONTENT_KEY);
  storageRemove(LEGACY_SHEET_UNDO_KEY);
}
function persistentEligible(note) {
  return note?.encrypted === false && isSnapshotContentEligible(note);
}
function copy(note) {
  // Snapshots contain plain JSON data; never expose mutable references across editors.
  return JSON.parse(JSON.stringify(note));
}
function readRecord(noteId) {
  const key = NOTE_CACHE_PREFIX + noteId;
  let record;
  try { record = JSON.parse(storageGet(key)); } catch { /* Invalid legacy record. */ }
  const timestamp = Date.parse(record?.cachedAt);
  const known = metadata.get(noteId);
  if (!Number.isFinite(timestamp) || timestamp > Date.now() ||
      Date.now() - timestamp >= CACHE_MAX_AGE_MS || record?.note?.id !== noteId ||
      !persistentEligible(record?.note) ||
      (known && (known.encrypted !== false || (known.bucketId && known.bucketId !== record.note.bucketId)))) {
    storageRemove(key);
    return null;
  }
  return record;
}

export function openNoteSession(noteId, details = {}) {
  if (!noteId || noteId === '__new_note__') return null;
  if (!sessions.has(noteId)) sessions.set(noteId, ++nextSession);
  setNoteCacheMetadata(noteId, details);
  return sessions.get(noteId);
}
export function getNoteSession(noteId) { return sessions.get(noteId) || null; }
export function isNoteSessionActive(noteId, session) {
  return Boolean(session) && sessions.get(noteId) === session;
}
export function setNoteCacheMetadata(noteId, details = {}) {
  if (!noteId || noteId === '__new_note__') return;
  const previous = metadata.get(noteId) || {};
  const next = {
    ...previous,
    ...(details.bucketId ? { bucketId: details.bucketId } : {}),
    ...(Object.prototype.hasOwnProperty.call(details, 'encrypted')
      ? { encrypted: typeof details.encrypted === 'boolean' ? details.encrypted : null } : {})
  };
  if (previous.bucketId && next.bucketId && previous.bucketId !== next.bucketId) clearNoteCache(noteId);
  metadata.set(noteId, next);
  if (snapshots.has(noteId)) snapshots.set(noteId, { ...snapshots.get(noteId), ...next });
  if (next.encrypted !== false) storageRemove(NOTE_CACHE_PREFIX + noteId);
}
export function closeNoteSession(noteId, details = {}) {
  const cached = snapshots.get(noteId) || readRecord(noteId)?.note;
  const policy = { ...cached, ...metadata.get(noteId), ...details };
  sessions.delete(noteId);
  snapshots.delete(noteId);
  metadata.delete(noteId);
  if (!persistentEligible(policy)) storageRemove(NOTE_CACHE_PREFIX + noteId);
  clearLegacy();
}
export function reconcileNoteCacheAtStartup() { clearStaleNoteCache(); }

export function cacheNote(note, session = getNoteSession(note?.id)) {
  if (!note?.id || !isNoteSessionActive(note.id, session)) return;
  const previous = snapshots.get(note.id) || readRecord(note.id)?.note;
  const merged = copy({ ...previous, ...note, ...metadata.get(note.id) });
  if (!Object.prototype.hasOwnProperty.call(merged, 'content')) return;
  snapshots.set(note.id, merged);
  const key = NOTE_CACHE_PREFIX + note.id;
  if (!persistentEligible(merged)) {
    storageRemove(key);
    clearLegacy();
    return;
  }
  const record = readRecord(note.id);
  // Reapplying an unchanged snapshot must not indefinitely renew its TTL.
  if (record && JSON.stringify(record.note) === JSON.stringify(merged)) return;
  try {
    localStorage.setItem(key, JSON.stringify({ cachedAt: new Date().toISOString(), note: merged }));
  } catch {
    // RAM still works; discard any older persistent snapshot on failed replacement.
    storageRemove(key);
  }
}
export function getCachedNote(noteId) {
  if (!noteId) return null;
  const snapshot = snapshots.get(noteId);
  if (snapshot && sessions.has(noteId)) return copy(snapshot);
  return readRecord(noteId)?.note || null;
}
export function clearNoteCache(noteId) {
  if (noteId) {
    snapshots.delete(noteId);
    storageRemove(NOTE_CACHE_PREFIX + noteId);
  }
  clearLegacy();
}
export function clearAllNoteCache() {
  sessions.clear();
  snapshots.clear();
  metadata.clear();
  cacheKeys().forEach(storageRemove);
  clearLegacy();
}
export function clearStaleNoteCache() {
  cacheKeys().forEach(key => readRecord(key.slice(NOTE_CACHE_PREFIX.length)));
  clearLegacy();
}
