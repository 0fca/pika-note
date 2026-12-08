const baseUrl = process.env.VUE_APP_API_BASE_URL || 'https://noteapi.lukas-bownik.net';
const DEFAULT_COOLDOWN_MS = 60000;

// Deliberately use cookie fetch without authFetch's user-activity events or
// automatic credential refresh: maintenance must not keep an idle editor alive.
export function createNoteIndexSync({ fetcher = (...args) => fetch(...args),
  schedule = (callback, delay) => setTimeout(callback, delay),
  cancel = timer => clearTimeout(timer),
  visible = () => typeof document === 'undefined' || document.visibilityState === 'visible'
} = {}) {
  let bucket = null, generation = 0, timer = null, controller = null;
  let failures = 0;
  function stop() {
    generation++;
    bucket = null;
    if (timer !== null) cancel(timer);
    timer = null;
    controller?.abort();
    controller = null;
    failures = 0;
  }
  function start(bucketId) {
    if (!bucketId || bucketId === bucket) return;
    stop();
    bucket = bucketId;
    const run = generation;
    function later(delay) {
      if (run !== generation) return;
      timer = schedule(() => { timer = null; void step(); }, delay);
    }
    async function step() {
      if (run !== generation) return;
      if (!visible()) { later(DEFAULT_COOLDOWN_MS); return; }
      const request = new AbortController();
      controller = request;
      // Bound the client request independently of the server deadline.
      const timeout = schedule(() => request.abort(), 35000);
      try {
        const response = await fetcher(baseUrl + '/notes/index/sync', {
          method: 'POST', credentials: 'include', cache: 'no-store', signal: request.signal,
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify({ bucketId })
        });
        if (run !== generation) return;
        if ([400, 401, 403, 404, 405, 413].includes(response.status)) return;
        if (!response.ok) throw new Error('Index synchronization unavailable');
        const result = await response.json();
        if (run !== generation) return;
        if (!result || !['disabled', 'excluded', 'busy', 'progress', 'complete'].includes(result.status) ||
            typeof result.more !== 'boolean') return;
        failures = 0;
        const seconds = Number.isSafeInteger(result.retryAfterSeconds)
          ? Math.min(3600, Math.max(5, result.retryAfterSeconds)) : 60;
        if (result.more && ['busy', 'progress'].includes(result.status)) later(seconds * 1000);
      } catch {
        if (run !== generation) return;
        if (++failures <= 3) later(DEFAULT_COOLDOWN_MS * failures);
        // After repeated failures, an authorized bucket re-entry starts a new sweep.
      } finally {
        cancel(timeout);
        if (controller === request) controller = null;
      }
    }
    // Never block the notes list or start a request synchronously during rendering.
    later(0);
  }
  return { start, stop };
}
