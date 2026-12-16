/**
 * What a signed-in account can do on its instance: subscriptions, likes,
 * "Watch later" and its own playlists. Every call needs a session (see
 * api/auth.ts) and talks to the current instance only.
 */
import { authed, authedJson, currentUser } from './auth';
import type { Page } from './peertube';
import type {
  PlaylistElement, ResultList, Video, VideoChannel, VideoPlaylist,
} from './types';
import { getSettings } from '../settings';

/**
 * Bumped whenever the account's playlists change from the TV (created,
 * renamed, deleted, videos added, moved or removed), so screens that list
 * them can tell they are out of date.
 */
let playlistsVersion = 0;

/** See {@link playlistsVersion}. */
export function playlistsChangeCount(): number {
  return playlistsVersion;
}

/** A rating of a video by the user. */
export type Rating = 'like' | 'dislike' | 'none';

/** The channels the account subscribes to, most recent first. */
export function subscriptions(page: Page): Promise<ResultList<VideoChannel>> {
  return authedJson<ResultList<VideoChannel>>('GET', '/users/me/subscriptions', {
    query: { start: page.start, count: page.count, sort: '-createdAt' },
  });
}

/** The newest videos of the account's subscriptions. */
export function subscriptionVideos(page: Page): Promise<ResultList<Video>> {
  return authedJson<ResultList<Video>>('GET', '/users/me/subscriptions/videos', {
    query: {
      start: page.start, count: page.count, sort: '-publishedAt', nsfw: getSettings().nsfw === 'show' ? 'both' : 'false',
    },
  });
}

/**
 * Whether the account subscribes to a channel.
 * @param handle  "name@host"
 */
export async function isSubscribed(handle: string): Promise<boolean> {
  const res = await authedJson<Record<string, boolean>>('GET', '/users/me/subscriptions/exist', { query: { uris: handle } });
  return !!res[handle];
}

/** Subscribes the account to a channel ("name@host"). */
export function subscribe(handle: string): Promise<unknown> {
  return authed('POST', '/users/me/subscriptions', { json: { uri: handle } });
}

/** Unsubscribes the account from a channel ("name@host"). */
export function unsubscribe(handle: string): Promise<unknown> {
  return authed('DELETE', `/users/me/subscriptions/${encodeURIComponent(handle)}`);
}

/** The user's rating of a video (by its id on the current instance). */
export async function getRating(videoId: number): Promise<Rating> {
  const res = await authedJson<{ rating?: string }>('GET', `/users/me/videos/${videoId}/rating`);
  return res.rating === 'like' || res.rating === 'dislike' ? res.rating : 'none';
}

/** Likes, dislikes or clears the rating of a video. */
export function rate(videoId: number, rating: Rating): Promise<unknown> {
  return authed('PUT', `/videos/${videoId}/rate`, { json: { rating } });
}

/** The id of the account's "Watch later" playlist, if the instance has one. */
async function watchLaterId(): Promise<number | null> {
  const user = await currentUser();
  // type 2 = "Watch later"
  const p = (user.specialPlaylists || []).filter((x) => x.type === 2)[0];
  return p ? p.id : null;
}

/**
 * The entry of a video in "Watch later", if it is there.
 * @returns the playlist element id, or null
 */
export async function watchLaterEntry(videoId: number): Promise<number | null> {
  const playlistId = await watchLaterId();
  if (playlistId === null) return null;
  const found = await playlistsWith(videoId);
  return found[playlistId] === undefined ? null : found[playlistId];
}

/**
 * Adds a video to "Watch later".
 * @throws Error when the instance has no such playlist
 */
export async function addToWatchLater(videoId: number): Promise<void> {
  const playlistId = await watchLaterId();
  if (playlistId === null) throw new Error('This instance has no “Watch later” playlist.');
  await addToPlaylist(playlistId, videoId);
}

/** Removes a video's entry from "Watch later". */
export async function removeFromWatchLater(elementId: number): Promise<void> {
  const playlistId = await watchLaterId();
  if (playlistId === null) return;
  await removeFromPlaylist(playlistId, elementId);
}

/** The account's playlists, including private ones and "Watch later". */
export async function myPlaylists(page: Page): Promise<ResultList<VideoPlaylist>> {
  const user = await currentUser();
  return authedJson<ResultList<VideoPlaylist>>('GET', `/accounts/${encodeURIComponent(user.account.name)}/video-playlists`, {
    query: { start: page.start, count: page.count, sort: '-updatedAt' },
  });
}

/**
 * Tells the instance how far the video was watched. It counts the view and,
 * when the account has watch history on, remembers the position, so the
 * PeerTube website resumes there too.
 */
export function reportWatching(videoId: number, seconds: number): Promise<unknown> {
  return authed('POST', `/videos/${videoId}/views`, { json: { currentTime: Math.floor(seconds) } });
}

/**
 * The videos of a playlist only the account can see (private ones, and
 * "Watch later"). Removed and private videos are left out.
 */
export async function ownPlaylistVideos(uuid: string, page: Page): Promise<ResultList<Video>> {
  const res = await authedJson<ResultList<PlaylistElement>>('GET', `/video-playlists/${encodeURIComponent(uuid)}/videos`, {
    query: { start: page.start, count: page.count },
  });
  return { total: res.total, data: (res.data || []).map((e) => e.video).filter((v): v is Video => !!v) };
}

/**
 * The account's watch history, most recent first. Each video carries
 * `userHistory` (where the user stopped, on any device).
 */
export function watchHistory(page: Page): Promise<ResultList<Video>> {
  return authedJson<ResultList<Video>>('GET', '/users/me/history/videos', {
    query: { start: page.start, count: page.count },
  });
}

/**
 * Which of the account's playlists hold a video.
 * @returns playlist id → the video's element id in it
 */
export async function playlistsWith(videoId: number): Promise<Record<number, number>> {
  const res = await authedJson<Record<string, Array<{ playlistId: number; playlistElementId: number }>>>(
    'GET', '/users/me/video-playlists/videos-exist', { query: { videoIds: videoId } },
  );
  const out: Record<number, number> = {};
  for (const e of res[String(videoId)] || []) out[e.playlistId] = e.playlistElementId;
  return out;
}

/** Adds a video at the end of one of the account's playlists. */
export async function addToPlaylist(playlistId: number, videoId: number): Promise<void> {
  playlistsVersion += 1;
  await authed('POST', `/video-playlists/${playlistId}/videos`, { json: { videoId } });
}

/** Removes a video's entry from one of the account's playlists. */
export async function removeFromPlaylist(playlistId: number, elementId: number): Promise<void> {
  playlistsVersion += 1;
  await authed('DELETE', `/video-playlists/${playlistId}/videos/${elementId}`);
}

/** Privacy of a playlist: PeerTube's ids (1 public, 2 unlisted, 3 private). */
export type PlaylistPrivacy = 1 | 2 | 3;

/** PeerTube's id for the "Watch later" playlist type. */
const WATCH_LATER_TYPE = 2;

/**
 * Creates a playlist on the account. A public one (1) must belong to a
 * channel, so it goes to the account's first channel; a private one (3)
 * needs none.
 * @returns the new playlist's id
 */
export async function createPlaylist(name: string, privacy: PlaylistPrivacy): Promise<number> {
  playlistsVersion += 1;
  const fields: Record<string, string> = { displayName: name, privacy: String(privacy) };
  if (privacy === 1) fields.videoChannelId = String(await firstChannelId());
  const res = await authedJson<{ videoPlaylist: { id: number } }>('POST', '/video-playlists', { multipart: fields });
  return res.videoPlaylist.id;
}

/**
 * The id of the account's first channel, which public playlists go to.
 * @throws Error when the account has no channel
 */
async function firstChannelId(): Promise<number> {
  const user = await currentUser();
  const channel = (user.videoChannels || [])[0];
  if (!channel) throw new Error('A public playlist needs a channel, and this account has none. Make it private or unlisted instead.');
  return channel.id;
}

/** True for the account's "Watch later" playlist, which can't be renamed or deleted. */
export function isWatchLater(playlist: VideoPlaylist): boolean {
  return !!playlist.type && playlist.type.id === WATCH_LATER_TYPE;
}

/**
 * Whether a playlist belongs to the account signed in on the current
 * instance (and so can be edited from the TV).
 */
export async function isOwnPlaylist(playlist: VideoPlaylist): Promise<boolean> {
  const owner = playlist.ownerAccount;
  if (!owner) return false;
  const user = await currentUser();
  return owner.name === user.account.name && owner.host === user.account.host;
}

/**
 * Renames a playlist and/or changes who can see it. A public playlist must
 * belong to a channel: it keeps its own, or goes to the account's first.
 */
export async function updatePlaylist(playlist: VideoPlaylist, changes: { displayName?: string; privacy?: PlaylistPrivacy }): Promise<void> {
  playlistsVersion += 1;
  const fields: Record<string, string> = {};
  if (changes.displayName !== undefined) fields.displayName = changes.displayName;
  if (changes.privacy !== undefined) {
    fields.privacy = String(changes.privacy);
    if (changes.privacy === 1) {
      fields.videoChannelId = String(playlist.videoChannel ? playlist.videoChannel.id : await firstChannelId());
    }
  }
  await authed('PUT', `/video-playlists/${playlist.id}`, { multipart: fields });
}

/** Deletes one of the account's playlists. */
export async function deletePlaylist(playlistId: number): Promise<void> {
  playlistsVersion += 1;
  await authed('DELETE', `/video-playlists/${playlistId}`);
}

/**
 * A page of a playlist's entries, as the account sees them: with their
 * ids and positions, and the unavailable ones too (video null), so that
 * positions match the instance's.
 */
export function playlistElements(playlistId: number, page: Page): Promise<ResultList<PlaylistElement>> {
  return authedJson<ResultList<PlaylistElement>>('GET', `/video-playlists/${playlistId}/videos`, {
    query: { start: page.start, count: page.count },
  });
}

/**
 * Moves one entry of a playlist.
 * @param from         its position (1-based)
 * @param insertAfter  the position, before the move, it goes after (0 = the top)
 */
export async function movePlaylistElement(playlistId: number, from: number, insertAfter: number): Promise<void> {
  playlistsVersion += 1;
  await authed('POST', `/video-playlists/${playlistId}/videos/reorder`, {
    json: { startPosition: from, insertAfterPosition: insertAfter, reorderLength: 1 },
  });
}
