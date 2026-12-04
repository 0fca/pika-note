const CHECK_INTERVAL_MS = 5 * 60 * 1000;
const FOCUS_THROTTLE_MS = 30 * 1000;
const ATTEMPT_KEY = 'pika-update-attempt';

export function consumeUpdateAttempt(browser) {
  const url = new URL(browser.location.href);
  let target = url.searchParams.get('_pikaUpdate');
  try {
    target = target || browser.sessionStorage.getItem(ATTEMPT_KEY);
    browser.sessionStorage.removeItem(ATTEMPT_KEY);
  } catch {
    // URL markers also work when session storage is disabled.
  }
  if (url.searchParams.has('_pikaUpdate') || url.searchParams.has('_pikaReload')) {
    url.searchParams.delete('_pikaUpdate');
    url.searchParams.delete('_pikaReload');
    browser.history.replaceState(browser.history.state, '', url.href);
  }
  return target;
}

export function createAppUpdateService({
  currentBuildId, onUpdate, browser = window, documentObject = document,
  fetcher = (...args) => fetch(...args), baseUrl = process.env.BASE_URL || '/'
}) {
  const base = new URL(baseUrl, browser.location.origin);
  const attemptedTarget = consumeUpdateAttempt(browser);
  let checking = false;
  let disposed = false;
  let lastCheck = -Infinity;
  let dismissedBuild = null;
  let latestBuild = null;
  let timer;
  let controller;

  async function getJson(file) {
    const url = new URL(file, base);
    url.searchParams.set('_', `${Date.now()}-${Math.random().toString(36).slice(2)}`);
    const response = await fetcher(url.href, {
      cache: 'no-store', credentials: 'same-origin', signal: controller.signal,
      headers: { 'Cache-Control': 'no-cache', 'Accept': 'application/json' }
    });
    if (!response.ok) throw new Error('Version check failed');
    return response.json();
  }

  async function check(force = false) {
    if (disposed || checking || (!force && Date.now() - lastCheck < FOCUS_THROTTLE_MS)) return;
    checking = true;
    lastCheck = Date.now();
    controller = new AbortController();
    const timeout = browser.setTimeout(() => controller.abort(), 10000);
    try {
      const pointer = await getJson('build-version.json');
      if (!/^build-version\.[a-f0-9]{20}\.json$/.test(pointer?.file)) return;
      const manifest = await getJson(pointer.file);
      if (typeof manifest?.buildId !== 'string' || !manifest.buildId || disposed) return;
      latestBuild = manifest.buildId;
      if (latestBuild === currentBuildId) {
        onUpdate(null);
      } else if (latestBuild !== dismissedBuild) {
        onUpdate({ buildId: latestBuild, manualRefresh: Boolean(attemptedTarget) });
      }
    } catch {
      // Offline or rolling deployments must not interrupt editing.
    } finally {
      browser.clearTimeout(timeout);
      checking = false;
    }
  }

  function onVisible() {
    if (documentObject.visibilityState === 'visible') check();
  }
  function start() {
    check(true);
    timer = browser.setInterval(() => {
      if (documentObject.visibilityState === 'visible') check();
    }, CHECK_INTERVAL_MS);
    browser.addEventListener('focus', onVisible);
    documentObject.addEventListener('visibilitychange', onVisible);
  }
  function defer() {
    dismissedBuild = latestBuild;
    onUpdate(null);
  }
  function update() {
    if (!latestBuild || latestBuild === currentBuildId) return;
    try { browser.sessionStorage.setItem(ATTEMPT_KEY, latestBuild); } catch { /* URL fallback */ }
    const destination = new URL('updating.html', base);
    destination.searchParams.set('return', browser.location.href);
    destination.searchParams.set('target', latestBuild);
    destination.searchParams.set('_', Date.now().toString(36));
    browser.location.assign(destination.href);
  }
  function stop() {
    disposed = true;
    controller?.abort();
    browser.clearInterval(timer);
    browser.removeEventListener('focus', onVisible);
    documentObject.removeEventListener('visibilitychange', onVisible);
  }
  return { start, stop, check, defer, update };
}
