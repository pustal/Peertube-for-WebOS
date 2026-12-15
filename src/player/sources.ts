/**
 * Choosing what to play for a video.
 *
 * PeerTube offers a video in up to two forms:
 * - HLS: a master playlist (`streamingPlaylists[0].playlistUrl`) that adapts
 *   the quality to the connection. Live streams only come as HLS. webOS's
 *   media pipeline plays HLS natively in a <video> element.
 * - Files: one MP4 per resolution, either "web videos" (`files`) or the
 *   fragmented MP4s the HLS playlist is made of (`streamingPlaylists[0].files`).
 *   Both play as ordinary progressive downloads.
 *
 * The player tries the sources in order and moves on to the next one when a
 * source fails, so the list always ends with every other usable form.
 */
import type { VideoDetails, VideoFile } from '../api/types';
import type { QualityPreference } from '../settings';

/** One way to play a video. */
export interface Source {
  /** 'hls' adapts by itself; 'file' is one fixed resolution. */
  kind: 'hls' | 'file';
  url: string;
  /** e.g. "Automatic (HLS)" or "720p". */
  label: string;
  /** Picture height for files; 0 for HLS. */
  height: number;
}

/** MIME types under which browsers report native HLS support. */
const HLS_TYPES = ['application/vnd.apple.mpegurl', 'application/x-mpegURL'];

/** True when this TV (or browser) can play HLS in a plain <video> element. */
export function canPlayHls(video: HTMLVideoElement): boolean {
  return HLS_TYPES.some((t) => video.canPlayType(t) !== '');
}

/** True when a file holds both picture and sound (older versions don't say). */
function isComplete(f: VideoFile): boolean {
  return f.hasAudio !== false && f.hasVideo !== false && f.resolution && f.resolution.id > 0;
}

/**
 * Every fixed-resolution file, best first, one per height. Web-video files
 * are preferred over the HLS fragments at the same height, as they are
 * ordinary MP4s that every TV seeks well in.
 */
function fileSources(video: VideoDetails): Source[] {
  const byHeight = new Map<number, Source>();
  const add = (files: VideoFile[] | undefined): void => {
    for (const f of files || []) {
      if (!isComplete(f) || !f.fileUrl || byHeight.has(f.resolution.id)) continue;
      byHeight.set(f.resolution.id, {
        kind: 'file', url: f.fileUrl, label: f.resolution.label || `${f.resolution.id}p`, height: f.resolution.id,
      });
    }
  };
  add(video.files);
  for (const p of video.streamingPlaylists || []) add(p.files);
  const list: Source[] = [];
  byHeight.forEach((s) => list.push(s));
  return list.sort((a, b) => b.height - a.height);
}

/** The HLS source, if the video has one. */
function hlsSource(video: VideoDetails): Source | null {
  const p = (video.streamingPlaylists || []).filter((x) => x.type === 1 && !!x.playlistUrl)[0];
  return p ? {
    kind: 'hls', url: p.playlistUrl, label: video.isLive ? 'Live (HLS)' : 'Automatic (HLS)', height: 0,
  } : null;
}

/**
 * Every source of a video, for the Quality menu: HLS first (when the TV can
 * play it), then the files from the best down.
 */
export function allSources(video: VideoDetails, hlsSupported: boolean): Source[] {
  const hls = hlsSource(video);
  const files = video.isLive ? [] : fileSources(video);
  return (hls && hlsSupported ? [hls] : []).concat(files);
}

/**
 * The sources to try, in order, for a quality preference.
 * - 'auto': HLS, then the files from 1080p down, then the larger ones.
 * - a height: the best file at or below it, then HLS, then the rest
 *   (lower first, then higher).
 * @param video          the video, with its streams
 * @param pref           the Quality setting
 * @param hlsSupported   whether the TV plays HLS (see {@link canPlayHls})
 */
export function buildSources(video: VideoDetails, pref: QualityPreference, hlsSupported: boolean): Source[] {
  const hls = hlsSource(video);
  const hlsList = hls && hlsSupported ? [hls] : [];
  if (video.isLive) return hlsList;
  const files = fileSources(video);
  const cap = pref === 'auto' ? 1080 : pref;
  const atOrBelow = files.filter((f) => f.height <= cap);
  const above = files.filter((f) => f.height > cap).reverse(); // nearest first
  return pref === 'auto'
    ? hlsList.concat(atOrBelow, above)
    : atOrBelow.slice(0, 1).concat(hlsList, atOrBelow.slice(1), above);
}
