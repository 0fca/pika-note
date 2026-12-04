import { authFetch } from '@/services/fetchClient';
import { t } from '@/i18n';

const baseUrl = process.env.VUE_APP_STORAGE_API_URL || 'https://api-core.lukas-bownik.net';

async function readJson(response, message) {
  if (!response.ok) {
    let detail = '';
    try {
      const body = await response.json();
      detail = body.detail || body.message || body.title || '';
    } catch {
      // Some gateways return an empty or non-JSON error response.
    }
    const error = new Error(`${detail || message} (${response.status})`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

export default {
  async buckets() {
    return readJson(await authFetch(`${baseUrl}/Api/v1/Storage/Buckets`, {
      credentials: 'include', headers: { Accept: 'application/json' }
    }), t('errors.storageBuckets'));
  },

  async categories(bucketId, signal) {
    return readJson(await authFetch(`${baseUrl}/Api/v1/Storage/Categories/${encodeURIComponent(bucketId)}`, {
      credentials: 'include', headers: { Accept: 'application/json' }, signal
    }), t('errors.storageCategories'));
  },

  async objects(bucketId, categoryId, {
    page = 1,
    pageSize = 10,
    search = '',
    tag = '',
    signal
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
      { credentials: 'include', headers: { Accept: 'application/json' }, signal }
    ), t('errors.storageObjects'));
  },

  async objectInfo(bucketId, categoryId, objectPath, signal) {
    return readJson(await authFetch(
      `${baseUrl}/Api/v1/Storage/ObjectInfo/${encodeURIComponent(bucketId)}/${encodeURIComponent(categoryId)}/${encodeURIComponent(objectPath)}`,
      { credentials: 'include', headers: { Accept: 'application/json' }, signal }
    ), t('errors.storageObject'));
  },

  async upload(bucketId, file, uploadPath = 'notes') {
    const { requestVerificationToken } = await readJson(await authFetch(
      `${baseUrl}/Identity/Gateway/Token`,
      { credentials: 'include', headers: { Accept: 'application/json' } }
    ), t('errors.prepareUpload'));
    if (!requestVerificationToken) throw new Error(t('errors.verificationToken'));
    const tokenResponse = await authFetch(
      `${baseUrl}/Identity/Gateway/Storage/Token/${encodeURIComponent(bucketId)}`,
      {
        method: 'POST',
        credentials: 'include',
        retryOnUnauthorized: false,
        headers: { Accept: 'application/json', RequestVerificationToken: requestVerificationToken }
      }
    );
    const token = await readJson(tokenResponse, t('errors.authorizeUpload'));
    if (!token.token) throw new Error(t('errors.authorizationToken'));
    const formData = new FormData();
    formData.append('uploads', file, file.name);
    const response = await authFetch(`${baseUrl}/Api/v1/Storage/${encodeURIComponent(bucketId)}`, {
      method: 'POST',
      credentials: 'include',
      retryOnUnauthorized: false,
      headers: {
        Accept: 'application/json',
        'X-Upload-Token': token.token,
        'X-Upload-Path': uploadPath,
        RequestVerificationToken: requestVerificationToken
      },
      body: formData
    });
    const uploaded = await readJson(response, t('errors.upload'));
    if (typeof uploaded?.targetPath !== 'string' || !uploaded.targetPath) {
      throw new Error(t('errors.uploadedFile'));
    }
    return {
      objectPath: uploaded.targetPath,
      displayName: file.name,
      size: file.size,
      lastModified: new Date(file.lastModified).toISOString()
    };
  }
};
