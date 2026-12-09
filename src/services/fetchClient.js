const apiBaseUrl = process.env.VUE_APP_API_BASE_URL || 'https://noteapi.lukas-bownik.net'

let refreshTokenInvalid = false
let refreshPromise = null
const MAX_REQUEST_ATTEMPTS = 3
const BASE_RETRY_DELAY_MS = 750
const refreshableStatuses = new Set([401])
const retryableStatuses = new Set([400, 401, 403, 422, 500, 502])
const USER_ACTIVITY_EVENT_NAME = 'pika-note:activity'

function notifyUserActivity(source) {
  if (typeof window === 'undefined') {
    return
  }

  window.dispatchEvent(new CustomEvent(USER_ACTIVITY_EVENT_NAME, {
    detail: { source }
  }))
}

function abortIfNeeded(signal) {
  if (signal?.aborted) throw new DOMException('Request cancelled', 'AbortError')
}

function waitWithSignal(promise, signal) {
  if (!signal) return promise
  abortIfNeeded(signal)
  return new Promise((resolve, reject) => {
    const abort = () => { cleanup(); reject(new DOMException('Request cancelled', 'AbortError')) }
    const cleanup = () => signal.removeEventListener('abort', abort)
    signal.addEventListener('abort', abort, { once: true })
    promise.then(value => { cleanup(); resolve(value) }, error => { cleanup(); reject(error) })
  })
}

function waitForRetry(attempt) {
  const delayMs = BASE_RETRY_DELAY_MS * Math.pow(2, attempt - 1)
  return new Promise(resolve => setTimeout(resolve, delayMs))
}

async function tryRefreshToken() {
  if (refreshTokenInvalid) return false
  if (refreshPromise) return refreshPromise

  refreshPromise = (async () => {
    try {
      notifyUserActivity('request')
      const response = await fetch(`${apiBaseUrl}/Security/Refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { Accept: 'application/json' },
      })

      if (response.status === 401) {
        refreshTokenInvalid = true
        return false
      }

      return response.ok
    } catch {
      return false
    } finally {
      refreshPromise = null
    }
  })()

  return refreshPromise
}

export async function authFetch(input, init) {
  const retryOnAnyFailure = init?.retryOnAnyFailure === true
  const retryOnUnauthorized = init?.retryOnUnauthorized !== false
  const requestInit = { ...(init || {}) }
  const method = (requestInit.method || 'GET').toUpperCase()
  const canRetryRequest = method === 'GET' || method === 'HEAD'

  delete requestInit.retryOnAnyFailure
  delete requestInit.retryOnUnauthorized

  for (let attempt = 1; attempt <= MAX_REQUEST_ATTEMPTS; attempt++) {
    try {
      abortIfNeeded(requestInit.signal)
      notifyUserActivity('request')
      const response = await fetch(input, requestInit)
      abortIfNeeded(requestInit.signal)
      const canRetry = attempt < MAX_REQUEST_ATTEMPTS

      if (response.ok) {
        return response
      }

      if (refreshableStatuses.has(response.status) && canRetry) {
        const refreshed = await waitWithSignal(tryRefreshToken(), requestInit.signal)
        abortIfNeeded(requestInit.signal)
        if (refreshed) {
          if (!retryOnUnauthorized) return response
          await waitWithSignal(waitForRetry(attempt), requestInit.signal)
          continue
        }
        return response
      } else if (canRetryRequest && (retryOnAnyFailure || retryableStatuses.has(response.status)) && canRetry) {
        await waitWithSignal(waitForRetry(attempt), requestInit.signal)
      }

      return response
    } catch (error) {
      if (error.name === 'AbortError' || !canRetryRequest || attempt === MAX_REQUEST_ATTEMPTS) {
        throw error
      }
      await waitWithSignal(waitForRetry(attempt), requestInit.signal)
    }
  }
}
