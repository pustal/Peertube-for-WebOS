/**
 * Video player.
 *
 * Remote controls
 * - OK: play/pause and show the controls
 * - Left/Right: seek back/forward (presses add up; the jump happens when
 *   you stop pressing)
 * - Up/Down: show the controls
 * - Play, Pause, Stop, Rewind, Fast-forward: as labelled
 * - Channel up/down: forward/back a minute (presses add up like Left/Right)
 * - Colour buttons, left to right: Red start over, Green previous video,
 *   Yellow play/pause, Blue next video (Previous/Next when playing a queue)
 * - Back: hide the controls, or leave the player
 *
 * Sources: see player/sources.ts. When one fails, the next is tried from the
 * same position; Quality lists them all.
 *
 * Queue: opened with `queue` (a playlist's Play all), the next video starts
 * by itself a few seconds after one ends, the controls get Previous and
 * Next, and the top shows the position ("3 of 20").
 *
 * Live streams have no timeline: seeking is off and the top shows "LIVE".
 *
 * Progress is saved on the TV (see history.ts) every few seconds of watching
 * and when leaving, so Home can offer "Continue watching".
 */
import { Screen } from '../ui/router';
import { h, icon, type IconName } from '../util/dom';
import { focus, getFocused } from '../nav/focus';
import { chooseOption, toast } from '../ui/overlay';
import { actorName } from '../ui/cards';
import { KEY, isBack } from '../util/keys';
import { formatDuration } from '../util/format';
import { getSettings, updateSettings } from '../settings';
import {
  absolute, getCaptions, instanceUrl, reportView, resolveVideo,
} from '../api/peertube';
import { reportWatching } from '../api/account';
import { isSignedIn } from '../api/auth';
import { SeekPreview } from '../player/seekPreview';
import { messageOf } from '../api/client';
import type { Video, VideoCaption, VideoDetails } from '../api/types';
import type { PlayQueue, PlayerRoute } from '../ui/navigate';
import {
  allSources, buildSources, canPlayHlsNatively, type Capabilities, type Source,
} from '../player/sources';
import { HlsEngine, hlsJsSupported } from '../player/hlsEngine';
import {
  nativeCurrent, nativeTracks, preferredTrack, setNativeTrack, watchNativeTracks, type AudioChoice,
} from '../player/audioTracks';
import { recordProgress } from '../history';
import {
  canPip, enterPip, isAndroidHost, onMediaCommand, onPipChange, reportPlayback,
  startMediaSession, stopMediaSession, updateMediaSession, type MediaCommand,
} from '../host';
import { thumbnailUrl } from '../api/media';

const HIDE_CONTROLS_MS = 5000;
const SEEK_COMMIT_MS = 700;
/** Save progress after this many seconds of watching. */
const SAVE_EVERY_S = 15;
/** A source that hasn't started after this long counts as failed. */
const START_TIMEOUT_MS = 20000;
/** Seconds Channel up/down jump forward/back. */
const CHANNEL_SEEK_S = 60;
/** How long after a seek the position is checked (see verifySeek). */
const SEEK_CHECK_MS = 2500;
/** Seconds a seek may land away from its target (keyframes) and still count. */
const SEEK_TOLERANCE_S = 10;
/** Seconds between the end of a queued video and the start of the next. */
const NEXT_DELAY_MS = 4000;
/** Two taps closer together than this are a double tap (seek). */
const DOUBLE_TAP_MS = 300;

/** Playback speeds offered. */
const SPEEDS: readonly number[] = [0.5, 0.75, 1, 1.25, 1.5, 2];

/** Identifies a source in the Quality menu (an HLS stream has one URL for several caps). */
function sourceKey(s: Source): string {
  return `${s.kind}|${s.height}|${s.url}`;
}

/** True when a video object already carries its streams (it came from the video page). */
function hasStreams(v: Video): v is VideoDetails {
  const d = v as Partial<VideoDetails>;
  return Array.isArray(d.streamingPlaylists) || Array.isArray(d.files);
}

export class PlayerScreen extends Screen {
  private video: Video;
  private details: VideoDetails | null = null;
  private readonly startAt: number;
  /** The list being played, if any, and this video's place in it. */
  private readonly queue: PlayQueue | null;
  private readonly queueIndex: number;
  private nextTimer = 0;
  /** The instance the video is loaded from (captions and previews too). */
  private base: string;
  /** Seek preview frames, when the instance has them. */
  private seekPreview: SeekPreview | null = null;
  /** Preview frames above the full timeline and above the mini bar. */
  private readonly seekFrame: HTMLElement;
  private readonly osdFrame: HTMLElement;
  private readonly osdTime: HTMLElement;
  private sources: Source[] = [];
  private sourceIndex = 0;
  /** hls.js, while an HLS source plays through it. */
  private engine: HlsEngine | null = null;
  private verifyTimer = 0;
  private captions: VideoCaption[] = [];
  /** Language id of the subtitles on screen ('' = off). */
  private subtitleChoice = '';
  private subtitleUrl: string | null = null;
  /** Stops listening to the TV player's audio tracks (native playback only). */
  private unwatchAudio: () => void = () => undefined;

  /** Seconds watched since the last save (only normal playback counts). */
  private unsaved = 0;
  private lastPos: number | null = null;

  /** Where pending Left/Right presses will seek to, or null. */
  private seekTarget: number | null = null;
  private seekTimer = 0;
  /** Hides the double-tap bubble. */
  private bubbleTimer = 0;
  /** Stops listening to picture-in-picture changes. */
  private readonly stopPipListener: () => void;
  /** Stops taking the media notification's buttons. */
  private stopMediaCommands: () => void = () => undefined;
  private hideTimer = 0;
  private startTimer = 0;

  // Elements
  private readonly player: HTMLVideoElement;
  private readonly message: HTMLElement;
  private readonly controls: HTMLElement;
  private readonly title: HTMLElement;
  private readonly subtitle: HTMLElement;
  private readonly sourceLabel: HTMLElement;
  private readonly progress: HTMLElement;
  private readonly played: HTMLElement;
  private readonly buffered: HTMLElement;
  private readonly seekMark: HTMLElement;
  private readonly seekTime: HTMLElement;
  private readonly osdPlayed: HTMLElement;
  private readonly osdSeek: HTMLElement;
  private readonly timeNow: HTMLElement;
  private readonly timeEnd: HTMLElement;
  private readonly playButton: HTMLElement;
  /** Audio: only shown when the stream has more than one track. */
  private readonly audioButton: HTMLElement;
  private readonly captionsButton: HTMLElement;
  private readonly onVisibility: () => void;

  /**
   * @param opts.video  the video (a card's data is enough; details load here)
   * @param opts.start  seconds to start at
   * @param opts.base   the instance the video came from (default: the current one)
   * @param opts.queue  a list to play in order (with opts.queueIndex)
   */
  constructor(opts: PlayerRoute) {
    super();
    this.fullscreen = true;
    this.video = opts.video;
    this.startAt = opts.start || 0;
    this.base = opts.base || instanceUrl();
    this.queue = opts.queue && opts.queue.videos.length > 1 ? opts.queue : null;
    this.queueIndex = opts.queueIndex || 0;
    this.el.classList.add('screen-player', 'no-scroll');
    if (this.video.isLive) this.el.classList.add('live');

    this.player = h('video', { class: 'player-video', preload: 'auto' });
    this.message = h('div', { class: 'player-message' });
    this.played = h('div', { class: 'progress-played' });
    this.buffered = h('div', { class: 'progress-buffered' });
    this.seekMark = h('div', { class: 'progress-seek' });
    this.seekTime = h('div', { class: 'seek-time' });
    this.seekFrame = h('div', { class: 'seek-frame' });
    this.osdTime = h('div', { class: 'seek-time' });
    this.osdFrame = h('div', { class: 'seek-frame' });
    this.progress = h('div', { class: 'progress focusable', onSelect: () => this.togglePlay() }, [
      h('div', { class: 'progress-track' }, [this.buffered, this.played, this.seekMark]),
      h('div', { class: 'seek-preview no-frame' }, [this.seekFrame, this.seekTime]),
    ]);
    this.timeNow = h('span', { class: 'time-now' }, '0:00');
    this.timeEnd = h('span', { class: 'time-end' }, this.video.isLive ? 'LIVE' : formatDuration(this.video.duration));
    this.playButton = this.ctrl('play', 'Play', () => this.togglePlay(), 'yellow');
    this.captionsButton = this.ctrl('captions', 'Subtitles', () => this.pickSubtitles());
    this.captionsButton.style.display = 'none';
    this.audioButton = this.ctrl('audio', 'Audio', () => this.pickAudio());
    this.audioButton.style.display = 'none';
    const live = this.video.isLive;
    const controlsRow = h('div', { class: 'controls-row nav-group', 'data-no-memory': true }, [
      live ? null : this.ctrl('restart', 'Start over', () => this.seekTo(0), 'red'),
      live ? null : this.ctrl('back10', 'Back', () => this.seekBy(-getSettings().skipBack)),
      this.playButton,
      live ? null : this.ctrl('fwd30', 'Forward', () => this.seekBy(getSettings().skipForward)),
      this.captionsButton,
      this.audioButton,
      this.ctrl('quality', 'Quality', () => this.pickSource()),
      live ? null : this.ctrl('speed', 'Speed', () => this.pickSpeed()),
      this.queue ? this.queueCtrl('prev', 'Previous', -1, 'green') : null,
      this.queue ? this.queueCtrl('next', 'Next', 1, 'blue') : null,
      // Android: a small window over other apps.
      canPip() ? this.ctrl('pip', 'Small window', () => this.shrink()) : null,
    ]);
    this.title = h('div', { class: 'player-title' }, this.video.name);
    this.subtitle = h('div', { class: 'player-source' }, this.queue
      ? `${actorName(this.video.channel)} · ${this.queueIndex + 1} of ${this.queue.videos.length} in ${this.queue.title}`
      : actorName(this.video.channel));
    this.sourceLabel = h('div', { class: 'player-source' });
    this.controls = h('div', { class: 'player-controls' }, [
      h('div', { class: 'player-top' }, [this.title, this.subtitle, this.sourceLabel]),
      h('div', { class: 'player-bottom' }, [
        live ? null : this.progress,
        h('div', { class: 'time-row' }, [this.timeNow, this.timeEnd]),
        controlsRow,
      ]),
    ]);

    // Mini bar shown while seeking with the controls hidden.
    this.osdPlayed = h('div', { class: 'progress-played' });
    this.osdSeek = h('div', { class: 'progress-seek' });
    const osd = h('div', { class: 'player-osd' }, [
      h('div', { class: 'progress' }, [
        h('div', { class: 'progress-track' }, [this.osdPlayed, this.osdSeek]),
        h('div', { class: 'seek-preview no-frame' }, [this.osdFrame, this.osdTime]),
      ]),
    ]);

    this.el.appendChild(this.player);
    this.el.appendChild(h('div', { class: 'player-spinner' }));
    this.el.appendChild(this.message);
    this.el.appendChild(osd);
    this.el.appendChild(this.controls);

    // Every handler is ignored once the player is closing: tearing the
    // video down fires pause/error events we must not react to.
    const on = (name: string, fn: () => void): void => this.player.addEventListener(name, () => {
      if (!this.destroyed) fn();
    });
    on('timeupdate', () => this.onTime());
    on('playing', () => this.onPlaying());
    on('pause', () => this.onPause());
    // The media notification's play/pause button and seek bar (Android).
    on('seeked', () => this.reportMedia());
    on('ratechange', () => this.reportMedia());
    on('waiting', () => this.el.classList.add('buffering'));
    on('canplay', () => this.el.classList.remove('buffering'));
    on('ended', () => this.onEnded());
    // With hls.js, decoding errors are recovered (or reported) by hls.js itself.
    on('error', () => {
      if (!this.engine) this.onError();
    });
    on('progress', () => this.drawBuffered());
    on('durationchange', () => this.drawTime(this.position()));
    this.listenToPointer();
    // In the small window only the picture shows.
    this.stopPipListener = onPipChange((inPip) => {
      if (inPip && !this.destroyed) this.hideControls();
    });

    this.onVisibility = () => {
      if (!document.hidden) return;
      this.saveProgress();
      // Android with "Keep playing in the background": the sound goes on,
      // controlled from the notification.
      if (!(isAndroidHost() && getSettings().backgroundPlay)) this.player.pause();
    };
  }

  /**
   * A control button with an icon and a label under it.
   * @param colourKey  the remote's colour button that does the same; shown as a dot
   */
  private ctrl(iconName: IconName, label: string, fn: () => void, colourKey?: 'red' | 'green' | 'yellow' | 'blue'): HTMLElement {
    const cls = `ctrl focusable${colourKey ? ` key-hint key-hint-${colourKey}` : ''}`;
    return h('div', { class: cls, onSelect: fn }, [icon(iconName), h('span', { class: 'ctrl-label' }, label)]);
  }

  /**
   * Previous / Next in a queue. At the start or end of the list the button
   * is dimmed and skipped by the highlight (the row keeps its layout).
   * @param step  -1 previous, 1 next
   */
  private queueCtrl(iconName: IconName, label: string, step: -1 | 1, colourKey: 'green' | 'blue'): HTMLElement {
    const b = this.ctrl(iconName, label, () => this.skipQueued(step), colourKey);
    if (!this.queuedVideo(step)) b.classList.add('disabled');
    return b;
  }

  /** The video `step` places away in the queue, if any. */
  private queuedVideo(step: number): Video | null {
    return this.queue ? this.queue.videos[this.queueIndex + step] || null : null;
  }

  /**
   * Green / Blue and the Previous / Next buttons: another video of the
   * queue. Without a queue (or at its ends) a short message says why.
   */
  private skipQueued(step: -1 | 1): void {
    if (!this.queue) {
      toast('Previous and Next work when playing a playlist (Play all).');
      return;
    }
    if (!this.queuedVideo(step)) {
      toast(step > 0 ? 'This is the last video in the list.' : 'This is the first video in the list.');
      return;
    }
    this.playQueued(this.queueIndex + step);
  }

  /** Replaces this player with one for another video of the queue. */
  private playQueued(index: number): void {
    window.clearTimeout(this.nextTimer);
    this.nextTimer = 0;
    const queue = this.queue;
    const video = queue ? queue.videos[index] : null;
    if (!queue || !video || this.destroyed || !this.router) return;
    this.router.replaceTop(new PlayerScreen({
      video, start: 0, base: queue.base, queue, queueIndex: index,
    }));
  }

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------

  override async mount(): Promise<void> {
    document.addEventListener('visibilitychange', this.onVisibility);
    this.el.classList.add('buffering');
    let details: VideoDetails;
    try {
      if (hasStreams(this.video)) {
        details = this.video;
      } else {
        const found = await resolveVideo(this.video, this.base);
        details = found.video;
        this.base = found.base;
      }
    } catch (err: unknown) {
      this.fail(`Couldn't load the video: ${messageOf(err)}`);
      return;
    }
    if (this.destroyed) return;
    this.details = details;
    this.video = details;
    this.title.textContent = details.name;

    const caps = this.capabilities();
    this.sources = buildSources(details, getSettings().quality, caps);
    if (!this.sources.length) {
      this.fail(details.isLive && !caps.hlsjs && !caps.nativeHls
        ? 'This TV can’t play live streams (HLS).'
        : 'This video has no stream this TV can play.');
      return;
    }
    this.play(0, this.startAt);
    this.startMedia(details);
    this.loadCaptions(details);
    if (getSettings().seekPreview && !details.isLive) {
      this.seekPreview = new SeekPreview();
      this.seekPreview.load(details.uuid, this.base);
    }
  }

  override focusDefault(): void {
    focus(this.playButton, { scroll: false });
  }

  /** What this TV can play, and the HLS player chosen in Settings. */
  private capabilities(): Capabilities {
    return {
      hlsjs: hlsJsSupported(),
      nativeHls: canPlayHlsNatively(this.player),
      prefer: getSettings().hlsEngine,
    };
  }

  override onHide(): void {
    this.saveProgress();
  }

  override destroy(): void {
    this.destroyed = true;
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.clearTimeout(this.hideTimer);
    window.clearTimeout(this.seekTimer);
    window.clearTimeout(this.startTimer);
    window.clearTimeout(this.verifyTimer);
    window.clearTimeout(this.nextTimer);
    this.stopEngine();
    this.unwatchAudio();
    this.stopPipListener();
    this.stopMediaCommands();
    stopMediaSession();
    window.clearTimeout(this.bubbleTimer);
    reportPlayback(false, this.player);
    // Release the hardware decoder right away; TVs only have one or two.
    this.player.pause();
    this.player.removeAttribute('src');
    try {
      this.player.load();
    } catch (e) { /* nothing to release */ }
    if (this.subtitleUrl) URL.revokeObjectURL(this.subtitleUrl);
    if (this.seekPreview) this.seekPreview.destroy();
    super.destroy();
  }

  // -------------------------------------------------------------------------
  // Sources
  // -------------------------------------------------------------------------

  /**
   * Starts a source at a position.
   * @param index  index in this.sources
   * @param at     seconds
   */
  private play(index: number, at: number): void {
    this.sourceIndex = index;
    const source = this.sources[index];
    this.sourceLabel.textContent = source.label;
    this.message.textContent = '';
    this.el.classList.remove('failed');
    this.el.classList.add('buffering');
    this.lastPos = null;
    window.clearTimeout(this.verifyTimer);

    const v = this.player;
    this.stopEngine();
    this.unwatchAudio();
    this.audioButton.style.display = 'none';
    const start = this.video.isLive ? 0 : Math.max(0, at);
    if (source.kind === 'hlsjs') {
      // hls.js starts loading at the position itself: no seek needed.
      this.engine = new HlsEngine(v, source.url, {
        startAt: start,
        maxHeight: source.height,
        onFatal: (message) => {
          console.warn('hls.js:', message);
          this.onError();
        },
        audioLanguage: getSettings().audioLanguage,
        onAudioTracks: () => this.drawAudioButton(),
      });
    } else {
      v.src = source.url;
      this.watchNativeAudio();
      if (start > 0) {
        const seekWhenReady = (): void => {
          v.removeEventListener('loadedmetadata', seekWhenReady);
          if (this.destroyed) return;
          try {
            v.currentTime = start;
          } catch (e) { /* not seekable yet: verifySeek tries again */ }
          this.verifySeek(start);
        };
        v.addEventListener('loadedmetadata', seekWhenReady);
      }
    }
    const p = v.play();
    if (p && p.catch) p.catch(() => { /* real failures arrive as errors */ });

    window.clearTimeout(this.startTimer);
    this.startTimer = window.setTimeout(() => {
      if (v.readyState < 2) this.onError();
    }, START_TIMEOUT_MS);
  }

  /** Detaches hls.js, if it is playing. */
  private stopEngine(): void {
    if (!this.engine) return;
    this.engine.destroy();
    this.engine = null;
  }

  /** Falls back to the next source, keeping the position. */
  private onError(): void {
    window.clearTimeout(this.startTimer);
    const pos = this.position();
    const current = this.sources[this.sourceIndex];
    if (this.sourceIndex + 1 < this.sources.length) {
      const next = this.sources[this.sourceIndex + 1];
      toast(`${current.label} didn't play. Trying ${next.label}.`);
      this.play(this.sourceIndex + 1, pos);
    } else {
      this.fail('This video could not be played on this TV. Try another quality.');
    }
  }

  private fail(text: string): void {
    this.el.classList.remove('buffering');
    this.el.classList.add('failed');
    this.message.textContent = text;
    this.showControls(true);
  }

  /** The Quality menu: every source; the chosen one goes first. */
  private async pickSource(): Promise<void> {
    if (!this.details) return;
    const list = allSources(this.details, this.capabilities());
    if (!list.length) return;
    const current = this.sources[this.sourceIndex];
    const key = await chooseOption({
      title: 'Quality',
      options: list.map((x) => ({ label: x.label, value: sourceKey(x) })),
      selected: current ? sourceKey(current) : undefined,
    });
    if (!key || (current && key === sourceKey(current))) return;
    const chosen = list.filter((x) => sourceKey(x) === key)[0];
    if (!chosen) return;
    // Keep the others as fallbacks.
    this.sources = [chosen].concat(this.sources.filter((x) => sourceKey(x) !== key));
    if (current && current.kind === 'hlsjs' && chosen.kind === 'hlsjs' && this.engine) {
      // Same stream, another quality cap: no need to reload.
      this.sourceIndex = 0;
      this.engine.setMaxHeight(chosen.height);
      this.sourceLabel.textContent = chosen.label;
      return;
    }
    this.play(0, this.position());
  }

  /** The Speed menu. */
  private async pickSpeed(): Promise<void> {
    const rate = await chooseOption({
      title: 'Speed',
      options: SPEEDS.map((s) => ({ label: s === 1 ? 'Normal' : `${s}×`, value: s })),
      selected: this.player.playbackRate,
    });
    if (rate !== undefined) this.player.playbackRate = rate;
  }

  // -------------------------------------------------------------------------
  // Audio tracks
  // -------------------------------------------------------------------------

  /** The audio tracks of what is playing, from hls.js or the TV's player. */
  private audioTracks(): AudioChoice[] {
    return this.engine ? this.engine.audioTracks() : nativeTracks(this.player);
  }

  /** Shows Audio only when there is a choice to make. */
  private drawAudioButton(): void {
    if (this.destroyed) return;
    this.audioButton.style.display = this.audioTracks().length > 1 ? '' : 'none';
  }

  /**
   * With the TV's own player: follows its track list, and switches once to
   * the preferred language when the tracks first show up.
   */
  private watchNativeAudio(): void {
    let applied = false;
    const update = (): void => {
      if (this.destroyed) return;
      const tracks = nativeTracks(this.player);
      if (!applied && tracks.length > 1) {
        applied = true;
        const wanted = preferredTrack(tracks, getSettings().audioLanguage);
        if (wanted >= 0) setNativeTrack(this.player, wanted);
      }
      this.drawAudioButton();
    };
    this.unwatchAudio = watchNativeTracks(this.player, update);
    this.player.addEventListener('loadedmetadata', update);
    const stopMeta = this.unwatchAudio;
    this.unwatchAudio = () => {
      stopMeta();
      this.player.removeEventListener('loadedmetadata', update);
    };
  }

  /** The Audio menu. The language picked is kept for the next videos. */
  private async pickAudio(): Promise<void> {
    const tracks = this.audioTracks();
    if (tracks.length < 2) return;
    const current = this.engine ? this.engine.currentAudio() : nativeCurrent(this.player);
    const index = await chooseOption<number>({
      title: 'Audio',
      options: tracks.map((t) => ({ label: t.label, value: t.index })),
      selected: current,
    });
    if (index === undefined || index === current || this.destroyed) return;
    if (this.engine) this.engine.setAudio(index);
    else setNativeTrack(this.player, index);
    const chosen = tracks.filter((t) => t.index === index)[0];
    if (chosen) updateSettings({ audioLanguage: chosen.lang });
  }

  // -------------------------------------------------------------------------
  // Subtitles
  // -------------------------------------------------------------------------

  /** Loads the caption list; turns on the preferred language if there. */
  private async loadCaptions(v: VideoDetails): Promise<void> {
    try {
      this.captions = await getCaptions(v.uuid, this.base);
    } catch (e) {
      this.captions = [];
    }
    if (this.destroyed) return;
    this.captionsButton.style.display = this.captions.length ? '' : 'none';
    const preferred = getSettings().subtitleLanguage;
    const match = preferred ? this.captions.filter((c) => c.language.id === preferred)[0] : undefined;
    if (match) this.setSubtitles(match);
  }

  private async pickSubtitles(): Promise<void> {
    const value = await chooseOption<string>({
      title: 'Subtitles',
      options: [{ label: 'Off', value: '' }].concat(this.captions.map((c) => ({
        label: c.language.label, value: c.language.id, hint: c.automaticallyGenerated ? 'Automatic' : null,
      }))),
      selected: this.subtitleChoice,
    });
    if (value === undefined) return;
    this.setSubtitles(this.captions.filter((c) => c.language.id === value)[0] || null);
  }

  /**
   * Shows a caption track. The VTT file is fetched and handed to the video as
   * a blob URL, which avoids cross-origin rules for <track> elements.
   */
  private async setSubtitles(caption: VideoCaption | null): Promise<void> {
    const old = this.player.querySelector('track');
    if (old) this.player.removeChild(old);
    if (this.subtitleUrl) URL.revokeObjectURL(this.subtitleUrl);
    this.subtitleUrl = null;
    this.subtitleChoice = caption ? caption.language.id : '';
    if (!caption) return;
    const url = caption.fileUrl || absolute(caption.captionPath, this.base);
    if (!url) return;
    try {
      const res = await fetch(url, { cache: 'no-store', credentials: 'omit' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (this.destroyed) return;
      this.subtitleUrl = URL.createObjectURL(new Blob([text], { type: 'text/vtt' }));
      const track = h('track', {
        kind: 'subtitles', srclang: caption.language.id, label: caption.language.label, src: this.subtitleUrl, default: true,
      });
      this.player.appendChild(track);
      const tracks = this.player.textTracks;
      if (tracks.length) tracks[0].mode = 'showing';
    } catch (err: unknown) {
      toast(`Couldn't load subtitles: ${messageOf(err)}`, 'error');
    }
  }

  // -------------------------------------------------------------------------
  // Position / seeking
  // -------------------------------------------------------------------------

  /** Current position in seconds. */
  private position(): number {
    return this.player.currentTime || 0;
  }

  private totalDuration(): number {
    const d = this.player.duration;
    return isFinite(d) && d > 0 ? d : this.video.duration || 0;
  }

  /** Jumps to a position. */
  private seekTo(t: number): void {
    if (this.video.isLive) return;
    const d = this.totalDuration();
    const target = Math.max(0, d ? Math.min(t, d - 1) : t);
    try {
      this.player.currentTime = target;
    } catch (e) { /* not seekable yet */ }
    // hls.js lands where asked; the TV's own player and files may not.
    if (!this.engine) this.verifySeek(target);
    this.lastPos = null; // a jump is not watching
    this.drawTime(target);
  }

  /**
   * Checks that a seek really landed. A file or the TV's own HLS player can
   * get stuck, or quietly start again from 0, on a jump into a long video.
   * The seek is tried once more; then the player switches to another kind
   * of source (hls.js first) at the target.
   * @param target   seconds
   * @param retried  true on the second check
   */
  private verifySeek(target: number, retried?: boolean): void {
    window.clearTimeout(this.verifyTimer);
    if (target < SEEK_TOLERANCE_S) return; // can't tell a failed seek from a short one
    const started = Date.now();
    const check = (): void => {
      if (this.destroyed) return;
      const v = this.player;
      if (v.seeking || v.readyState < 2) {
        // Still working on it: give it up to the start timeout.
        if (Date.now() - started < START_TIMEOUT_MS) {
          this.verifyTimer = window.setTimeout(check, 500);
          return;
        }
      } else if (Math.abs(this.position() - target) <= SEEK_TOLERANCE_S) {
        return;
      }
      if (!retried) {
        try {
          v.currentTime = target;
        } catch (e) { /* handled by the next check */ }
        this.verifySeek(target, true);
        return;
      }
      this.seekFailed(target);
    };
    this.verifyTimer = window.setTimeout(check, SEEK_CHECK_MS);
  }

  /** The source can't seek: carries on from `target` with another kind of source. */
  private seekFailed(target: number): void {
    const kind = this.sources[this.sourceIndex].kind;
    let index = -1;
    for (let i = 0; i < this.sources.length; i += 1) {
      if (i === this.sourceIndex || this.sources[i].kind === kind) continue;
      if (index < 0 || this.sources[i].kind === 'hlsjs') index = i;
    }
    if (index < 0) {
      toast('This video can’t jump to that point on this TV.', 'error');
      return;
    }
    toast(`Can't jump in ${this.sources[this.sourceIndex].label}. Switching to ${this.sources[index].label}.`);
    this.play(index, target);
  }

  private seekBy(delta: number): void {
    this.seekTo(this.position() + delta);
  }

  /**
   * Accumulates Left/Right presses and seeks once they stop, so holding the
   * key scrubs smoothly instead of firing dozens of network seeks.
   * @param direction  1 forward, -1 back
   * @param seconds    step size (default: the skip settings)
   */
  private nudge(direction: 1 | -1, seconds?: number): void {
    if (this.video.isLive) return;
    const s = getSettings();
    const step = direction > 0 ? (seconds || s.skipForward) : -(seconds || s.skipBack);
    const base = this.seekTarget === null ? this.position() : this.seekTarget;
    const d = this.totalDuration();
    this.seekTarget = Math.max(0, d ? Math.min(base + step, d - 1) : base + step);
    this.el.classList.add('seeking');
    this.drawSeek(this.seekTarget);
    window.clearTimeout(this.seekTimer);
    this.seekTimer = window.setTimeout(() => this.commitSeek(), SEEK_COMMIT_MS);
  }

  private commitSeek(): void {
    if (this.seekTarget === null) return;
    const t = this.seekTarget;
    this.seekTarget = null;
    this.el.classList.remove('seeking');
    this.seekTo(t);
  }

  // -------------------------------------------------------------------------
  // Events
  // -------------------------------------------------------------------------

  private onPlaying(): void {
    reportPlayback(true, this.player);
    this.reportMedia();
    window.clearTimeout(this.startTimer);
    this.el.classList.remove('buffering', 'paused');
    this.setPlayButton('pause', 'Pause');
    this.scheduleHide();
  }

  private onPause(): void {
    reportPlayback(false, this.player);
    this.reportMedia();
    this.el.classList.add('paused');
    this.setPlayButton('play', 'Play');
    this.showControls(true);
    this.saveProgress();
  }

  private setPlayButton(name: IconName, label: string): void {
    const first = this.playButton.firstChild;
    if (first) this.playButton.replaceChild(icon(name), first);
    const text = this.playButton.lastChild;
    if (text) text.textContent = label;
  }

  private onEnded(): void {
    reportPlayback(false, this.player);
    this.saveProgress();
    const next = this.queuedVideo(1);
    if (next) {
      toast(`Up next: ${next.name}`);
      this.nextTimer = window.setTimeout(() => this.playQueued(this.queueIndex + 1), NEXT_DELAY_MS);
      return;
    }
    this.showControls(true);
  }

  private onTime(): void {
    const pos = this.position();
    if (this.lastPos !== null && !this.player.paused) {
      const delta = pos - this.lastPos;
      // Only count normal playback, not jumps.
      if (delta > 0 && delta < 2) this.unsaved += delta;
    }
    this.lastPos = pos;
    if (this.seekTarget === null) this.drawTime(pos);
    if (this.unsaved >= SAVE_EVERY_S) this.saveProgress();
  }

  /** Saves the position to the watch history (not for live streams). */
  private saveProgress(): void {
    if (this.position() < 1) return;
    this.unsaved = 0;
    this.reportToInstance();
    if (this.video.isLive) return;
    recordProgress(this.video, this.position(), this.totalDuration());
  }

  /**
   * Tells the instance the video is being watched, as PeerTube's own player
   * does: it counts the view and, when signed in (to the instance the video
   * was loaded from), keeps the position in the account's watch history.
   * Failures are ignored: this must never get in the way of watching.
   */
  private reportToInstance(): void {
    const d = this.details;
    if (!d) return;
    const pos = this.position();
    const done = (): void => undefined;
    if (isSignedIn() && this.base === instanceUrl()) reportWatching(d.id, pos).then(done, done);
    else reportView(d.id, pos, this.base).then(done, done);
  }

  private togglePlay(): void {
    if (this.player.paused) {
      const p = this.player.play();
      if (p && p.catch) p.catch(() => undefined);
    } else {
      this.player.pause();
    }
  }

  // -------------------------------------------------------------------------
  // Drawing
  // -------------------------------------------------------------------------

  private drawTime(pos: number): void {
    if (this.video.isLive) {
      this.timeNow.textContent = '';
      return;
    }
    const d = this.totalDuration();
    const pct = d ? Math.min(100, (pos / d) * 100) : 0;
    this.played.style.width = `${pct}%`;
    this.osdPlayed.style.width = `${pct}%`;
    this.timeNow.textContent = formatDuration(pos);
    this.timeEnd.textContent = formatDuration(d);
  }

  private drawSeek(t: number): void {
    const d = this.totalDuration();
    const pct = d ? Math.min(100, (t / d) * 100) : 0;
    this.seekMark.style.left = `${pct}%`;
    this.osdSeek.style.left = `${pct}%`;
    const pairs: Array<[HTMLElement, HTMLElement]> = [[this.seekFrame, this.seekTime], [this.osdFrame, this.osdTime]];
    for (const [frame, time] of pairs) {
      time.textContent = formatDuration(t);
      const preview = time.parentElement;
      if (!preview || !preview.parentElement) continue;
      const hasFrame = !!this.seekPreview && this.seekPreview.apply(frame, t);
      preview.classList.toggle('no-frame', !hasFrame);
      // Centre the preview over the position, but keep it on screen.
      const trackWidth = preview.parentElement.clientWidth;
      const half = preview.offsetWidth / 2;
      preview.style.left = `${Math.max(half, Math.min(trackWidth - half, (pct / 100) * trackWidth))}px`;
    }
    this.timeNow.textContent = formatDuration(t);
  }

  private drawBuffered(): void {
    const v = this.player;
    const d = this.totalDuration();
    if (!d || !v.buffered || !v.buffered.length) return;
    const end = v.buffered.end(v.buffered.length - 1);
    this.buffered.style.width = `${Math.min(100, (end / d) * 100)}%`;
  }

  // -------------------------------------------------------------------------
  // Controls visibility
  // -------------------------------------------------------------------------

  private controlsVisible(): boolean {
    return this.el.classList.contains('show-controls');
  }

  /** Shows the controls; `stay` keeps them up (paused, errors). */
  private showControls(stay?: boolean): void {
    const wasVisible = this.controlsVisible();
    this.el.classList.add('show-controls');
    if (!wasVisible) {
      const f = getFocused();
      if (!f || !this.controls.contains(f)) focus(this.playButton, { scroll: false });
    }
    if (stay) window.clearTimeout(this.hideTimer);
    else this.scheduleHide();
  }

  private hideControls(): void {
    this.el.classList.remove('show-controls');
  }

  private scheduleHide(): void {
    window.clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => {
      if (!this.player.paused && !this.el.classList.contains('failed')) this.hideControls();
    }, HIDE_CONTROLS_MS);
  }

  // -------------------------------------------------------------------------
  // Media notification, lock screen and headset buttons (Android)
  // -------------------------------------------------------------------------

  /** Shows the notification for this video, and takes its buttons. */
  private startMedia(v: VideoDetails): void {
    if (!isAndroidHost()) return;
    startMediaSession({
      title: v.name,
      artist: actorName(v.channel),
      artwork: thumbnailUrl(v, 640) || '',
      duration: v.isLive ? 0 : v.duration,
      live: !!v.isLive,
      hasPrevious: !!this.queuedVideo(-1),
      hasNext: !!this.queuedVideo(1),
      background: getSettings().backgroundPlay,
    });
    this.stopMediaCommands = onMediaCommand((command, value) => this.onMediaCommand(command, value));
    this.reportMedia();
  }

  /** Tells the notification whether the video plays, and where it is. */
  private reportMedia(): void {
    if (!isAndroidHost()) return;
    updateMediaSession(!this.player.paused, this.position(), this.video.isLive ? 0 : this.totalDuration(), this.player.playbackRate);
  }

  /** A button of the notification, the lock screen or a headset. */
  private onMediaCommand(command: MediaCommand, value: number): void {
    switch (command) {
      case 'play':
        if (this.player.paused) this.togglePlay();
        break;
      case 'pause':
        this.player.pause();
        break;
      case 'toggle':
        this.togglePlay();
        break;
      case 'back':
        this.seekBy(-getSettings().skipBack);
        break;
      case 'forward':
        this.seekBy(getSettings().skipForward);
        break;
      case 'previous':
        this.skipQueued(-1);
        break;
      case 'next':
        this.skipQueued(1);
        break;
      case 'seek':
        this.seekTo(value);
        break;
      default:
        break;
    }
  }

  // -------------------------------------------------------------------------
  // Picture-in-picture (Android)
  // -------------------------------------------------------------------------

  /** Small window: only the video, playing on, over other apps. */
  private shrink(): void {
    this.hideControls();
    enterPip();
  }

  // -------------------------------------------------------------------------
  // Touch and pointer (phones, tablets, the Magic Remote's pointer)
  // -------------------------------------------------------------------------

  /**
   * - A tap on the picture shows the controls, or hides them while playing.
   * - A double tap on the left or right third seeks back or forward (more
   *   taps add up, as Left/Right do).
   * - A tap on the seek bar jumps there; dragging along it scrubs, with the
   *   preview frame, and jumps when the finger lifts.
   * Taps on buttons are left to the focus engine (they select the button).
   */
  private listenToPointer(): void {
    let lastTap = 0;
    let lastSide = 0;
    /** Whether the controls showed before the first tap of a double tap. */
    let controlsBefore = false;
    /** Seconds skipped by the taps in a row so far, for the bubble. */
    let skipped = 0;

    /** A tap (or click) at x on the picture, not on a control. */
    const tap = (x: number): void => {
      const third = this.el.clientWidth / 3;
      const side = x < third ? -1 : x > third * 2 ? 1 : 0;
      const now = Date.now();
      if (side !== 0 && side === lastSide && now - lastTap < DOUBLE_TAP_MS && !this.video.isLive) {
        // Second (third…) tap on a side: skip, and undo what the first did.
        if (controlsBefore) this.showControls();
        else this.hideControls();
        const s = getSettings();
        skipped += side > 0 ? s.skipForward : s.skipBack;
        this.nudge(side > 0 ? 1 : -1);
        this.showSkipBubble(side, skipped);
        lastTap = now;
        return;
      }
      lastTap = now;
      lastSide = side;
      skipped = 0;
      controlsBefore = this.controlsVisible();
      if (controlsBefore && !this.player.paused) this.hideControls();
      else this.showControls();
    };
    /** True when the event is on a control, which the focus engine handles. */
    const onControl = (target: EventTarget | null): boolean =>
      !(target instanceof Element) || !!target.closest('.focusable, .progress');

    // Touch: handled at touchend, which also stops the browser's own
    // (delayed) click, so quick double taps register reliably.
    let touchStart: { x: number; y: number; t: number } | null = null;
    this.el.addEventListener('touchstart', (e: TouchEvent) => {
      touchStart = e.touches.length === 1 && !onControl(e.target)
        ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() }
        : null;
    }, { passive: true });
    this.el.addEventListener('touchend', (e: TouchEvent) => {
      const start = touchStart;
      touchStart = null;
      if (!start || this.destroyed || e.changedTouches.length !== 1) return;
      const t = e.changedTouches[0];
      // A swipe or a long press is not a tap.
      if (Math.abs(t.clientX - start.x) > 20 || Math.abs(t.clientY - start.y) > 20 || Date.now() - start.t > 500) return;
      e.preventDefault();
      tap(t.clientX);
    });
    // Mouse and the Magic Remote's pointer.
    this.el.addEventListener('click', (e: MouseEvent) => {
      if (this.destroyed || onControl(e.target)) return;
      tap(e.clientX);
    });

    const bar = this.progress;
    /** The position under a point of the seek bar, in seconds. */
    const timeAt = (clientX: number): number => {
      const track = bar.getBoundingClientRect();
      const fraction = Math.max(0, Math.min(1, (clientX - track.left) / (track.width || 1)));
      return fraction * this.totalDuration();
    };
    // A click (mouse, Magic Remote, or a tap that didn't move) jumps; it
    // doesn't reach the focus engine, where OK on the bar means play/pause.
    bar.addEventListener('click', (e: MouseEvent) => {
      e.stopPropagation();
      this.scheduleHide();
      this.seekTo(timeAt(e.clientX));
    });
    let dragging = false;
    bar.addEventListener('touchstart', (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      dragging = true;
      window.clearTimeout(this.hideTimer);
      window.clearTimeout(this.seekTimer);
      this.seekTarget = timeAt(e.touches[0].clientX);
      this.el.classList.add('seeking');
      this.drawSeek(this.seekTarget);
    }, { passive: true });
    bar.addEventListener('touchmove', (e: TouchEvent) => {
      if (!dragging || e.touches.length !== 1) return;
      e.preventDefault(); // the page must not scroll under the finger
      this.seekTarget = timeAt(e.touches[0].clientX);
      this.drawSeek(this.seekTarget);
    }, { passive: false });
    const end = (): void => {
      if (!dragging) return;
      dragging = false;
      this.commitSeek();
      this.scheduleHide();
    };
    bar.addEventListener('touchend', end);
    bar.addEventListener('touchcancel', () => {
      dragging = false;
      this.seekTarget = null;
      this.el.classList.remove('seeking');
    });
  }

  /**
   * The bubble on the side of a double tap: "− 10 s" or "+ 30 s", growing
   * with each tap, fading out shortly after the last.
   */
  private showSkipBubble(side: -1 | 1, seconds: number): void {
    let bubble = this.el.querySelector<HTMLElement>('.tap-skip');
    if (!bubble) {
      bubble = h('div', { class: 'tap-skip' });
      this.el.appendChild(bubble);
    }
    bubble.className = `tap-skip ${side > 0 ? 'right' : 'left'} on`;
    bubble.textContent = `${side > 0 ? '+' : '−'} ${seconds} s`;
    window.clearTimeout(this.bubbleTimer);
    const el = bubble;
    this.bubbleTimer = window.setTimeout(() => el.classList.remove('on'), 700);
  }

  // -------------------------------------------------------------------------
  // Keys
  // -------------------------------------------------------------------------

  override onKey(e: KeyboardEvent): boolean {
    const k = e.keyCode;
    switch (k) {
      case KEY.PLAY:
        if (this.player.paused) this.togglePlay();
        return true;
      case KEY.PAUSE:
        this.player.pause();
        return true;
      case KEY.PLAY_PAUSE:
      case KEY.SPACE:
      case KEY.YELLOW:
        this.togglePlay();
        return true;
      case KEY.STOP:
        this.player.pause();
        if (this.router) this.router.back();
        return true;
      case KEY.FAST_FORWARD:
        this.nudge(1);
        return true;
      case KEY.REWIND:
        this.nudge(-1);
        return true;
      case KEY.CHANNEL_UP:
        this.nudge(1, CHANNEL_SEEK_S);
        return true;
      case KEY.CHANNEL_DOWN:
        this.nudge(-1, CHANNEL_SEEK_S);
        return true;
      case KEY.RED:
        this.seekTo(0);
        return true;
      case KEY.GREEN:
        this.skipQueued(-1);
        return true;
      case KEY.BLUE:
        this.skipQueued(1);
        return true;
      default:
        break;
    }
    if (isBack(e)) return false; // handled by onBack

    if (!this.controlsVisible()) {
      if (k === KEY.LEFT) this.nudge(-1);
      else if (k === KEY.RIGHT) this.nudge(1);
      else if (k === KEY.ENTER) {
        this.togglePlay();
        this.showControls();
      } else if (k === KEY.UP || k === KEY.DOWN) this.showControls();
      return true;
    }

    // Controls visible: any key keeps them up a little longer.
    this.scheduleHide();
    if (getFocused() === this.progress && (k === KEY.LEFT || k === KEY.RIGHT)) {
      this.nudge(k === KEY.RIGHT ? 1 : -1);
      return true;
    }
    return false; // normal navigation between buttons
  }

  override onBack(): boolean {
    if (this.nextTimer) {
      // Back during "Up next": stay on this video.
      window.clearTimeout(this.nextTimer);
      this.nextTimer = 0;
      return true;
    }
    if (this.seekTarget !== null) {
      // Cancel a pending seek.
      window.clearTimeout(this.seekTimer);
      this.seekTarget = null;
      this.el.classList.remove('seeking');
      this.drawTime(this.position());
      return true;
    }
    if (this.controlsVisible() && !this.player.paused) {
      this.hideControls();
      return true;
    }
    return false;
  }
}
