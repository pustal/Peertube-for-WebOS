/**
 * Playing HLS with hls.js (https://github.com/video-dev/hls.js).
 *
 * hls.js reads the playlist itself and feeds the <video> element through
 * Media Source Extensions, fetching only the segments around the playback
 * position. Jumping into the middle of a long video, or resuming one, loads
 * just a few seconds of video instead of making the TV read through the
 * file, which is where the TV's own HLS player struggles.
 *
 * Buffers are kept small, as TVs have little memory.
 */
import Hls, { type ErrorData, type Level } from 'hls.js';
import { preferredTrack, trackLabel, type AudioChoice } from './audioTracks';

/** True when hls.js can run here (Media Source Extensions are available). */
export function hlsJsSupported(): boolean {
  try {
    return Hls.isSupported();
  } catch (e) {
    return false;
  }
}

/** Options of {@link HlsEngine}. */
export interface HlsEngineOptions {
  /** Seconds to start at (0 = the start, or the live edge). */
  startAt: number;
  /** Highest picture height to pick (0 = adapt freely). */
  maxHeight: number;
  /** Runs once when the stream can't be played (after one recovery attempt). */
  onFatal: (message: string) => void;
  /** Audio language to switch to when the stream has a track in it ('' = its default). */
  audioLanguage?: string;
  /** Runs when the stream's audio tracks are known (or change). */
  onAudioTracks?: (tracks: AudioChoice[]) => void;
}

export class HlsEngine {
  private hls: Hls | null;
  private readonly opts: HlsEngineOptions;
  /** A media (decoding) error was already recovered once. */
  private recovered = false;

  /**
   * Starts loading a playlist into a video element.
   * @param video  the element to play in
   * @param url    the HLS master playlist
   */
  constructor(video: HTMLVideoElement, url: string, opts: HlsEngineOptions) {
    this.opts = opts;
    const hls = new Hls({
      // Start loading right at the resume point instead of at 0.
      startPosition: opts.startAt > 0 ? opts.startAt : -1,
      // Small buffers: TVs have little RAM.
      maxBufferLength: 30,
      maxMaxBufferLength: 60,
      maxBufferSize: 40 * 1000 * 1000,
      backBufferLength: 30,
      // Don't pick a resolution larger than the screen.
      capLevelToPlayerSize: true,
      enableWorker: true,
      lowLatencyMode: false,
    });
    this.hls = hls;
    hls.on(Hls.Events.MANIFEST_PARSED, () => this.applyMaxHeight());
    hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => this.onAudioTracks());
    hls.on(Hls.Events.ERROR, (_event, data) => this.onError(data));
    hls.loadSource(url);
    hls.attachMedia(video);
  }

  /** The qualities in the stream, as picture heights, best first. */
  heights(): number[] {
    const levels: Level[] = this.hls ? this.hls.levels : [];
    return levels.map((l) => l.height).filter((x) => x > 0).sort((a, b) => b - a);
  }

  /**
   * Caps (or uncaps) the quality.
   * @param height  highest picture height (0 = adapt freely)
   */
  setMaxHeight(height: number): void {
    this.opts.maxHeight = height;
    this.applyMaxHeight();
  }

  /**
   * Keeps hls.js's automatic choice at or below the cap (the lowest quality
   * when every level is above it), or lets it adapt freely.
   */
  private applyMaxHeight(): void {
    const hls = this.hls;
    if (!hls) return;
    const cap = this.opts.maxHeight;
    if (!cap) {
      hls.autoLevelCapping = -1;
      return;
    }
    let best = -1;
    let lowest = -1;
    hls.levels.forEach((l, i) => {
      if (l.height <= cap && (best < 0 || l.height > hls.levels[best].height)) best = i;
      if (lowest < 0 || l.height < hls.levels[lowest].height) lowest = i;
    });
    hls.autoLevelCapping = best >= 0 ? best : lowest;
  }

  /** The stream's audio tracks (one or none for most PeerTube videos). */
  audioTracks(): AudioChoice[] {
    const tracks = this.hls ? this.hls.audioTracks : [];
    return tracks.map((t, i) => ({ index: i, label: trackLabel(t.name, t.lang || '', i), lang: t.lang || '' }));
  }

  /** The index of the audio track playing (-1 when unknown). */
  currentAudio(): number {
    return this.hls ? this.hls.audioTrack : -1;
  }

  /** Switches to another audio track; playback carries on where it is. */
  setAudio(index: number): void {
    if (this.hls && index >= 0 && index < this.hls.audioTracks.length) this.hls.audioTrack = index;
  }

  /** Tracks known: pick the preferred language once, then tell the player. */
  private onAudioTracks(): void {
    const tracks = this.audioTracks();
    const wanted = preferredTrack(tracks, this.opts.audioLanguage || '');
    if (wanted >= 0 && wanted !== this.currentAudio()) this.setAudio(wanted);
    // Only once: later updates must not undo a choice made in the menu.
    this.opts.audioLanguage = '';
    if (this.opts.onAudioTracks) this.opts.onAudioTracks(tracks);
  }

  /** Recovers from a decoding error once; anything else fatal gives up. */
  private onError(data: ErrorData): void {
    const hls = this.hls;
    if (!hls || !data.fatal) return;
    if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !this.recovered) {
      this.recovered = true;
      hls.recoverMediaError();
      return;
    }
    this.opts.onFatal(`${data.type}: ${data.details}`);
  }

  /** Stops loading and frees the video element. */
  destroy(): void {
    if (!this.hls) return;
    this.hls.destroy();
    this.hls = null;
  }
}
