import { authFetch } from '@/services/fetchClient';
import { t } from '@/i18n';

const apiBaseUrl = process.env.VUE_APP_API_BASE_URL || 'https://noteapi.lukas-bownik.net';

async function json(response, message) {
  if (!response.ok) {
    let detail = '';
    try {
      const body = await response.json();
      detail = body.message || body.detail || '';
    } catch {
      // Keep the status-only error when the server does not return JSON.
    }
    throw new Error(`${detail || message} (${response.status})`);
  }
  const body = await response.json();
  return body.payload ?? body;
}

export default {
  async list(noteId) {
    const response = await authFetch(`${apiBaseUrl}/notes/${encodeURIComponent(noteId)}/attachments?metadataOnly=true`, {
      credentials: 'include',
      headers: { Accept: 'application/json' }
    });
    return json(response, t('errors.loadAttachments'));
  },

  async add(noteId, attachment, signal) {
    const response = await authFetch(`${apiBaseUrl}/notes/${encodeURIComponent(noteId)}/attachments?metadataOnly=true`, {
      method: 'POST',
      credentials: 'include',
      signal,
      retryOnUnauthorized: false,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(attachment)
    });
    return json(response, t('errors.addAttachment'));
  },

  async actions(noteId, attachmentId, purpose = 'download', signal) {
    const response = await authFetch(
      `${apiBaseUrl}/notes/${encodeURIComponent(noteId)}/attachments/${encodeURIComponent(attachmentId)}/actions?purpose=${encodeURIComponent(purpose)}`,
      { credentials: 'include', headers: { Accept: 'application/json' }, signal }
    );
    return json(response, t('errors.attachmentLinks'));
  }
};
