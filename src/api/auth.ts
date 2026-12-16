/**
 * Signing in to an account on the current instance.
 *
 * PeerTube uses OAuth 2 with the "password" grant: the app asks the instance
 * for its public client id (GET /oauth-clients/local), then exchanges the
 * username and password for an access token and a refresh token
 * (POST /users/token). Accounts with two-factor authentication are asked
 * for their code in a second step.
 *
 * Only the tokens are kept (in localStorage), never the password. The access
 * token is refreshed by itself when it expires; signing out revokes both.
 * A session belongs to one instance: after changing instance the app is
 * signed out of the old one.
 */
import {
  ApiError, getJson, request, type Query,
} from './client';
import { instanceUrl } from './peertube';
import { onSettingsChange } from '../settings';

const STORAGE_KEY = 'peertube.session.v1';
/** Refresh the access token this long before it expires. */
const REFRESH_MARGIN_MS = 60 * 1000;

/** A signed-in session. */
interface Session {
  /** The instance the tokens belong to. */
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

let session: Session | null = load();
let me: Me | null = null;
let refreshing: Promise<void> | null = null;
const listeners: Array<() => void> = [];

function load(): Session | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed as Session : null;
  } catch (e) {
    return null;
  }
}

function save(next: Session | null): void {
  session = next;
  try {
    if (next) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch (e) {
    console.warn('could not save the session', e);
  }
  for (const fn of listeners) fn();
}

// Changing instance ends the session with the old one (its tokens are
// useless elsewhere). They are dropped rather than revoked: the old
// instance may be unreachable.
onSettingsChange((next, prev) => {
  if (next.instanceUrl !== prev.instanceUrl && session && session.instance !== next.instanceUrl) {
    me = null;
    save(null);
  }
});

/** True when signed in to the current instance. */
export function isSignedIn(): boolean {
  return !!session && session.instance === instanceUrl();
}

/** The signed-in username, or '' when signed out. */
export function signedInAs(): string {
  return isSignedIn() && session ? session.username : '';
}

/** Runs whenever the user signs in or out. */
export function onSessionChange(fn: () => void): void {
  listeners.push(fn);
}

/** The instance's OAuth client (public; the same for every app). */
function oauthClient(base: string): Promise<{ client_id: string; client_secret: string }> {
  return getJson<{ client_id: string; client_secret: string }>(`${base}/api/v1/oauth-clients/local`);
}

/** Stores the tokens of a successful sign-in or refresh. */
function storeTokens(base: string, username: string, t: TokenResponse): void {
  save({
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
  me = null;
  return currentUser();
}

/** Signs out: revokes the tokens on the instance (best effort) and forgets them. */
export async function signOut(): Promise<void> {
  const s = session;
  me = null;
  save(null);
  if (!s) return;
  try {
    await request('POST', `${s.instance}/api/v1/users/revoke-token`, { headers: { Authorization: `Bearer ${s.accessToken}` } });
  } catch (e) { /* the tokens are gone from the TV either way */ }
}

/** Gets a new access token with the refresh token; signs out when that fails. */
function refresh(): Promise<void> {
  if (refreshing) return refreshing;
  const s = session;
  if (!s) return Promise.reject(new Error('Not signed in.'));
  refreshing = oauthClient(s.instance)
    .then((client) => request<TokenResponse>('POST', `${s.instance}/api/v1/users/token`, {
      form: {
        client_id: client.client_id,
        client_secret: client.client_secret,
        grant_type: 'refresh_token',
        refresh_token: s.refreshToken,
      },
    }))
    .then((t) => {
      if (!t || !t.access_token) throw new Error('no token');
      storeTokens(s.instance, s.username, t);
    }, (err: unknown) => {
      // A rejected refresh token means the session is over (e.g. revoked
      // on the website); a network error keeps it for another try.
      if (err instanceof ApiError && err.status >= 400 && err.status < 500) save(null);
      throw new Error('Your session has ended. Sign in again in Settings.');
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/**
 * Sends an authenticated request to the current instance's API, refreshing
 * the access token first when it is (about to be) expired, and once more
 * on a 401 answer.
 * @param path  API path, e.g. "/users/me"
 * @throws Error when signed out, or ApiError from the instance
 */
export async function authed<T>(method: string, path: string, opts?: { query?: Query; json?: unknown }): Promise<T | null> {
  if (!isSignedIn() || !session) throw new Error('Not signed in.');
  if (Date.now() > session.expiresAt - REFRESH_MARGIN_MS) await refresh();
  const send = (): Promise<T | null> => {
    const s = session;
    if (!s) return Promise.reject(new Error('Not signed in.'));
    return request<T>(method, `${s.instance}/api/v1${path}`, {
      query: opts && opts.query, json: opts && opts.json, headers: { Authorization: `Bearer ${s.accessToken}` },
    });
  };
  try {
    return await send();
  } catch (err: unknown) {
    if (!(err instanceof ApiError) || err.status !== 401) throw err;
    await refresh();
    return send();
  }
}

/** Like {@link authed}, for answers that must have a body. */
export async function authedJson<T>(method: string, path: string, opts?: { query?: Query; json?: unknown }): Promise<T> {
  const body = await authed<T>(method, path, opts);
  if (body === null) throw new ApiError('The server did not answer with PeerTube data.', 200);
  return body;
}

/** The signed-in user (cached for the session). */
export async function currentUser(): Promise<Me> {
  if (me) return me;
  me = await authedJson<Me>('GET', '/users/me');
  return me;
}
