import { t } from '../i18n/index.js';

function wait(delay, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException(t('errors.downloadCancelled'), 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      resolve();
    }, delay);
    function abort() {
      clearTimeout(timer);
      reject(new DOMException(t('errors.downloadCancelled'), 'AbortError'));
    }
    signal?.addEventListener('abort', abort, { once: true });
  });
}

export async function prepareBufferedAttachment(resolveActions, fetchUrl, signal, options = {}) {
  const deadline = Date.now() + (options.timeoutMs ?? 120000);
  const interval = options.intervalMs ?? 3000;
  for (let attempt = 0; attempt < 2; attempt++) {
    const actions = await resolveActions(signal);
    if (!actions.statusUrl || !actions.downloadUrl) throw new Error(t('errors.invalidDownload'));
    const downloadUrl = actions.downloadUrl;
    while (Date.now() < deadline) {
      const response = await fetchUrl(actions.statusUrl, {
        credentials: 'include', headers: { Accept: 'application/json' }, signal
      });
      if (response.status === 404) break;
      if (response.status === 429) {
        await wait(Math.min(options.rateLimitDelayMs ?? 5000, Math.max(0, deadline - Date.now())), signal);
        continue;
      }
      if (!response.ok) throw new Error(t('errors.attachmentStatus', { status: response.status }));
      const state = await response.json();
      if (state.status === 'failed') throw new Error(t('errors.buffering'));
      if (state.ready) {
        const probe = await fetchUrl(downloadUrl, {
          credentials: 'include', headers: { Range: 'bytes=0-0' }, signal
        });
        if (probe.body) await probe.body.cancel();
        if (probe.status === 404 || probe.status === 409) break;
        if (!probe.ok) throw new Error(t('errors.download', { status: probe.status }));
        return downloadUrl;
      }
      if (state.status !== 'pending' && state.status !== 'ready')
        throw new Error(t('errors.invalidBuffering'));
      await wait(interval, signal);
    }
    if (Date.now() >= deadline) throw new Error(t('attachments.timeout'));
  }
  throw new Error(t('errors.expiredAttachment'));
}
