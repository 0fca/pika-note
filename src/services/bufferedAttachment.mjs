function wait(delay, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Download cancelled', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      resolve();
    }, delay);
    function abort() {
      clearTimeout(timer);
      reject(new DOMException('Download cancelled', 'AbortError'));
    }
    signal?.addEventListener('abort', abort, { once: true });
  });
}

export async function prepareBufferedAttachment(resolveActions, fetchUrl, signal, options = {}) {
  const deadline = Date.now() + (options.timeoutMs ?? 120000);
  const interval = options.intervalMs ?? 3000;
  for (let attempt = 0; attempt < 2; attempt++) {
    const actions = await resolveActions(signal);
    if (!actions.statusUrl || !actions.downloadUrl) throw new Error('Invalid attachment download response');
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
      if (!response.ok) throw new Error(`Failed to check attachment status (${response.status})`);
      const state = await response.json();
      if (state.status === 'failed') throw new Error('Attachment buffering failed');
      if (state.ready) {
        const probe = await fetchUrl(downloadUrl, {
          credentials: 'include', headers: { Range: 'bytes=0-0' }, signal
        });
        if (probe.body) await probe.body.cancel();
        if (probe.status === 404 || probe.status === 409) break;
        if (!probe.ok) throw new Error(`Failed to download attachment (${probe.status})`);
        return downloadUrl;
      }
      if (state.status !== 'pending' && state.status !== 'ready')
        throw new Error('Invalid attachment buffering status');
      await wait(interval, signal);
    }
    if (Date.now() >= deadline) throw new Error('Attachment download timed out');
  }
  throw new Error('The buffered attachment expired. Please try again.');
}
