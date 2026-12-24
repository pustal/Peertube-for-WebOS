/**
 * The PeerTube endpoints this app uses, bound to the instance chosen in
 * Settings.
 *
 * Every list honours the sensitive-content setting (`nsfw` parameter), so
 * screens don't have to.
 */
import {
  ApiError, getJson, request, type Query,
} from './client';
import type {
  ActorImage, ActorSummary, PlaylistElement, ResultList, ServerConfig, Storyboard, Video, VideoCaption, VideoChannel,
  VideoDetails, VideoPlaylist,
} from './types';
import { getSettings } from '../settings';

/** Sort orders the app offers for video lists. */
export type VideoSort = '-trending' | '-publishedAt' | '-likes' | '-views';

/** Human labels for {@link VideoSort}. */
export const SORT_LABELS: Readonly<Record<VideoSort, string>> = {
  '-trending': 'Trending',
  '-publishedAt': 'Recently added',
  '-likes': 'Most liked',
  '-views': 'Most viewed',
};

/** Where videos come from. */
export type VideoScope = 'all' | 'local';

/** A page request. */
export interface Page {
  /** Index of the first item (0-based). */
  start: number;
  count: number;
}

/**
 * Cleans up an instance address typed on the remote: adds https:// when no
 * scheme is given, and drops any path, query or trailing slash.
 * @returns the base URL, e.g. "https://framatube.org"
 * @throws Error when the text is not a usable address
 */
export function normalizeInstanceUrl(input: string): string {
  let text = input.trim();
  if (!text) throw new Error('Enter the address of a PeerTube instance.');
  if (!/^https?:\/\//i.test(text)) text = `https://${text}`;
  let u: URL;
  try {
    u = new URL(text);
  } catch (e) {
    throw new Error(`“${input.trim()}” is not a web address.`);
  }
  const looksLikeHost = u.hostname.indexOf('.') > 0 || u.hostname === 'localhost';
  if (!looksLikeHost) {
    throw new Error(`“${input.trim()}” is not a web address.`);
  }
  return `${u.protocol}//${u.host}`;
}

/** The instance the app is using, e.g. "https://framatube.org". */
export function instanceUrl(): string {
  return getSettings().instanceUrl;
}

/** The host name of the instance, e.g. "framatube.org". */
export function instanceHost(): string {
  return instanceUrl().replace(/^https?:\/\//, '');
}

/**
 * An API URL.
 * @param base  another instance's base URL (default: the current one)
 */
function api(path: string, base?: string): string {
  return `${base || instanceUrl()}/api/v1${path}`;
}

/**
 * Makes a path from the API absolute. PeerTube returns many image and file
 * paths relative to the instance that answered.
 * @param base  that instance's base URL (default: the current one)
 */
export function absolute(pathOrUrl: string | null | undefined, base?: string): string | null {
  if (!pathOrUrl) return null;
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  return `${base || instanceUrl()}${pathOrUrl.charAt(0) === '/' ? '' : '/'}${pathOrUrl}`;
}

/** The `nsfw` filter for list requests: "false" hides, "both" includes. */
function nsfwParam(): string {
  return getSettings().nsfw === 'show' ? 'both' : 'false';
}

/** Reads an instance's public configuration (used to check an address). */
export function getConfig(baseUrl: string): Promise<ServerConfig> {
  return getJson<ServerConfig>(`${baseUrl}/api/v1/config`);
}

/** Options for {@link listVideos}. */
export interface ListOptions extends Page {
  sort: VideoSort;
  scope?: VideoScope;
  /** Only live streams (true) or only regular videos (false). */
  live?: boolean;
}

/**
 * Videos the instance knows: its own and those of the instances it follows.
 */
export function listVideos(opts: ListOptions): Promise<ResultList<Video>> {
  const query: Query = {
    start: opts.start,
    count: opts.count,
    sort: opts.sort,
    nsfw: nsfwParam(),
    // Recent versions: "isLocal" filters to the instance's own videos.
    isLocal: opts.scope === 'local' ? true : undefined,
    isLive: opts.live === undefined ? undefined : opts.live,
  };
  return getJson<ResultList<Video>>(api('/videos'), query);
}

/** Searches videos by text. */
export function searchVideos(text: string, page: Page): Promise<ResultList<Video>> {
  return getJson<ResultList<Video>>(api('/search/videos'), {
    search: text, start: page.start, count: page.count, nsfw: nsfwParam(), sort: '-match',
  });
}

/** Searches channels by name. */
export function searchChannels(text: string, page: Page): Promise<ResultList<VideoChannel>> {
  return getJson<ResultList<VideoChannel>>(api('/search/video-channels'), {
    search: text, start: page.start, count: page.count,
  });
}

/**
 * Supplies the Authorization header for an instance when signed in there
 * (registered by api/auth.ts, which can't be imported here without a cycle).
 */
type AuthProvider = (base: string) => Promise<Record<string, string> | null>;
let authProvider: AuthProvider = () => Promise.resolve(null);

/** Registers how to get the Authorization header for an instance. */
export function setAuthProvider(fn: AuthProvider): void {
  authProvider = fn;
}

/**
 * Everything about one video, including its streams. When signed in to the
 * instance asked, the request carries the account's token, so private and
 * unlisted videos open and `userHistory` (the resume point saved by the
 * account, on any device) is included.
 */
export async function getVideo(idOrUuid: string | number, base?: string): Promise<VideoDetails> {
  const b = base || instanceUrl();
  const url = api(`/videos/${encodeURIComponent(String(idOrUuid))}`, b);
  const headers = await authProvider(b);
  if (!headers) return getJson<VideoDetails>(url);
  try {
    return await getJson<VideoDetails>(url, undefined, headers);
  } catch (err: unknown) {
    // A token the instance no longer accepts must not hide a public video.
    if (err instanceof ApiError && err.status === 401) return getJson<VideoDetails>(url);
    throw err;
  }
}

/** The subtitles of a video. */
export function getCaptions(idOrUuid: string | number, base?: string): Promise<VideoCaption[]> {
  return getJson<ResultList<VideoCaption>>(api(`/videos/${encodeURIComponent(String(idOrUuid))}/captions`, base))
    .then((r) => r.data || []);
}

/**
 * The seek-preview sprite sheets of a video (PeerTube 6 and newer; older
 * instances answer 404, which callers treat as "none").
 */
export function getStoryboards(idOrUuid: string | number, base?: string): Promise<Storyboard[]> {
  return getJson<{ storyboards?: Storyboard[] }>(api(`/videos/${encodeURIComponent(String(idOrUuid))}/storyboards`, base))
    .then((r) => r.storyboards || []);
}

/**
 * Tells an instance that a video is being watched, as PeerTube's own player
 * does: it counts the view (once per viewer and video).
 * @param base  the instance the video was loaded from
 */
export function reportView(videoId: number, seconds: number, base?: string): Promise<unknown> {
  return request('POST', api(`/videos/${videoId}/views`, base), { json: { currentTime: Math.floor(seconds) } });
}

/** A channel's handle as the API expects it: "name@host". */
export function channelHandle(channel: { name: string; host: string }): string {
  return `${channel.name}@${channel.host}`;
}

/** Everything about one channel. */
export function getChannel(handle: string, base?: string): Promise<VideoChannel> {
  return getJson<VideoChannel>(api(`/video-channels/${encodeURIComponent(handle)}`, base));
}

/**
 * A channel's videos.
 * @param base  the instance to ask (default: the current one); image paths
 *   of another instance's answer are made absolute
 */
export function channelVideos(handle: string, sort: VideoSort, page: Page, base?: string): Promise<ResultList<Video>> {
  return getJson<ResultList<Video>>(api(`/video-channels/${encodeURIComponent(handle)}/videos`, base), {
    start: page.start, count: page.count, sort, nsfw: nsfwParam(),
  }).then((r) => ({ total: r.total, data: rebaseVideos(r.data || [], base || instanceUrl()) }));
}

// ---------------------------------------------------------------------------
// Other instances
// ---------------------------------------------------------------------------

/**
 * The base URL of the instance a URL belongs to, e.g. the video's own
 * instance from its watch page URL.
 * @returns null when the URL can't be parsed
 */
export function originOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}`;
  } catch (e) {
    return null;
  }
}

/** True for "not found" answers, which mean "ask another instance". */
function isNotFound(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 404 || err.status === 400);
}

/**
 * Loads a video, wherever it lives. The current instance knows its own
 * videos and those of the instances it follows; a video found elsewhere
 * (e.g. with Sepia Search) is loaded from its own instance instead.
 * @param base  the instance to ask first (default: the current one)
 * @returns the video and the base URL of the instance that answered, for
 *   the follow-up requests (captions, storyboards)
 */
export async function resolveVideo(video: Video, base?: string): Promise<{ video: VideoDetails; base: string }> {
  const first = base || instanceUrl();
  try {
    const found = await getVideo(video.uuid, first);
    return { video: first === instanceUrl() ? found : rebaseVideo(found, first), base: first };
  } catch (err: unknown) {
    const origin = originOf(video.url) || (video.channel ? `https://${video.channel.host}` : null);
    if (!isNotFound(err) || !origin || origin === first) throw err;
    return { video: rebaseVideo(await getVideo(video.uuid, origin), origin), base: origin };
  }
}

/** Makes an actor's image paths absolute, against the instance that sent them. */
function rebaseActor<T extends ActorSummary>(a: T, base: string): T {
  const fix = (i: ActorImage): ActorImage => Object.assign({}, i, { fileUrl: i.fileUrl || absolute(i.path, base) || undefined });
  return Object.assign({}, a, {
    avatars: a.avatars ? a.avatars.map(fix) : a.avatars,
    avatar: a.avatar ? fix(a.avatar) : a.avatar,
  });
}

/**
 * Makes a video's image paths absolute against another instance, so the
 * rest of the app (which resolves relative paths against the current
 * instance) shows the right images.
 */
function rebaseVideo<T extends Video>(v: T, base: string): T {
  return Object.assign({}, v, {
    thumbnailPath: absolute(v.thumbnailPath, base) || v.thumbnailPath,
    previewPath: absolute(v.previewPath, base) || v.previewPath,
    channel: v.channel ? rebaseActor(v.channel, base) : v.channel,
    account: v.account ? rebaseActor(v.account, base) : v.account,
  });
}

/**
 * Makes the image paths of videos from another instance absolute.
 * @param base  the instance that sent them; nothing changes for the current one
 */
export function rebaseVideos(list: Video[], base: string): Video[] {
  return base === instanceUrl() ? list : list.map((v) => rebaseVideo(v, base));
}

/**
 * Loads a channel, wherever it lives (see {@link resolveVideo}).
 * @returns the channel and the base URL of the instance that answered, for
 *   loading its videos
 */
export async function resolveChannel(actor: { name: string; host: string }): Promise<{ channel: VideoChannel; base: string }> {
  const handle = channelHandle(actor);
  const here = instanceUrl();
  const origin = `https://${actor.host}`;
  if (origin === here) return { channel: await getChannel(handle), base: here };
  // A channel from another instance: its own instance knows it fully (every
  // video and playlist), while this one only knows what reached it through
  // federation, often nothing. So ask its own first, and this one only if
  // that fails (offline, blocking the app…).
  try {
    const channel = await getChannel(handle, origin);
    return {
      channel: Object.assign(rebaseActor(channel, origin), {
        banners: channel.banners ? channel.banners.map((b) => Object.assign({}, b, { fileUrl: b.fileUrl || absolute(b.path, origin) || undefined })) : channel.banners,
      }),
      base: origin,
    };
  } catch (err: unknown) {
    return { channel: await getChannel(handle), base: here };
  }
}

/**
 * A channel's videos, asked of the channel's own instance first.
 *
 * Another instance that follows it may know the channel but hold only some
 * of its videos, or none: it then answers with an empty list rather than
 * "not found", so an empty answer can't be told from an empty channel. The
 * channel's own instance always has them all; the other one (`base`, or
 * the current instance) is only asked when the own one can't be reached.
 * @param base  the instance to fall back on (default: the current one)
 */
export async function channelVideosAnywhere(actor: { name: string; host: string }, sort: VideoSort, page: Page, base?: string): Promise<ResultList<Video>> {
  const handle = channelHandle(actor);
  const fallback = base || instanceUrl();
  const origin = `https://${actor.host}`;
  if (origin === fallback) return channelVideos(handle, sort, page, origin);
  try {
    return await channelVideos(handle, sort, page, origin);
  } catch (err: unknown) {
    return channelVideos(handle, sort, page, fallback);
  }
}

// ---------------------------------------------------------------------------
// Playlists
// ---------------------------------------------------------------------------

/** Public playlists of the instance, most recently updated first. */
export function listPlaylists(page: Page): Promise<ResultList<VideoPlaylist>> {
  return getJson<ResultList<VideoPlaylist>>(api('/video-playlists'), {
    start: page.start, count: page.count, sort: '-updatedAt', playlistType: 1,
  });
}

/** Searches playlists by name on the instance. */
export function searchPlaylists(text: string, page: Page): Promise<ResultList<VideoPlaylist>> {
  return getJson<ResultList<VideoPlaylist>>(api('/search/video-playlists'), {
    search: text, start: page.start, count: page.count,
  });
}

/** Makes a playlist's thumbnail path absolute against the instance that sent it. */
function rebasePlaylist(p: VideoPlaylist, base: string): VideoPlaylist {
  return base === instanceUrl() ? p : Object.assign({}, p, {
    thumbnailPath: p.thumbnailPath ? absolute(p.thumbnailPath, base) : p.thumbnailPath,
    videoChannel: p.videoChannel ? rebaseActor(p.videoChannel, base) : p.videoChannel,
    ownerAccount: p.ownerAccount ? rebaseActor(p.ownerAccount, base) : p.ownerAccount,
  });
}

/** A channel's playlists, wherever the channel lives. */
export async function channelPlaylists(actor: { name: string; host: string }, page: Page, base?: string): Promise<ResultList<VideoPlaylist>> {
  const path = `/video-channels/${encodeURIComponent(channelHandle(actor))}/video-playlists`;
  const ask = (b: string): Promise<ResultList<VideoPlaylist>> => getJson<ResultList<VideoPlaylist>>(api(path, b), {
    start: page.start, count: page.count, sort: '-updatedAt',
  }).then((r) => ({ total: r.total, data: (r.data || []).map((p) => rebasePlaylist(p, b)) }));
  const first = base || instanceUrl();
  try {
    return await ask(first);
  } catch (err: unknown) {
    const origin = `https://${actor.host}`;
    if (!isNotFound(err) || origin === first) throw err;
    return ask(origin);
  }
}

/**
 * One playlist, by its id, short id or UUID.
 * @param base  the instance to ask (default: the current one); image paths
 *   of another instance's answer are made absolute
 */
export async function getPlaylist(id: string, base?: string): Promise<VideoPlaylist> {
  const b = base || instanceUrl();
  return rebasePlaylist(await getJson<VideoPlaylist>(api(`/video-playlists/${encodeURIComponent(id)}`, b)), b);
}

/**
 * The videos of a playlist, in order. Entries whose video was removed or is
 * private are left out (they still count in `total`).
 * @param base  the instance to ask (default: the current one; on "not found"
 *   the playlist's own instance is asked instead)
 */
export async function playlistVideos(playlist: VideoPlaylist, page: Page, base?: string): Promise<{ total: number; data: Video[]; base: string }> {
  const path = `/video-playlists/${encodeURIComponent(playlist.uuid)}/videos`;
  const ask = (b: string): Promise<{ total: number; data: Video[]; base: string }> => getJson<ResultList<PlaylistElement>>(api(path, b), {
    start: page.start, count: page.count,
  }).then((r) => ({
    total: r.total,
    data: rebaseVideos((r.data || []).map((e) => e.video).filter((v): v is Video => !!v), b),
    base: b,
  }));
  const first = base || instanceUrl();
  try {
    return await ask(first);
  } catch (err: unknown) {
    const origin = originOf(playlist.url);
    if (!isNotFound(err) || !origin || origin === first) throw err;
    return ask(origin);
  }
}

// ---------------------------------------------------------------------------
// Sepia Search (search across all of PeerTube)
// ---------------------------------------------------------------------------

/** The search engine run by Framasoft over every instance it indexes. */
const SEPIA_URL = 'https://sepiasearch.org/api/v1';

/** A video as Sepia Search returns it: with absolute (proxied) image URLs. */
interface SepiaVideo extends Video {
  thumbnailUrl?: string;
  previewUrl?: string;
}

/**
 * Makes a Sepia Search result look like a video from an instance: its image
 * paths are relative to the video's own instance, so the absolute URLs
 * Sepia adds are used instead.
 */
function fromSepia(v: SepiaVideo): Video {
  return Object.assign({}, v, {
    thumbnailPath: v.thumbnailUrl || absolute(v.thumbnailPath, originOf(v.url) || undefined) || v.thumbnailPath,
    previewPath: v.previewUrl || absolute(v.previewPath, originOf(v.url) || undefined) || v.previewPath,
  });
}

/** Searches videos on every instance Sepia Search indexes. */
export function sepiaSearchVideos(text: string, page: Page): Promise<ResultList<Video>> {
  return getJson<ResultList<SepiaVideo>>(`${SEPIA_URL}/search/videos`, {
    search: text, start: page.start, count: page.count, nsfw: nsfwParam(), sort: '-match',
  }).then((r) => ({ total: r.total, data: (r.data || []).map(fromSepia) }));
}

/** Searches playlists on every instance Sepia Search indexes. */
export function sepiaSearchPlaylists(text: string, page: Page): Promise<ResultList<VideoPlaylist>> {
  return getJson<ResultList<VideoPlaylist>>(`${SEPIA_URL}/search/video-playlists`, {
    search: text, start: page.start, count: page.count,
  });
}

/** Searches channels on every instance Sepia Search indexes. */
export function sepiaSearchChannels(text: string, page: Page): Promise<ResultList<VideoChannel>> {
  return getJson<ResultList<VideoChannel>>(`${SEPIA_URL}/search/video-channels`, {
    search: text, start: page.start, count: page.count,
  });
}
