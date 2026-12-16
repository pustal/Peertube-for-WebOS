/**
 * Choosing what to play for a video.
 *
 * PeerTube offers a video in up to two forms:
 * - HLS: a master playlist (`streamingPlaylists[0].playlistUrl`) that adapts
 *   the quality to the connection. Live streams only come as HLS.
 * - Files: one MP4 per resolution, either "web videos" (`files`) or the
 *   fragmented MP4s the HLS playlist is made of (`streamingPlaylists[0].files`).
 *
 * HLS can be played two ways:
 * - with hls.js (see player/hlsEngine.ts), which fetches only the segments
 *   it needs, so jumping into the middle of a long video, or resuming one,
 *   is quick. This is the default.
 * - by the TV's own media player, which on some models is slow to seek.
 *
 * Files are the fallback. A web-video MP4 seeks well once its index (at the
 * start of the file, up to several MB for long videos) is loaded; the
 * fragmented MP4s have no usable index, so a jump into a long one can mean
 * reading everything before it. They are offered last.
 *
 * The player tries the sources in order and moves on to the next one when a
 * source fails, so the list always ends with every other usable form.
 */
import type { VideoDetails, VideoFile } from '../api/types';
import type { HlsEngineChoice, QualityPreference } from '../settings';

/** How a source is played. */
export type SourceKind = 'hlsjs' | 'native-hls' | 'file';

/** One way to play a video. */
export interface Source {
  kind: SourceKind;
  url: string;
  /** e.g. "Automatic (HLS)" or "720p (MP4 file)". */
  label: string;
  /**
   * For files: the picture height. For hls.js: the highest quality it may
   * pick (0 = any, adapting to the connection). For native HLS: 0.
   */
  height: number;
}

/** What this TV can play. */
export interface Capabilities {
  /** hls.js works (Media Source Extensions are there). */
  hlsjs: boolean;
  /** The TV's own player reports HLS support. */
  nativeHls: boolean;
  /** Which HLS player to try first (Settings). */
  prefer: HlsEngineChoice;
}

/** MIME types under which browsers report native HLS support. */
const HLS_TYPES = ['application/vnd.apple.mpegurl', 'application/x-mpegURL'];

/** True when this TV (or browser) says it can play HLS in a plain <video> element. */
export function canPlayHlsNatively(video: HTMLVideoElement): boolean {
  return HLS_TYPES.some((t) => video.canPlayType(t) !== '');
}

/** True when a file holds both picture and sound (older versions don't say). */
function isComplete(f: VideoFile): boolean {
  return f.hasAudio !== false && f.hasVideo !== false && !!f.resolution && f.resolution.id > 0;
}

/**
 * Every fixed-resolution file, best first, one per height: web videos at
 * every height they exist, then the HLS fragments for heights that have no
 * web video.
 */
function fileSources(video: VideoDetails): Source[] {
  const web: Source[] = [];
  const fragments: Source[] = [];
  const heights: Record<number, true> = {};
  for (const f of video.files || []) {
    if (!isComplete(f) || !f.fileUrl || heights[f.resolution.id]) continue;
    heights[f.resolution.id] = true;
    web.push({
      kind: 'file', url: f.fileUrl, label: `${f.resolution.label || `${f.resolution.id}p`} (MP4 file)`, height: f.resolution.id,
    });
  }
  for (const p of video.streamingPlaylists || []) {
    for (const f of p.files || []) {
      if (!isComplete(f) || !f.fileUrl || heights[f.resolution.id]) continue;
      heights[f.resolution.id] = true;
      fragments.push({
        kind: 'file', url: f.fileUrl, label: `${f.resolution.label || `${f.resolution.id}p`} (MP4 file, slow to seek)`, height: f.resolution.id,
      });
    }
  }
  const byHeight = (a: Source, b: Source): number => b.height - a.height;
  return web.sort(byHeight).concat(fragments.sort(byHeight));
}

/** The HLS master playlist of a video, if it has one. */
function hlsUrl(video: VideoDetails): string | null {
  const p = (video.streamingPlaylists || []).filter((x) => x.type === 1 && !!x.playlistUrl)[0];
  return p ? p.playlistUrl : null;
}

/** The HLS heights a video offers (from its fragment files), best first. */
function hlsHeights(video: VideoDetails): number[] {
  const out: number[] = [];
  for (const p of video.streamingPlaylists || []) {
    for (const f of p.files || []) {
      const hgt = f.resolution ? f.resolution.id : 0;
      if (hgt > 0 && out.indexOf(hgt) < 0) out.push(hgt);
    }
  }
  return out.sort((a, b) => b - a);
}

/**
 * The HLS sources, preferred player first.
 * @param maxHeight  quality cap for hls.js (0 = automatic)
 */
function hlsSources(video: VideoDetails, caps: Capabilities, maxHeight: number): Source[] {
  const url = hlsUrl(video);
  if (!url) return [];
  const label = video.isLive ? 'Live' : 'Automatic';
  const viaHlsJs: Source[] = caps.hlsjs ? [{
    kind: 'hlsjs', url, label: maxHeight ? `Up to ${maxHeight}p (HLS)` : `${label} (HLS)`, height: maxHeight,
  }] : [];
  const viaTv: Source[] = caps.nativeHls ? [{
    kind: 'native-hls', url, label: `${label} (TV player)`, height: 0,
  }] : [];
  return caps.prefer === 'native' ? viaTv.concat(viaHlsJs) : viaHlsJs.concat(viaTv);
}

/**
 * Every source of a video, for the Quality menu: automatic HLS, each HLS
 * quality (with hls.js), the TV player's HLS, then the files.
 */
export function allSources(video: VideoDetails, caps: Capabilities): Source[] {
  const list = hlsSources(video, caps, 0);
  const url = hlsUrl(video);
  if (url && caps.hlsjs) {
    for (const hgt of hlsHeights(video)) {
      list.push({
        kind: 'hlsjs', url, label: `${hgt}p (HLS)`, height: hgt,
      });
    }
  }
  return video.isLive ? list : list.concat(fileSources(video));
}

/**
 * The sources to try, in order, for a quality preference: HLS first (a
 * height caps hls.js's choice), then the files at or below that height,
 * then the larger ones.
 * @param video  the video, with its streams
 * @param pref   the Quality setting
 * @param caps   what the TV can play
 */
export function buildSources(video: VideoDetails, pref: QualityPreference, caps: Capabilities): Source[] {
  const cap = pref === 'auto' ? 0 : pref;
  const hls = hlsSources(video, caps, cap);
  if (video.isLive) return hls;
  const files = fileSources(video);
  const fileCap = cap || 1080;
  const atOrBelow = files.filter((f) => f.height <= fileCap);
  const above = files.filter((f) => f.height > fileCap).reverse(); // nearest first
  return hls.concat(atOrBelow, above);
}
