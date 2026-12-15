/**
 * JSON over HTTP, with timeouts and readable errors.
 *
 * PeerTube's API is public for everything this app reads and sends
 * `Access-Control-Allow-Origin: *`, so plain fetch() works from the TV.
 */

/** How long a request may take before it is given up. */
const TIMEOUT_MS = 20000;

/** An HTTP or network failure, with a message fit to show on screen. */
export class ApiError extends Error {
  /** HTTP status, or 0 for a network error or timeout. */
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

/** Query parameters; undefined and null values are left out. */
export type Query = Record<string, string | number | boolean | null | undefined>;

/** Appends query parameters to a URL. */
export function withQuery(url: string, query?: Query): string {
  if (!query) return url;
  const parts: string[] = [];
  for (const key of Object.keys(query)) {
    const v = query[key];
    if (v === undefined || v === null) continue;
    parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
  }
  if (!parts.length) return url;
  return `${url}${url.indexOf('?') >= 0 ? '&' : '?'}${parts.join('&')}`;
}

/** The `error` / `detail` text PeerTube puts in error responses, if any. */
function errorText(body: unknown): string {
  if (typeof body !== 'object' || body === null) return '';
  const b = body as { detail?: unknown; error?: unknown; title?: unknown };
  for (const v of [b.detail, b.error, b.title]) {
    if (typeof v === 'string' && v) return v;
  }
  return '';
}

/**
 * GETs a URL and parses the JSON answer.
 * @typeParam T  the expected shape (not validated: callers read it defensively)
 * @throws ApiError on HTTP errors, timeouts and network failures
 */
export function getJson<T>(url: string, query?: Query): Promise<T> {
  const full = withQuery(url, query);
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      settled = true;
      reject(new ApiError('The server took too long to answer.', 0));
    }, TIMEOUT_MS);
    fetch(full, { credentials: 'omit', headers: { Accept: 'application/json' } })
      .then(async (res) => {
        let body: unknown = null;
        try {
          body = await res.json();
        } catch (e) {
          body = null;
        }
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (!res.ok) {
          const detail = errorText(body);
          reject(new ApiError(detail || `The server answered with an error (HTTP ${res.status}).`, res.status));
          return;
        }
        if (body === null) {
          reject(new ApiError('The server did not answer with PeerTube data.', res.status));
          return;
        }
        resolve(body as T);
      })
      .catch(() => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new ApiError('Could not reach the server. Check the address and the TV’s network.', 0));
      });
  });
}

/** Turns anything thrown into a message for the screen. */
export function messageOf(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}
