export class RequestTimeoutError extends Error {
  constructor(message = "The request timed out. Please try again.") {
    super(message);
    this.name = "RequestTimeoutError";
  }
}

export class OfflineNetworkError extends Error {
  constructor(message = "You appear to be offline. Please check your connection.") {
    super(message);
    this.name = "OfflineNetworkError";
  }
}

export async function readResponseJson<T = Record<string, unknown>>(
  res: Response,
): Promise<T | null> {
  const text = await res.text().catch(() => "");
  if (!text.trim()) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export async function fetchWithResilience(
  input: RequestInfo | URL,
  init: RequestInit = {},
  options?: {
    timeoutMs?: number;
    retries?: number;
    retryDelayMs?: number;
  },
): Promise<Response> {
  const method = (init.method || "GET").toUpperCase();
  const isSafeRetryMethod = method === "GET" || method === "HEAD";
  const maxRetries = isSafeRetryMethod ? (options?.retries ?? 2) : 0;
  const timeoutMs = options?.timeoutMs ?? 12_000;
  const baseDelayMs = options?.retryDelayMs ?? 300;

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new OfflineNetworkError();
  }

  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (init.signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    const timeoutController = new AbortController();
    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      timeoutController.abort();
    }, timeoutMs);

    const onCallerAbort = () => timeoutController.abort();
    init.signal?.addEventListener("abort", onCallerAbort, { once: true });

    try {
      const res = await fetch(input, {
        ...init,
        signal: timeoutController.signal,
      });
      if (isSafeRetryMethod && attempt < maxRetries && [502, 503, 504].includes(res.status)) {
        const jitter = Math.floor(Math.random() * 120);
        await new Promise((r) => setTimeout(r, baseDelayMs * (attempt + 1) + jitter));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (init.signal?.aborted) {
        throw err;
      }
      if (attempt < maxRetries && isSafeRetryMethod) {
        const jitter = Math.floor(Math.random() * 120);
        await new Promise((r) => setTimeout(r, baseDelayMs * (attempt + 1) + jitter));
        continue;
      }
      if (timedOut) {
        throw new RequestTimeoutError();
      }
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        throw new OfflineNetworkError();
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
      init.signal?.removeEventListener("abort", onCallerAbort);
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error("Network request failed.");
}
