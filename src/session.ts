/**
 * The connection to the chosen PeerTube instance: checking an address,
 * remembering it, and the instance's details for the rest of the app.
 */
import { getConfig, normalizeInstanceUrl } from './api/peertube';
import type { ServerConfig } from './api/types';
import { getSettings, updateSettings } from './settings';
import { rememberInstance } from './instances';

/** The instance's configuration, once connected. */
let config: ServerConfig | null = null;
const listeners: Array<(config: ServerConfig) => void> = [];

/** The current instance's configuration (null before connecting). */
export function getServerConfig(): ServerConfig | null {
  return config;
}

/** Runs whenever the app connects to an instance. */
export function onConnected(fn: (config: ServerConfig) => void): void {
  listeners.push(fn);
}

/** The PeerTube major version of the instance, e.g. 7 (0 when unknown). */
export function serverMajorVersion(): number {
  const v = config ? parseInt(config.serverVersion, 10) : 0;
  return isNaN(v) ? 0 : v;
}

/**
 * Checks an address and, when it is a PeerTube instance, makes it the
 * current one.
 * @param input  the address as typed (e.g. "framatube.org")
 * @returns the instance's configuration
 * @throws Error with a message for the screen when it isn't usable
 */
export async function connectTo(input: string): Promise<ServerConfig> {
  const url = normalizeInstanceUrl(input);
  let cfg: ServerConfig;
  try {
    cfg = await getConfig(url);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`${url.replace(/^https?:\/\//, '')} didn't answer as a PeerTube instance. ${msg}`);
  }
  if (!cfg || typeof cfg.serverVersion !== 'string' || !cfg.instance) {
    throw new Error(`${url.replace(/^https?:\/\//, '')} is not a PeerTube instance.`);
  }
  updateSettings({ instanceUrl: url });
  rememberInstance(url, cfg);
  config = cfg;
  for (const fn of listeners) fn(cfg);
  return cfg;
}

/**
 * Reconnects to the saved instance at start-up.
 * @throws Error when no instance is saved or it can't be reached
 */
export function resume(): Promise<ServerConfig> {
  const url = getSettings().instanceUrl;
  if (!url) return Promise.reject(new Error('not configured'));
  return connectTo(url);
}
