import { authFetch } from '@/services/fetchClient';

const baseUrl = process.env.VUE_APP_STORAGE_API_URL || 'https://api-core.lukas-bownik.net';

async function readJson(response, message) {
  if (!response.ok) throw new Error(`${message} (${response.status})`);
  return response.json();
}

function csrfToken() {
  const match = document.cookie.match(/(?:^|; )RequestVerificationToken=([^;]*)/);
  return match ? decodeURIComponent(match[1]) : null;
}

export default {
  async buckets() {
    return readJson(await authFetch(`${baseUrl}/Api/v1/Storage/Buckets`, {
      credentials: 'include', headers: { Accept: 'application/json' }
    }), 'Failed to load storage buckets');
  },

  async categories(bucketId) {
    return readJson(await authFetch(`${baseUrl}/Api/v1/Storage/Categories/${encodeURIComponent(bucketId)}`, {
      credentials: 'include', headers: { Accept: 'application/json' }
    }), 'Failed to load storage categories');
  },

  async objects(bucketId, categoryId, {
    page = 1,
    pageSize = 10,
    search = '',
    tag = ''
  } = {}) {
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
      sort: 'name',
      tag: tag || '.*'
    });
    if (search) {
      params.set('search', search);
    }
    return readJson(await authFetch(
      `${baseUrl}/Api/v1/Storage/Objects/${encodeURIComponent(bucketId)}/${encodeURIComponent(categoryId)}?${params}`,
      { credentials: 'include', headers: { Accept: 'application/json' } }
    ), 'Failed to load storage objects');
  },

  async upload(bucketId, file, uploadPath = 'notes') {
    await authFetch(`${baseUrl}/Api/v1/Storage/Index`, { credentials: 'include' });
    const tokenResponse = await authFetch(
      `${baseUrl}/Identity/Gateway/Storage/Token/${encodeURIComponent(bucketId)}`,
      { method: 'POST', credentials: 'include', headers: { Accept: 'application/json' } }
    );
    const token = await readJson(tokenResponse, 'Failed to authorize upload');
    const formData = new FormData();
    formData.append('uploads', file, file.name);
    const response = await authFetch(`${baseUrl}/Api/v1/Storage/${encodeURIComponent(bucketId)}`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'X-Upload-Token': token.token,
        'X-Upload-Path': uploadPath,
        ...(csrfToken() ? { 'RequestVerificationToken': csrfToken() } : {})
      },
      body: formData
    });
    return readJson(response, 'Failed to upload file');
  }
};
