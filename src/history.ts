/**
 * Watch progress, kept on the TV only (PeerTube's own history needs an
 * account, which this version doesn't sign in to).
 *
 * Stored in localStorage as one small JSON list, capped at MAX_ENTRIES, so it
 * can never grow beyond a few tens of KB. Each entry keeps just enough of
 * the video to draw its card in "Continue watching".
 */
import type { ActorSummary, Video } from './api/types';
import { getSettings } from './settings';

const STORAGE_KEY = 'peertube.history.v1';
/** Most entries kept; the oldest are dropped first. */
const MAX_ENTRIES = 100;
/** Positions below this (seconds) are not worth resuming. */
export const MIN_RESUME_S = 10;
/** Within this many seconds of the end, a video counts as finished. */
const END_MARGIN_S = 30;

/** One watched video. */
export interface HistoryEntry {
  /** Instance base URL the video was opened from. */
  instance: string;
  uuid: string;
  /** Seconds watched up to; 0 when finished. */
  position: number;
  /** Seconds. */
  duration: number;
  /** When it was last watched (ms since the epoch). */
  updated: number;
  /** A trimmed copy of the video, for drawing its card. */
  video: Video;
}

let entries: HistoryEntry[] = load();

function load(): HistoryEntry[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed as HistoryEntry[] : [];
  } catch (e) {
    return [];
  }
}

function save(): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch (e) {
    console.warn('could not save watch history', e);
  }
}

/** An actor without its images (they are looked up again when needed). */
function trimActor(a: ActorSummary): ActorSummary {
  return {
    id: a.id, name: a.name, displayName: a.displayName, host: a.host, url: a.url,
  };
}

/** The fields of a video that a card needs, nothing more. */
function trimVideo(v: Video): Video {
  return {
    id: v.id,
    uuid: v.uuid,
    name: v.name,
    duration: v.duration,
    views: v.views,
    likes: v.likes,
    isLive: v.isLive,
    isLocal: v.isLocal,
    nsfw: v.nsfw,
    thumbnailPath: v.thumbnailPath,
    previewPath: v.previewPath,
    thumbnails: (v.thumbnails || []).filter((t) => t.width <= 1280),
    publishedAt: v.publishedAt,
    channel: trimActor(v.channel),
    account: trimActor(v.account),
  };
}

/**
 * Where to resume a video, if anywhere worth it.
 *
 * When the video came with the signed-in account's own position
 * (`userHistory`, kept by the instance for every device, this TV included),
 * that one is used; otherwise the position saved on this TV.
 * @returns seconds, or 0 to start from the beginning
 */
export function resumePosition(video: Video): number {
  const duration = video.duration || 0;
  const usable = (pos: number): boolean => pos >= MIN_RESUME_S && (!duration || pos < duration - END_MARGIN_S);
  if (video.userHistory) {
    // The account's position wins: the TV reports to it as well, and it
    // knows about other devices. Finished (or barely started) means 0.
    const server = Math.floor(video.userHistory.currentTime || 0);
    return usable(server) ? server : 0;
  }
  if (!getSettings().rememberProgress) return 0;
  const e = find(getSettings().instanceUrl, video.uuid);
  return e && usable(e.position) ? e.position : 0;
}

function find(instance: string, uuid: string): HistoryEntry | undefined {
  return entries.filter((e) => e.instance === instance && e.uuid === uuid)[0];
}

/**
 * Records how far a video was watched. Does nothing when the setting is
 * off, or for live streams.
 * @param video     the video
 * @param position  seconds
 * @param duration  seconds (0 when unknown)
 */
export function recordProgress(video: Video, position: number, duration: number): void {
  if (!getSettings().rememberProgress || video.isLive) return;
  const instance = getSettings().instanceUrl;
  const finished = duration > 0 && position > duration - END_MARGIN_S;
  const entry: HistoryEntry = {
    instance,
    uuid: video.uuid,
    position: finished ? 0 : Math.floor(position),
    duration: Math.floor(duration || video.duration || 0),
    updated: Date.now(),
    video: trimVideo(video),
  };
  entries = [entry].concat(entries.filter((e) => !(e.instance === instance && e.uuid === video.uuid)));
  if (entries.length > MAX_ENTRIES) entries = entries.slice(0, MAX_ENTRIES);
  save();
}

/** Videos on the current instance with a resume point, most recent first. */
export function continueWatching(): HistoryEntry[] {
  const instance = getSettings().instanceUrl;
  return entries.filter((e) => e.instance === instance && e.position >= MIN_RESUME_S);
}

/** Forgets every saved position. */
export function clearHistory(): void {
  entries = [];
  save();
}

/** Number of saved entries (for Settings). */
export function historySize(): number {
  return entries.length;
}
