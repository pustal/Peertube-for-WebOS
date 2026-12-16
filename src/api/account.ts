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
  const res = await authedJson<Record<string, Array<{ playlistId: number; playlistElementId: number }>>>(
    'GET', '/users/me/video-playlists/videos-exist', { query: { videoIds: videoId } },
  );
  const entry = (res[String(videoId)] || []).filter((e) => e.playlistId === playlistId)[0];
  return entry ? entry.playlistElementId : null;
}

/**
 * Adds a video to "Watch later".
 * @throws Error when the instance has no such playlist
 */
export async function addToWatchLater(videoId: number): Promise<void> {
  const playlistId = await watchLaterId();
  if (playlistId === null) throw new Error('This instance has no “Watch later” playlist.');
  await authed('POST', `/video-playlists/${playlistId}/videos`, { json: { videoId } });
}

/** Removes a video's entry from "Watch later". */
export async function removeFromWatchLater(elementId: number): Promise<void> {
  const playlistId = await watchLaterId();
  if (playlistId === null) return;
  await authed('DELETE', `/video-playlists/${playlistId}/videos/${elementId}`);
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
