import { t } from '../i18n/index.js';

function aborted() {
  const error = new Error(t('errors.lookupCancelled'));
  error.name = 'AbortError';
  return error;
}

function checkSignal(signal) {
  if (signal?.aborted) throw aborted();
}

function invalidResponse() {
  return new Error(t('errors.invalidCategory'));
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function lookup(storage, bucketId, options, run) {
  const { signal, maxRequests = 60, timeoutMs = 15000 } = options;
  checkSignal(signal);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.addEventListener('abort', cancel, { once: true });
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  let remaining = maxRequests;
  const request = async action => {
    checkSignal(controller.signal);
    if (remaining-- <= 0) {
      const error = new Error(t('errors.lookupLimit'));
      error.name = 'LookupLimitError';
      throw error;
    }
    let cancelRequest;
    const cancellation = new Promise((resolve, reject) => {
      cancelRequest = () => reject(aborted());
      controller.signal.addEventListener('abort', cancelRequest, { once: true });
    });
    let result;
    try {
      result = await Promise.race([action(controller.signal), cancellation]);
    } finally {
      controller.signal.removeEventListener('abort', cancelRequest);
    }
    checkSignal(controller.signal);
    return result;
  };
  try {
    const categories = await request(signal => storage.categories(bucketId, signal));
    if (!Array.isArray(categories) || categories.some(category => !category?.id || typeof category.id !== 'string')) {
      throw invalidResponse();
    }
    const sorted = [...new Map(categories.map(category => [category.id, category])).values()]
      .sort((a, b) => a.id.localeCompare(b.id));
    return await run(sorted, request);
  } catch (error) {
    checkSignal(signal);
    if (timedOut || error.name === 'LookupLimitError') return { status: 'incomplete' };
    throw error;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', cancel);
  }
}

async function* objects(storage, bucketId, categoryId, request, tag = '.*') {
  for (let page = 1; ; page++) {
    const result = await request(signal => storage.objects(bucketId, categoryId, {
      page, pageSize: 100, tag, signal
    }));
    if (!Array.isArray(result?.objects) || typeof result.pagination?.hasNextPage !== 'boolean'
      || result.objects.some(object => !object?.fullName || typeof object.humanName !== 'string')) {
      throw invalidResponse();
    }
    yield* result.objects;
    if (!result.pagination.hasNextPage) return;
    if (!result.objects.length) throw invalidResponse();
  }
}

async function info(storage, bucketId, categoryId, objectPath, request) {
  try {
    const result = await request(signal => storage.objectInfo(bucketId, categoryId, objectPath, signal));
    if (typeof result?.name !== 'string' || !result.name) throw invalidResponse();
    return result;
  } catch (error) {
    if (error.status === 404) return null;
    throw error;
  }
}

export async function resolveUploadedAttachment(storage, bucketId, receipt, options = {}) {
  return lookup(storage, bucketId, options, async (categories, request) => {
    if (!categories.length) return { status: 'pending' };
    const target = await info(storage, bucketId, categories[0].id, receipt.objectPath, request);
    if (!target) return { status: 'pending' };
    // Tags match canonical object paths before the API protects their listing references.
    const tag = `^${escapeRegex(target.name)}$`;
    const preferred = options.preferredCategoryId;
    const ordered = [...categories].sort((a, b) => Number(b.id === preferred) - Number(a.id === preferred));
    for (const category of ordered) {
      for await (const object of objects(storage, bucketId, category.id, request, tag)) {
        if ((object.size != null && target.size != null && object.size !== target.size)
          || (object.lastModified && target.lastModified
            && Date.parse(object.lastModified) !== Date.parse(target.lastModified))) continue;
        const candidate = await info(storage, bucketId, category.id, object.fullName, request);
        if (candidate?.name !== target.name) continue;
        if ((target.etag && candidate.etag && target.etag !== candidate.etag)
          || (target.size != null && candidate.size != null && target.size !== candidate.size)) {
          return { status: 'pending' };
        }
        return {
          status: 'found',
          attachment: {
            categoryId: category.id,
            objectPath: object.fullName,
            displayName: object.humanName,
            size: candidate.size ?? receipt.size,
            lastModified: candidate.lastModified ?? receipt.lastModified
          }
        };
      }
    }
    return { status: 'pending' };
  });
}

function matchesMetadata(object, attachment) {
  if (object.humanName !== attachment.displayName) return false;
  if (attachment.size != null && object.size != null && attachment.size !== object.size) return false;
  if (attachment.lastModified && object.lastModified
    && Date.parse(attachment.lastModified) !== Date.parse(object.lastModified)) return false;
  return true;
}

export async function resolveAttachmentNavigation(storage, bucketId, attachment, options = {}) {
  return lookup(storage, bucketId, options, async (categories, request) => {
    if (categories.some(category => category.id === attachment.categoryId)) {
      return { status: 'valid', categoryId: attachment.categoryId };
    }
    const matches = new Map();
    let stale = false;
    for (const category of categories) {
      for await (const object of objects(storage, bucketId, category.id, request)) {
        if (!matchesMetadata(object, attachment)) continue;
        const candidate = await info(storage, bucketId, category.id, object.fullName, request);
        if (!candidate) {
          stale = true;
          continue;
        }
        if (attachment.size != null && candidate.size != null && attachment.size !== candidate.size) continue;
        if (attachment.lastModified && candidate.lastModified
          && Date.parse(attachment.lastModified) !== Date.parse(candidate.lastModified)) continue;
        if (!matches.has(candidate.name)) matches.set(candidate.name, { category, object, info: candidate });
        if (matches.size > 1) return { status: 'ambiguous' };
      }
    }
    if (stale) return { status: 'incomplete' };
    if (!matches.size) return { status: 'pending' };
    return { status: 'candidate', candidate: [...matches.values()][0] };
  });
}

export function waitForIndexing(delayMs, signal) {
  checkSignal(signal);
  return new Promise((resolve, reject) => {
    const cancel = () => {
      clearTimeout(timer);
      reject(aborted());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', cancel);
      resolve();
    }, delayMs);
    signal?.addEventListener('abort', cancel, { once: true });
  });
}

export async function waitForIndexedAttachment(storage, bucketId, receipt, {
  signal, attempts = 5, wait = waitForIndexing, ...options
} = {}) {
  let result = { status: 'pending' };
  for (let attempt = 0; attempt < attempts; attempt++) {
    checkSignal(signal);
    result = await resolveUploadedAttachment(storage, bucketId, receipt, { ...options, signal });
    if (result.status !== 'pending') return result;
    if (attempt + 1 < attempts) await wait(Math.min(1000 * (2 ** attempt), 8000), signal);
  }
  return result;
}
