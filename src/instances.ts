/**
 * The instances saved on the TV: the "tabs" in the sidebar.
 *
 * Every instance the app connects to is saved here, so you can switch
 * between them with one press, and each keeps its own sign-in (see
 * api/auth.ts) and watch history (see history.ts). The current one is
 * Settings' `instanceUrl`.
 *
 * Stored in localStorage as one small JSON list, capped at MAX_INSTANCES.
 */
import type { ServerConfig } from './api/types';

const STORAGE_KEY = 'peertube.instances.v1';
/** Most instances that can be saved. */
export const MAX_INSTANCES = 12;

/** A saved instance. */
export interface SavedInstance {
  /** Base URL, e.g. "https://framatube.org". */
  url: string;
  /** The instance's name, e.g. "Framatube". */
  name: string;
  /** A small logo (absolute URL), when the instance has one. */
  avatar?: string;
  /** When it was added (ms since the epoch); the list keeps this order. */
  added: number;
}

let instances: SavedInstance[] = load();
const listeners: Array<() => void> = [];

function load(): SavedInstance[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed as SavedInstance[] : [];
  } catch (e) {
    return [];
  }
}

function save(): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(instances));
  } catch (e) {
    console.warn('could not save the instances', e);
  }
  for (const fn of listeners) fn();
}

/** Every saved instance, in the order they were added. */
export function savedInstances(): readonly SavedInstance[] {
  return instances;
}

/** True when the list is full. */
export function instancesFull(): boolean {
  return instances.length >= MAX_INSTANCES;
}

/** The smallest logo of the instance at least `width` wide. */
function logoOf(cfg: ServerConfig, width: number): string | undefined {
  const list = (cfg.instance.avatars || []).filter((a) => !!a.fileUrl).sort((a, b) => (a.width || 0) - (b.width || 0));
  const pick = list.filter((a) => (a.width || 0) >= width)[0] || list[list.length - 1];
  return pick ? pick.fileUrl : undefined;
}

/**
 * Saves an instance, or refreshes its name and logo when already saved.
 * When the list is full, the instance is still used but not saved.
 * @param url  its base URL
 * @param cfg  its configuration (for the name and logo)
 */
export function rememberInstance(url: string, cfg: ServerConfig): void {
  const entry: SavedInstance = {
    url, name: cfg.instance.name || url.replace(/^https?:\/\//, ''), avatar: logoOf(cfg, 96), added: Date.now(),
  };
  const existing = instances.filter((i) => i.url === url)[0];
  if (existing) {
    if (existing.name === entry.name && existing.avatar === entry.avatar) return;
    instances = instances.map((i) => (i.url === url ? Object.assign({}, i, { name: entry.name, avatar: entry.avatar }) : i));
  } else {
    if (instancesFull()) return;
    instances = instances.concat([entry]);
  }
  save();
}

/** Removes a saved instance. */
export function forgetInstance(url: string): void {
  instances = instances.filter((i) => i.url !== url);
  save();
}

/** Runs whenever the list changes. */
export function onInstancesChange(fn: () => void): void {
  listeners.push(fn);
}
