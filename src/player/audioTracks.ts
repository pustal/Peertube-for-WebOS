/**
 * Audio tracks: a video can carry several (other languages, a commentary,
 * audio description). With hls.js they come from the HLS playlist (see
 * hlsEngine.ts); with the TV's own player, from the video element's
 * `audioTracks`, where the browser has it (webOS's does for HLS and MP4;
 * desktop Chrome hides it behind a flag).
 *
 * PeerTube itself keeps one audio track per video today, so the Audio menu
 * only shows up for streams that really have more than one.
 */
import { LANGUAGES } from '../settings';

/** One audio track, as the Audio menu lists it. */
export interface AudioChoice {
  /** Index in the player's own list. */
  index: number;
  /** What the menu shows, e.g. "English" or "Track 2". */
  label: string;
  /** Language code, when the stream says ('' otherwise). */
  lang: string;
}

/** The parts of a browser's AudioTrack the app reads and writes. */
interface NativeAudioTrack {
  enabled: boolean;
  label: string;
  language: string;
}

/** A browser's AudioTrackList, as far as the app uses it. */
interface NativeAudioTrackList {
  readonly length: number;
  [index: number]: NativeAudioTrack;
  addEventListener(type: 'addtrack' | 'removetrack' | 'change', fn: () => void): void;
  removeEventListener(type: 'addtrack' | 'removetrack' | 'change', fn: () => void): void;
}

/** The video element's track list, when this browser has one. */
function nativeList(video: HTMLVideoElement): NativeAudioTrackList | null {
  const list: unknown = (video as HTMLVideoElement & { audioTracks?: unknown }).audioTracks;
  if (!list || typeof list !== 'object' || typeof (list as { length?: unknown }).length !== 'number') return null;
  return list as NativeAudioTrackList;
}

/** Names that packagers make up ("audio_1", "Audio 2"), which say less than the language. */
const GENERIC_NAME = /^(audio|track|stream)[ _-]?\d*$/i;

/**
 * A readable name for a track: its own label, else its language's name,
 * else "Track n".
 */
export function trackLabel(label: string, lang: string, index: number): string {
  const own = (label || '').trim();
  if (own && !(lang && GENERIC_NAME.test(own))) return own;
  if (lang) {
    const base = lang.split('-')[0].toLowerCase();
    const known = LANGUAGES.filter((l) => l.code === base)[0];
    return known ? known.label : lang.toUpperCase();
  }
  return `Track ${index + 1}`;
}

/** The TV player's audio tracks (empty when it has none, or can't tell). */
export function nativeTracks(video: HTMLVideoElement): AudioChoice[] {
  const list = nativeList(video);
  if (!list) return [];
  const out: AudioChoice[] = [];
  for (let i = 0; i < list.length; i += 1) {
    out.push({ index: i, label: trackLabel(list[i].label, list[i].language, i), lang: list[i].language || '' });
  }
  return out;
}

/** The index of the TV player's enabled track (-1 when unknown). */
export function nativeCurrent(video: HTMLVideoElement): number {
  const list = nativeList(video);
  if (!list) return -1;
  for (let i = 0; i < list.length; i += 1) if (list[i].enabled) return i;
  return -1;
}

/** Switches the TV player to one track (the others are turned off). */
export function setNativeTrack(video: HTMLVideoElement, index: number): void {
  const list = nativeList(video);
  if (!list) return;
  for (let i = 0; i < list.length; i += 1) list[i].enabled = i === index;
}

/**
 * Runs `fn` whenever the TV player's tracks appear or change.
 * @returns a function that stops listening
 */
export function watchNativeTracks(video: HTMLVideoElement, fn: () => void): () => void {
  const list = nativeList(video);
  if (!list) return () => undefined;
  list.addEventListener('addtrack', fn);
  list.addEventListener('removetrack', fn);
  return () => {
    list.removeEventListener('addtrack', fn);
    list.removeEventListener('removetrack', fn);
  };
}

/**
 * The track to start with for a preferred language: the first one in that
 * language, or -1 to keep the stream's default.
 */
export function preferredTrack(tracks: readonly AudioChoice[], lang: string): number {
  if (!lang) return -1;
  const base = lang.split('-')[0].toLowerCase();
  const match = tracks.filter((t) => t.lang && t.lang.split('-')[0].toLowerCase() === base)[0];
  return match ? match.index : -1;
}
