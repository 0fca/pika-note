import { authFetch } from '@/services/fetchClient';

const baseUrl = process.env.VUE_APP_API_BASE_URL || 'https://noteapi.lukas-bownik.net';

export class PdfExportError extends Error {
  constructor(status, payload) {
    super('PDF export request failed');
    this.status = status;
    this.payload = payload;
  }
}

async function post(noteId, suffix, body, signal, blob = false) {
  const response = await authFetch(`${baseUrl}/notes/${encodeURIComponent(noteId)}/pdf-exports${suffix}`, {
    method: 'POST',
    credentials: 'include',
    retryOnUnauthorized: false,
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', Accept: blob ? 'application/pdf' : 'application/json' },
    body: JSON.stringify(body),
    signal
  });
  if (!response.ok) {
    const envelope = await response.json().catch(() => null);
    throw new PdfExportError(response.status, envelope?.payload);
  }
  if (blob) {
    if (!response.headers.get('Content-Type')?.toLowerCase().startsWith('application/pdf')) {
      throw new PdfExportError(502);
    }
    return { blob: await response.blob(), disposition: response.headers.get('Content-Disposition') };
  }
  const envelope = await response.json();
  if (envelope.success === false || !envelope.payload) throw new PdfExportError(502);
  return envelope.payload;
}

export function createPdfExport(noteId, confirmationToken, signal) {
  return post(noteId, '', confirmationToken ? { confirmationToken } : {}, signal);
}

export function downloadPdfExport(noteId, exportId, signal) {
  return post(noteId, `/${encodeURIComponent(exportId)}/download`, {}, signal, true);
}

export function storePdfExport(noteId, exportId, attachToNote, signal) {
  return post(noteId, `/${encodeURIComponent(exportId)}/store`, { attachToNote }, signal);
}

export function safePdfFilename(title, disposition) {
  let name = title || 'note';
  const encoded = disposition?.match(/filename\*=UTF-8''([^;]+)/i);
  const plain = disposition?.match(/filename="([^"]+)"|filename=([^;]+)/i);
  try {
    if (encoded) name = decodeURIComponent(encoded[1]);
    else if (plain) name = plain[1] || plain[2];
  } catch { /* Use the saved title when the header is malformed. */ }
  name = Array.from(name.normalize('NFC'), character =>
    character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127 ? '_' : character).join('')
    .replace(/[<>:"/\\|?*\u202a-\u202e\u2066-\u2069]/g, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 140) || 'note';
  if (/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i.test(name)) name = `_${name}`;
  return `${name.replace(/\.pdf$/i, '')}.pdf`;
}

export function savePdfBlob(result, savedTitle) {
  const url = URL.createObjectURL(result.blob);
  const link = document.createElement('a');
  try {
    link.href = url;
    link.download = safePdfFilename(savedTitle, result.disposition);
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    URL.revokeObjectURL(url);
  }
}

export function captureEditorPrint(event, active, open) {
  if (!active || !(event.ctrlKey || event.metaKey) || event.altKey || event.key?.toLowerCase() !== 'p') return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (!event.repeat) open();
}
