/**
 * The PeerTube endpoints this app uses, bound to the instance chosen in
 * Settings.
 *
 * Every list honours the sensitive-content setting (`nsfw` parameter), so
 * screens don't have to.
 */
import { getJson, type Query } from './client';
import type {
  ResultList, ServerConfig, Video, VideoCaption, VideoChannel, VideoDetails,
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

/** An API URL on the current instance. */
function api(path: string): string {
  return `${instanceUrl()}/api/v1${path}`;
}

/**
 * Makes a path from the API absolute. PeerTube returns many image and file
 * paths relative to the instance that answered.
 */
export function absolute(pathOrUrl: string | null | undefined): string | null {
  if (!pathOrUrl) return null;
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  return `${instanceUrl()}${pathOrUrl.charAt(0) === '/' ? '' : '/'}${pathOrUrl}`;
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

/** Everything about one video, including its streams. */
export function getVideo(idOrUuid: string | number): Promise<VideoDetails> {
  return getJson<VideoDetails>(api(`/videos/${encodeURIComponent(String(idOrUuid))}`));
}

/** The subtitles of a video. */
export function getCaptions(idOrUuid: string | number): Promise<VideoCaption[]> {
  return getJson<ResultList<VideoCaption>>(api(`/videos/${encodeURIComponent(String(idOrUuid))}/captions`))
    .then((r) => r.data || []);
}

/** A channel's handle as the API expects it: "name@host". */
export function channelHandle(channel: { name: string; host: string }): string {
  return `${channel.name}@${channel.host}`;
}

/** Everything about one channel. */
export function getChannel(handle: string): Promise<VideoChannel> {
  return getJson<VideoChannel>(api(`/video-channels/${encodeURIComponent(handle)}`));
}

/** A channel's videos. */
export function channelVideos(handle: string, sort: VideoSort, page: Page): Promise<ResultList<Video>> {
  return getJson<ResultList<Video>>(api(`/video-channels/${encodeURIComponent(handle)}/videos`), {
    start: page.start, count: page.count, sort, nsfw: nsfwParam(),
  });
}
