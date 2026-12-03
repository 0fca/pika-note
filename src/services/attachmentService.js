import { authFetch } from '@/services/fetchClient';

const apiBaseUrl = process.env.VUE_APP_API_BASE_URL || 'https://noteapi.lukas-bownik.net';

async function json(response, message) {
  if (!response.ok) {
    throw new Error(`${message} (${response.status})`);
  }
  const body = await response.json();
  return body.payload ?? body;
}

export default {
  async list(noteId) {
    const response = await authFetch(`${apiBaseUrl}/notes/${encodeURIComponent(noteId)}/attachments`, {
      credentials: 'include',
      headers: { Accept: 'application/json' }
    });
    return json(response, 'Failed to load attachments');
  },

  async add(noteId, attachment) {
    const response = await authFetch(`${apiBaseUrl}/notes/${encodeURIComponent(noteId)}/attachments`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(attachment)
    });
    return json(response, 'Failed to add attachment');
  },

  async actions(noteId, attachmentId) {
    const response = await authFetch(
      `${apiBaseUrl}/notes/${encodeURIComponent(noteId)}/attachments/${encodeURIComponent(attachmentId)}/actions`,
      { credentials: 'include', headers: { Accept: 'application/json' } }
    );
    return json(response, 'Failed to refresh attachment links');
  }
};
