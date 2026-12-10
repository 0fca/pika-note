import UnauthorizedException from "../components/exceptions/UnauthorizedException";
import { authFetch } from "@/services/fetchClient";
import { clearStaleNoteCache } from '@/services/noteCacheService';
import { t } from '@/i18n';

export default class NoteService {
    constructor() {
        this.baseUrl = process.env.VUE_APP_API_BASE_URL || "https://noteapi.lukas-bownik.net";
    }

    async readData(url = '', method = 'GET') {
        url = this.baseUrl + url;
        const response = await authFetch(url, {
                method: method,
                headers: {
                    'Origin': this.baseUrl,
                },
                credentials: 'include',
                cache: 'no-store'
            });

        if (response.ok) {
            return response.json();
        }

        if (response.status === 401 || response.status === 403) {
            throw new UnauthorizedException();
        }

        throw new Error(t('errors.request'));
    }

    async getNote(id) {
        clearStaleNoteCache();
        const url = `/notes/${id}`;
        const rawJson = await this.readData(url);
        return rawJson.payload;
    }

    async saveNote(id, name, content, rawContent, noteType = 'note', indexingEnabled = true) {
        const url = `${this.baseUrl}/notes/${id}`;
        return await authFetch(url, {
            method: 'PUT',
            headers: {
                'Origin': this.baseUrl,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                "name": name,
                "content": content,
                "type": noteType,
                "indexingEnabled": indexingEnabled
            }),
            credentials: 'include'
        });
    }

    async addNote(bucketId, name, content, rawContent, noteType = 'note', indexingEnabled = true) {
        const url = `${this.baseUrl}/notes?bucketId=${bucketId}`;
        return await authFetch(url, {
            method: 'POST',
            headers: {
                'Origin': this.baseUrl,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                "name": name,
                "content": content,
                "type": noteType,
                "indexingEnabled": indexingEnabled
            }),
            credentials: 'include'
        });
    }

    async removeNote(id) {
        const url = `${this.baseUrl}/notes/${id}`;
        return await authFetch(url, {
            method: 'DELETE',
            headers: {
                'Origin': this.baseUrl,
                'Content-Type': 'application/json'
            },
            credentials: 'include'
        });
    }

    async searchNotes(bucketId, query, maxResults = 20) {
        const params = new URLSearchParams({ bucketId, query, maxResults: maxResults.toString() });
        const url = `/notes/search?${params}`;
        const rawJson = await this.readData(url);
        return rawJson.payload;
    }

    async getBuckets() {
        const url = `${this.baseUrl}/notes/buckets`;
        const response = await authFetch(url, {
            method: 'GET',
            headers: {
                'Origin': this.baseUrl,
                'Content-Type': 'application/json'
            },
            'credentials': 'include',
            // Buckets are required for the main workspace, so re-request on any failed response.
            retryOnAnyFailure: true
        });
        if (!response.ok) {
            if (response.status === 401 || response.status === 403) {
                throw new UnauthorizedException();
            }
            if (response.status === 500) {
                throw new Error(t('errors.buckets'));
            }
            throw new Error(t('errors.request'));
        }
        return response;
    }
}
