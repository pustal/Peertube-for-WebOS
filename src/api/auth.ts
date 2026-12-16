/**
 * Signing in to accounts on PeerTube instances.
 *
 * PeerTube uses OAuth 2 with the "password" grant: the app asks the instance
 * for its public client id (GET /oauth-clients/local), then exchanges the
 * username and password for an access token and a refresh token
 * (POST /users/token). Accounts with two-factor authentication are asked
 * for their code in a second step.
 *
 * Every saved instance (see instances.ts) has its own session, so switching
 * between them keeps you signed in to each. Only the tokens are kept (in
 * localStorage), never the password. An access token is refreshed by itself
 * when it expires; signing out revokes both.
 */
import {
  ApiError, getJson, request, type Query,
} from './client';
import { instanceUrl, setAuthProvider } from './peertube';

const STORAGE_KEY = 'peertube.sessions.v1';
/** Where 0.4 kept its single session; moved into the map on first start. */
const OLD_STORAGE_KEY = 'peertube.session.v1';
/** Refresh the access token this long before it expires. */
const REFRESH_MARGIN_MS = 60 * 1000;

/** A signed-in session on one instance. */
interface Session {
  /** The instance the tokens belong to (its base URL). */
  instance: string;
  username: string;
  accessToken: string;
  refreshToken: string;
  /** When the access token expires (ms since the epoch). */
  expiresAt: number;
}

/** What GET /users/me returns, the parts used. */
export interface Me {
  id: number;
  username: string;
  account: { id: number; name: string; displayName: string; host: string };
  /** "Watch later" and other built-in playlists. */
  specialPlaylists?: Array<{ id: number; name: string; type: number }>;
  /** Whether the instance records the user's watch history. */
  videosHistoryEnabled?: boolean;
  /** The user's channels (needed to create public playlists). */
  videoChannels?: Array<{ id: number; name: string; displayName: string }>;
}

/** The answer of POST /users/token. */
interface TokenResponse {
  access_token: string;
  refresh_token: string;
  /** Seconds. */
  expires_in: number;
}

/** Thrown by {@link signIn} when the account needs a two-factor code. */
export class TwoFactorRequired extends Error {
  constructor() {
    super('This account uses two-factor authentication. Enter the code from your authenticator app.');
    this.name = 'TwoFactorRequired';
  }
}

/** Sessions by instance base URL. */
let sessions: Record<string, Session> = load();
/** The signed-in user per instance, cached for the app's run. */
const users: Record<string, Me> = {};
/** Token refreshes in progress per instance. */
const refreshing: Record<string, Promise<void>> = {};
const listeners: Array<() => void> = [];

function load(): Record<string, Session> {
  const out: Record<string, Session> = {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object') Object.assign(out, parsed as Record<string, Session>);
    // Move a session saved by 0.4 into the map.
    const old = window.localStorage.getItem(OLD_STORAGE_KEY);
    if (old) {
      const s = JSON.parse(old) as Session;
      if (s && s.instance && !out[s.instance]) out[s.instance] = s;
      window.localStorage.removeItem(OLD_STORAGE_KEY);
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(out));
    }
  } catch (e) { /* no storage: signed out everywhere */ }
  return out;
}

function persist(): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
  } catch (e) {
    console.warn('could not save the sessions', e);
  }
  for (const fn of listeners) fn();
}

function setSession(instance: string, s: Session | null): void {
  const next: Record<string, Session> = Object.assign({}, sessions);
  if (s) next[instance] = s;
  else delete next[instance];
  sessions = next;
  delete users[instance];
  persist();
}

/** The session of an instance (default: the current one). */
function sessionOf(instance?: string): Session | null {
  return sessions[instance || instanceUrl()] || null;
}

/** True when signed in to an instance (default: the current one). */
export function isSignedIn(instance?: string): boolean {
  return !!sessionOf(instance);
}

/** The signed-in username on an instance, or '' when signed out. */
export function signedInAs(instance?: string): string {
  const s = sessionOf(instance);
  return s ? s.username : '';
}

/** Runs whenever the user signs in or out anywhere. */
export function onSessionChange(fn: () => void): void {
  listeners.push(fn);
}

/** The instance's OAuth client (public; the same for every app). */
function oauthClient(base: string): Promise<{ client_id: string; client_secret: string }> {
  return getJson<{ client_id: string; client_secret: string }>(`${base}/api/v1/oauth-clients/local`);
}

/** Stores the tokens of a successful sign-in or refresh. */
function storeTokens(base: string, username: string, t: TokenResponse): void {
  setSession(base, {
    instance: base,
    username,
    accessToken: t.access_token,
    refreshToken: t.refresh_token,
    expiresAt: Date.now() + Math.max(60, t.expires_in || 3600) * 1000,
  });
}

/**
 * Signs in to the current instance.
 * @param otp  the two-factor code, on the second try for such accounts
 * @throws TwoFactorRequired when a code is needed; Error with a message for the screen otherwise
 */
export async function signIn(username: string, password: string, otp?: string): Promise<Me> {
  const base = instanceUrl();
  const client = await oauthClient(base);
  let tokens: TokenResponse | null;
  try {
    tokens = await request<TokenResponse>('POST', `${base}/api/v1/users/token`, {
      form: {
        client_id: client.client_id,
        client_secret: client.client_secret,
        grant_type: 'password',
        response_type: 'code',
        username,
        password,
      },
      headers: otp ? { 'x-peertube-otp': otp } : undefined,
    });
  } catch (err: unknown) {
    if (err instanceof ApiError && err.code === 'missing_two_factor') throw new TwoFactorRequired();
    if (err instanceof ApiError && (err.code === 'invalid_grant' || err.status === 400)) {
      throw new Error(otp ? 'Wrong username, password or code.' : 'Wrong username or password.');
    }
    throw err;
  }
  if (!tokens || !tokens.access_token) throw new Error('The instance did not sign you in.');
  storeTokens(base, username, tokens);
  return currentUser();
}

/**
 * Signs out of an instance: revokes the tokens there (best effort) and
 * forgets them.
 * @param instance  the instance (default: the current one)
 */
export async function signOut(instance?: string): Promise<void> {
  const base = instance || instanceUrl();
  const s = sessionOf(base);
  setSession(base, null);
  if (!s) return;
  try {
    await request('POST', `${base}/api/v1/users/revoke-token`, { headers: { Authorization: `Bearer ${s.accessToken}` } });
  } catch (e) { /* the tokens are gone from the TV either way */ }
}

/** Gets a new access token with the refresh token; signs out when that fails. */
function refresh(base: string): Promise<void> {
  const pending = refreshing[base];
  if (pending) return pending;
  const s = sessionOf(base);
  if (!s) return Promise.reject(new Error('Not signed in.'));
  const job = oauthClient(base)
    .then((client) => request<TokenResponse>('POST', `${base}/api/v1/users/token`, {
      form: {
        client_id: client.client_id,
        client_secret: client.client_secret,
        grant_type: 'refresh_token',
        refresh_token: s.refreshToken,
      },
    }))
    .then((t) => {
      if (!t || !t.access_token) throw new Error('no token');
      storeTokens(base, s.username, t);
    }, (err: unknown) => {
      // A rejected refresh token means the session is over (e.g. revoked
      // on the website); a network error keeps it for another try.
      if (err instanceof ApiError && err.status >= 400 && err.status < 500) setSession(base, null);
      throw new Error('Your session has ended. Sign in again in Settings.');
    })
    .finally(() => {
      delete refreshing[base];
    });
  refreshing[base] = job;
  return job;
}

/**
 * The Authorization header for an instance, refreshing the token first when
 * it is (about to be) expired.
 * @returns null when signed out there
 */
async function authHeader(base: string): Promise<Record<string, string> | null> {
  const s = sessionOf(base);
  if (!s) return null;
  if (Date.now() > s.expiresAt - REFRESH_MARGIN_MS) await refresh(base);
  const fresh = sessionOf(base);
  return fresh ? { Authorization: `Bearer ${fresh.accessToken}` } : null;
}

// Public reads (video details) carry the token too when signed in, so the
// instance adds the user's own data (resume position) and shows private
// and unlisted videos. A failing refresh just leaves the request anonymous.
setAuthProvider((base) => authHeader(base).catch(() => null));

/**
 * Sends an authenticated request to the current instance's API, refreshing
 * the access token first when needed, and once more on a 401 answer.
 * @param path  API path, e.g. "/users/me"
 * @throws Error when signed out, or ApiError from the instance
 */
export async function authed<T>(method: string, path: string, opts?: { query?: Query; json?: unknown; multipart?: Record<string, string> }): Promise<T | null> {
  const base = instanceUrl();
  const send = async (): Promise<T | null> => {
    const headers = await authHeader(base);
    if (!headers) throw new Error('Not signed in.');
    return request<T>(method, `${base}/api/v1${path}`, {
      query: opts && opts.query, json: opts && opts.json, multipart: opts && opts.multipart, headers,
    });
  };
  try {
    return await send();
  } catch (err: unknown) {
    if (!(err instanceof ApiError) || err.status !== 401) throw err;
    await refresh(base);
    return send();
  }
}

/** Like {@link authed}, for answers that must have a body. */
export async function authedJson<T>(method: string, path: string, opts?: { query?: Query; json?: unknown; multipart?: Record<string, string> }): Promise<T> {
  const body = await authed<T>(method, path, opts);
  if (body === null) throw new ApiError('The server did not answer with PeerTube data.', 200);
  return body;
}

/** The signed-in user on the current instance (cached). */
export async function currentUser(): Promise<Me> {
  const base = instanceUrl();
  const cached = users[base];
  if (cached) return cached;
  const user = await authedJson<Me>('GET', '/users/me');
  users[base] = user;
  return user;
}
