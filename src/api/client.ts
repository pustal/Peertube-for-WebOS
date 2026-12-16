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
  /** PeerTube's machine-readable error code, when it sent one (e.g. "invalid_grant"). */
  readonly code: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code || '';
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

/** The `code` PeerTube puts in error responses, if any. */
function errorCode(body: unknown): string {
  if (typeof body !== 'object' || body === null) return '';
  const c = (body as { code?: unknown }).code;
  return typeof c === 'string' ? c : '';
}

/** Options of {@link request}. */
export interface RequestOptions {
  /** Query parameters added to the URL. */
  query?: Query;
  /** Extra headers (e.g. Authorization). */
  headers?: Record<string, string>;
  /** A body sent as JSON. */
  json?: unknown;
  /** A body sent as a form (application/x-www-form-urlencoded). */
  form?: Record<string, string>;
  /** A body sent as multipart/form-data (what PeerTube wants for uploads and playlists). */
  multipart?: Record<string, string>;
}

/**
 * Sends a request and parses the JSON answer. An empty answer (e.g. HTTP
 * 204 after a POST) resolves with null.
 * @typeParam T  the expected shape (not validated: callers read it defensively)
 * @throws ApiError on HTTP errors, timeouts and network failures
 */
export function request<T>(method: string, url: string, opts?: RequestOptions): Promise<T | null> {
  const o = opts || {};
  const full = withQuery(url, o.query);
  const headers: Record<string, string> = Object.assign({ Accept: 'application/json' }, o.headers || {});
  let body: string | FormData | undefined;
  if (o.multipart) {
    // The browser sets the multipart Content-Type with its boundary.
    const data = new FormData();
    for (const key of Object.keys(o.multipart)) data.append(key, o.multipart[key]);
    body = data;
  } else if (o.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(o.json);
  } else if (o.form) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    const form = o.form;
    body = Object.keys(form).map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(form[k])}`).join('&');
  }
  return new Promise<T | null>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      settled = true;
      reject(new ApiError('The server took too long to answer.', 0));
    }, TIMEOUT_MS);
    fetch(full, {
      method, headers, body, credentials: 'omit',
    })
      .then(async (res) => {
        const text = await res.text();
        let parsed: unknown = null;
        let isJson = true;
        try {
          parsed = text ? JSON.parse(text) : null;
        } catch (e) {
          isJson = false;
        }
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (!res.ok) {
          reject(new ApiError(errorText(parsed) || `The server answered with an error (HTTP ${res.status}).`, res.status, errorCode(parsed)));
          return;
        }
        if (!isJson) {
          reject(new ApiError('The server did not answer with PeerTube data.', res.status));
          return;
        }
        resolve(parsed as T | null);
      })
      .catch(() => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new ApiError('Could not reach the server. Check the address and the TV’s network.', 0));
      });
  });
}

/**
 * GETs a URL and parses the JSON answer.
 * @typeParam T  the expected shape (not validated: callers read it defensively)
 * @throws ApiError on HTTP errors, timeouts, network failures and empty answers
 */
export function getJson<T>(url: string, query?: Query, headers?: Record<string, string>): Promise<T> {
  return request<T>('GET', url, { query, headers }).then((body) => {
    if (body === null) throw new ApiError('The server did not answer with PeerTube data.', 200);
    return body;
  });
}

/** Turns anything thrown into a message for the screen. */
export function messageOf(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}
