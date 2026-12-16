/**
 * Channels the user follows, kept on the TV (following on PeerTube itself
 * needs an account, which the app doesn't sign in to yet).
 *
 * Stored in localStorage as one small JSON list, capped at MAX_CHANNELS.
 * Followed channels belong to the TV, not to an instance: they stay when the
 * instance is changed, and their videos are loaded from wherever they live.
 */
import type { ActorImage, ActorSummary } from './api/types';

const STORAGE_KEY = 'peertube.following.v1';
/** Most channels that can be followed. */
export const MAX_CHANNELS = 200;

/** A followed channel: enough to show its card and load its videos. */
export interface FollowedChannel {
  name: string;
  host: string;
  displayName: string;
  /** One small avatar, absolute URL (if the channel has one). */
  avatar?: ActorImage;
  /** When it was followed (ms since the epoch). */
  added: number;
}

let channels: FollowedChannel[] = load();
const listeners: Array<() => void> = [];

function load(): FollowedChannel[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed as FollowedChannel[] : [];
  } catch (e) {
    return [];
  }
}

function save(): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(channels));
  } catch (e) {
    console.warn('could not save followed channels', e);
  }
  for (const fn of listeners) fn();
}

/** The key of a channel across instances: "name@host". */
function keyOf(c: { name: string; host: string }): string {
  return `${c.name}@${c.host}`;
}

/** Every followed channel, most recently followed first. */
export function followedChannels(): readonly FollowedChannel[] {
  return channels;
}

/** True when the channel is followed. */
export function isFollowing(c: { name: string; host: string }): boolean {
  const key = keyOf(c);
  return channels.some((x) => keyOf(x) === key);
}

/**
 * The smallest avatar of a channel with an absolute URL, to keep the stored
 * list small.
 */
function smallAvatar(c: ActorSummary): ActorImage | undefined {
  const list = (c.avatars || []).filter((a) => !!a.fileUrl).sort((a, b) => (a.width || 0) - (b.width || 0));
  const pick = list.filter((a) => (a.width || 0) >= 96)[0] || list[list.length - 1];
  return pick ? { path: pick.path, fileUrl: pick.fileUrl, width: pick.width } : undefined;
}

/**
 * Follows a channel.
 * @returns false when the list is full
 */
export function follow(c: ActorSummary): boolean {
  if (isFollowing(c)) return true;
  if (channels.length >= MAX_CHANNELS) return false;
  const entry: FollowedChannel = {
    name: c.name, host: c.host, displayName: c.displayName || c.name, avatar: smallAvatar(c), added: Date.now(),
  };
  channels = [entry].concat(channels);
  save();
  return true;
}

/** Stops following a channel. */
export function unfollow(c: { name: string; host: string }): void {
  const key = keyOf(c);
  channels = channels.filter((x) => keyOf(x) !== key);
  save();
}

/** A followed channel as an actor, for cards and navigation. */
export function asActor(f: FollowedChannel): ActorSummary {
  return {
    id: 0,
    name: f.name,
    displayName: f.displayName,
    host: f.host,
    url: `https://${f.host}/video-channels/${f.name}`,
    avatars: f.avatar ? [f.avatar] : [],
  };
}

/** Runs whenever the list changes. */
export function onFollowingChange(fn: () => void): void {
  listeners.push(fn);
}
