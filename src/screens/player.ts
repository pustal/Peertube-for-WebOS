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
 * - Colour buttons: Red start over, Yellow play/pause
 * - Back: hide the controls, or leave the player
 *
 * Sources: see player/sources.ts. When one fails, the next is tried from the
 * same position; Quality lists them all.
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
import { getSettings } from '../settings';
import {
  absolute, getCaptions, instanceUrl, resolveVideo,
} from '../api/peertube';
import { SeekPreview } from '../player/seekPreview';
import { messageOf } from '../api/client';
import type { Video, VideoCaption, VideoDetails } from '../api/types';
import {
  allSources, buildSources, canPlayHls, type Source,
} from '../player/sources';
import { recordProgress } from '../history';

const HIDE_CONTROLS_MS = 5000;
const SEEK_COMMIT_MS = 700;
/** Save progress after this many seconds of watching. */
const SAVE_EVERY_S = 15;
/** A source that hasn't started after this long counts as failed. */
const START_TIMEOUT_MS = 20000;
/** Seconds Channel up/down jump forward/back. */
const CHANNEL_SEEK_S = 60;
/** Playback speeds offered. */
const SPEEDS: readonly number[] = [0.5, 0.75, 1, 1.25, 1.5, 2];

/** True when a video object already carries its streams (it came from the video page). */
function hasStreams(v: Video): v is VideoDetails {
  const d = v as Partial<VideoDetails>;
  return Array.isArray(d.streamingPlaylists) || Array.isArray(d.files);
}

export class PlayerScreen extends Screen {
  private video: Video;
  private details: VideoDetails | null = null;
  private readonly startAt: number;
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
  private captions: VideoCaption[] = [];
  /** Language id of the subtitles on screen ('' = off). */
  private subtitleChoice = '';
  private subtitleUrl: string | null = null;

  /** Seconds watched since the last save (only normal playback counts). */
  private unsaved = 0;
  private lastPos: number | null = null;

  /** Where pending Left/Right presses will seek to, or null. */
  private seekTarget: number | null = null;
  private seekTimer = 0;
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
  private readonly captionsButton: HTMLElement;
  private readonly onVisibility: () => void;

  /**
   * @param opts.video  the video (a card's data is enough; details load here)
   * @param opts.start  seconds to start at
   * @param opts.base   the instance the video came from (default: the current one)
   */
  constructor(opts: { video: Video; start: number; base?: string }) {
    super();
    this.fullscreen = true;
    this.video = opts.video;
    this.startAt = opts.start || 0;
    this.base = opts.base || instanceUrl();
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
    const live = this.video.isLive;
    const controlsRow = h('div', { class: 'controls-row nav-group', 'data-no-memory': true }, [
      live ? null : this.ctrl('restart', 'Start over', () => this.seekTo(0), 'red'),
      live ? null : this.ctrl('back10', 'Back', () => this.seekBy(-getSettings().skipBack)),
      this.playButton,
      live ? null : this.ctrl('fwd30', 'Forward', () => this.seekBy(getSettings().skipForward)),
      this.captionsButton,
      this.ctrl('quality', 'Quality', () => this.pickSource()),
      live ? null : this.ctrl('speed', 'Speed', () => this.pickSpeed()),
    ]);
    this.title = h('div', { class: 'player-title' }, this.video.name);
    this.subtitle = h('div', { class: 'player-source' }, actorName(this.video.channel));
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
    on('waiting', () => this.el.classList.add('buffering'));
    on('canplay', () => this.el.classList.remove('buffering'));
    on('ended', () => this.onEnded());
    on('error', () => this.onError());
    on('progress', () => this.drawBuffered());
    on('durationchange', () => this.drawTime(this.position()));

    this.onVisibility = () => {
      if (document.hidden) {
        this.player.pause();
        this.saveProgress();
      }
    };
  }

  /**
   * A control button with an icon and a label under it.
   * @param colourKey  the remote's colour button that does the same; shown as a dot
   */
  private ctrl(iconName: IconName, label: string, fn: () => void, colourKey?: 'red' | 'yellow'): HTMLElement {
    const cls = `ctrl focusable${colourKey ? ` key-hint key-hint-${colourKey}` : ''}`;
    return h('div', { class: cls, onSelect: fn }, [icon(iconName), h('span', { class: 'ctrl-label' }, label)]);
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
        const found = await resolveVideo(this.video);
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

    const hls = canPlayHls(this.player);
    this.sources = buildSources(details, getSettings().quality, hls);
    if (!this.sources.length) {
      this.fail(details.isLive && !hls
        ? 'This TV can’t play live streams (HLS).'
        : 'This video has no stream this TV can play.');
      return;
    }
    this.play(0, this.startAt);
    this.loadCaptions(details);
    if (getSettings().seekPreview && !details.isLive) {
      this.seekPreview = new SeekPreview();
      this.seekPreview.load(details.uuid, this.base);
    }
  }

  override focusDefault(): void {
    focus(this.playButton, { scroll: false });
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

    const v = this.player;
    v.src = source.url;
    if (at > 0 && !this.video.isLive) {
      const seekWhenReady = (): void => {
        v.removeEventListener('loadedmetadata', seekWhenReady);
        if (this.destroyed) return;
        try {
          v.currentTime = at;
        } catch (e) { /* the TV refused: play from the start */ }
      };
      v.addEventListener('loadedmetadata', seekWhenReady);
    }
    const p = v.play();
    if (p && p.catch) p.catch(() => { /* real failures arrive as 'error' */ });

    window.clearTimeout(this.startTimer);
    this.startTimer = window.setTimeout(() => {
      if (v.readyState < 2) this.onError();
    }, START_TIMEOUT_MS);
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
    const list = allSources(this.details, canPlayHls(this.player));
    if (!list.length) return;
    const current = this.sources[this.sourceIndex];
    const url = await chooseOption({
      title: 'Quality',
      options: list.map((s) => ({ label: s.label, value: s.url })),
      selected: current ? current.url : undefined,
    });
    if (!url || (current && url === current.url)) return;
    const chosen = list.filter((s) => s.url === url)[0];
    // Keep the others as fallbacks.
    this.sources = [chosen].concat(this.sources.filter((s) => s.url !== url));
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
    this.lastPos = null; // a jump is not watching
    this.drawTime(target);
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
    window.clearTimeout(this.startTimer);
    this.el.classList.remove('buffering', 'paused');
    this.setPlayButton('pause', 'Pause');
    this.scheduleHide();
  }

  private onPause(): void {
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
    this.saveProgress();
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
    if (this.video.isLive || this.position() < 1) return;
    this.unsaved = 0;
    recordProgress(this.video, this.position(), this.totalDuration());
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
