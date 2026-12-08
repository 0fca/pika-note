import { authFetch } from './fetchClient.js';
import { i18n } from '../i18n/index.js';

const baseUrl = process.env.VUE_APP_API_BASE_URL || 'https://noteapi.lukas-bownik.net';
const statuses = new Set(['found', 'not_found', 'uncertain']);

export function askErrorKey(error) {
  return ({ 400: 'search.askInvalid', 401: 'search.askUnauthorized', 403: 'search.askForbidden',
    413: 'search.askInvalid', 429: 'search.askBusy', 503: 'search.askUnavailable',
    504: 'search.askTimeout' })[error?.status] || 'search.askFailed';
}

export default class NoteAskService {
  async ask(bucketId, question, signal) {
    const response = await authFetch(baseUrl + '/notes/ask', {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      signal,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json',
        'Accept-Language': i18n.global.locale.value === 'pl' ? 'pl' : 'en' },
      body: JSON.stringify({ bucketId, question: question.trim() })
    });
    if (!response.ok) throw Object.assign(new Error('Note search failed'), { status: response.status });
    const data = await response.json();
    if (!data || !statuses.has(data.status) || typeof data.answer !== 'string' ||
      !data.answer.trim() || data.answer.length > 600 || typeof data.retrievalComplete !== 'boolean' ||
      !Array.isArray(data.sources) || data.sources.length > 4 ||
      data.sources.some(source => !source || typeof source.title !== 'string' ||
        !source.title.trim() || source.title.length > 160) ||
      (data.status === 'found' && !data.sources.length) ||
      (data.status === 'not_found' && (!data.retrievalComplete || data.sources.length)))
      throw new Error('Invalid note search response');
    return { status: data.status, answer: data.answer, retrievalComplete: data.retrievalComplete,
      sources: [...new Set(data.sources.map(source => source.title))].map(title => ({ title })) };
  }
}
