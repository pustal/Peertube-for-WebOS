/**
 * Video page: backdrop, title and facts, Play / Resume, the channel, the
 * description, and more videos from the same channel.
 */
import { Screen } from '../ui/router';
import {
  clear, h, icon, type IconName,
} from '../util/dom';
import { meta } from '../nav/meta';
import { isSignedIn } from '../api/auth';
import {
  addToWatchLater, getRating, rate, removeFromWatchLater, watchLaterEntry, type Rating,
} from '../api/account';
import { createRow } from '../ui/row';
import { actorName, channelChip, isOnAir, videoCard } from '../ui/cards';
import { openItem } from '../ui/navigate';
import { openModal, toast } from '../ui/overlay';
import { focusFirst } from '../nav/focus';
import { bindImage } from '../cache/imageCache';
import { channelVideosAnywhere, instanceUrl, resolveVideo } from '../api/peertube';
import { shareLink, videoLink } from '../ui/share';
import { thumbnailUrl } from '../api/media';
import { messageOf } from '../api/client';
import { saveToPlaylist } from '../ui/saveToPlaylist';
import { openComments } from '../ui/comments';
import { commentsOpen } from '../api/comments';
import type { Video, VideoDetails } from '../api/types';
import { resumePosition } from '../history';
import {
  countLabel, formatDate, formatDuration, markdownToText, shortCount,
} from '../util/format';

/** Descriptions longer than this (characters) get a "Full description" button. */
const LONG_DESCRIPTION = 420;

export class VideoScreen extends Screen {
  private readonly preview: Video;
  private details: VideoDetails | null = null;
  /** The instance the video was loaded from (another one for Sepia Search results). */
  private base = instanceUrl();
  private readonly backdrop: HTMLImageElement;
  private readonly body: HTMLElement;
  private actions: HTMLElement;
  /** Open the comments once the video is loaded (from a comment notification). */
  private showComments: boolean;

  /**
   * @param video  at least what a card knows; shown while the rest loads
   * @param opts.showComments  open the comments panel as soon as it can be
   */
  constructor(video: Video, opts?: { showComments?: boolean }) {
    super();
    this.preview = video;
    this.showComments = !!(opts && opts.showComments);
    this.el.classList.add('screen-detail', 'screen-video');
    this.el.setAttribute('data-scroll-top', '0.1');
    this.backdrop = h('img', { class: 'detail-backdrop-img', alt: '' });
    this.body = h('div', { class: 'detail-body' });
    this.actions = h('div', { class: 'detail-actions nav-group' });
    this.el.appendChild(h('div', { class: 'detail-backdrop' }, this.backdrop));
    this.el.appendChild(this.body);
    this.renderHeader(video, true);
  }

  override async mount(): Promise<void> {
    try {
      const found = await resolveVideo(this.preview);
      this.details = found.video;
      this.base = found.base;
      if (this.destroyed) return;
      this.render(this.details);
      if (this.showComments) {
        this.showComments = false;
        if (!commentsOpen(this.details)) toast('Comments are turned off for this video.');
        else if (this.isTop()) openComments(this.details, this.base);
      }
    } catch (err: unknown) {
      if (this.destroyed) return;
      clear(this.actions);
      this.body.appendChild(h('div', { class: 'grid-empty' }, `Couldn't load the video: ${messageOf(err)}`));
    }
  }

  /** Coming back from the player: the resume point has changed. */
  override onShow(): void {
    if (this.details) this.updateActions(this.details);
  }

  /** Title block and backdrop; `partial` = only card data is known so far. */
  private renderHeader(v: Video, partial: boolean): void {
    const facts = [
      actorName(v.channel),
      v.isLive ? (isOnAir(v) ? 'Live now' : 'Live stream (offline)') : formatDuration(v.duration),
      v.isLive ? null : countLabel(v.views, 'view'),
      formatDate(v.originallyPublishedAt || v.publishedAt),
      v.likes ? countLabel(v.likes, 'like') : null,
    ].filter((s): s is string => !!s);

    clear(this.body);
    this.body.appendChild(h('div', { class: 'detail-head' }, [
      h('h1', { class: 'detail-title' }, v.name),
      h('div', { class: 'detail-facts' }, facts.map((f) => h('span', null, f))),
    ]));
    this.actions = h('div', { class: 'detail-actions nav-group' });
    this.body.appendChild(this.actions);
    if (partial) this.actions.appendChild(h('div', { class: 'button focusable disabled' }, [icon('play'), 'Loading…']));
    // Backdrops are big; keep them in RAM only so they never use storage.
    bindImage(this.backdrop, thumbnailUrl(v, 1280), {
      width: 1280, quality: 0.8, persist: false, eager: true,
    });
  }

  private render(v: VideoDetails): void {
    this.renderHeader(v, false);
    this.updateActions(v);
    this.addAccountButtons(v);

    if (commentsOpen(v)) {
      this.actions.appendChild(h('div', {
        class: 'button ghost focusable extra', onSelect: () => openComments(v, this.base),
      }, [icon('comment'), 'Comments']));
    }
    this.actions.appendChild(h('div', {
      class: 'button ghost focusable extra', onSelect: () => shareLink(v.name, videoLink(v, this.base)),
    }, [icon('share'), 'Share']));
    const description = markdownToText(v.description || v.truncatedDescription);
    if (description) {
      this.body.appendChild(h('p', { class: 'detail-text' }, description));
      if (description.length > LONG_DESCRIPTION) {
        this.actions.appendChild(h('div', {
          class: 'button ghost focusable extra', onSelect: () => showText(v.name, description),
        }, [icon('info'), 'Full description']));
      }
    }

    const info = [
      v.category && v.category.id !== null ? v.category.label : null,
      v.language && v.language.id ? v.language.label : null,
      v.licence && v.licence.id !== null ? v.licence.label : null,
      v.nsfw ? 'Sensitive content' : null,
      v.tags && v.tags.length ? v.tags.map((t) => `#${t}`).join(' ') : null,
    ].filter((s): s is string => !!s);
    if (info.length) this.body.appendChild(h('div', { class: 'detail-tech' }, info.map((t) => h('span', null, t))));

    this.body.appendChild(h('section', { class: 'chip-section', 'data-scroll': 'align' }, [
      h('h2', { class: 'row-title' }, 'Channel'),
      h('div', { class: 'chip-list nav-group' }, [channelChip(v.channel)]),
    ]));

    const more = createRow<Video>({
      title: `More from ${actorName(v.channel)}`,
      kind: 'video',
      render: (x) => videoCard(x),
      load: () => channelVideosAnywhere(v.channel, '-publishedAt', { start: 0, count: 20 }, this.base)
        .then((r) => r.data.filter((x) => x.uuid !== v.uuid)),
    });
    this.body.appendChild(more.el);
    if (this.isTop()) this.focusDefault();
  }

  /** (Re)builds Play / Resume from the saved position. */
  private updateActions(v: VideoDetails): void {
    // Keep extra buttons (Full description) after Play.
    const extras = Array.from(this.actions.querySelectorAll<HTMLElement>('.extra'));
    clear(this.actions);
    const playable = (v.streamingPlaylists && v.streamingPlaylists.length) || (v.files && v.files.length);
    if (!playable) {
      this.actions.appendChild(h('div', { class: 'detail-note' }, v.isLive
        ? 'This live stream is not on air right now.'
        : 'This video is not ready to play yet (the instance may still be processing it).'));
      return;
    }
    const resume = v.isLive ? 0 : resumePosition(v);
    if (resume) {
      this.actions.appendChild(h('div', {
        class: 'button primary focusable',
        'data-autofocus': true,
        onSelect: () => openItem('player', { video: v, start: resume, base: this.base }),
      }, [icon('play'), `Resume from ${formatDuration(resume)}`]));
    }
    this.actions.appendChild(h('div', {
      class: 'button' + (resume ? ' ghost' : ' primary') + ' focusable',
      'data-autofocus': resume ? null : true,
      onSelect: () => openItem('player', { video: v, start: 0, base: this.base }),
    }, [icon(resume ? 'restart' : 'play'), resume ? 'Play from start' : (v.isLive ? 'Watch live' : 'Play')]));
    for (const e of extras) this.actions.appendChild(e);
    if (this.isTop()) focusFirst(this.actions);
  }

  /**
   * Like, Dislike and Watch later, when signed in. Only for videos loaded
   * from the current instance: the account lives there, and the video ids
   * the buttons use are that instance's.
   */
  private addAccountButtons(v: VideoDetails): void {
    if (!isSignedIn() || this.base !== instanceUrl() || v.isLive && !isOnAir(v)) return;
    let rating: Rating = 'none';
    let laterEntry: number | null = null;
    let likes = v.likes;
    let dislikes = v.dislikes || 0;
    const like = h('div', { class: 'button ghost focusable extra' });
    const dislike = h('div', { class: 'button ghost focusable extra' });
    const later = h('div', { class: 'button ghost focusable extra' });
    const save = h('div', { class: 'button ghost focusable extra', onSelect: () => saveToPlaylist(v.id) }, [icon('list'), 'Save']);
    const draw = (): void => {
      const set = (el: HTMLElement, name: IconName, text: string, on: boolean): void => {
        el.innerHTML = '';
        el.classList.toggle('toggle', true);
        el.classList.toggle('on', on);
        el.appendChild(icon(name));
        el.appendChild(document.createTextNode(text));
      };
      set(like, 'thumbUp', shortCount(likes), rating === 'like');
      set(dislike, 'thumbDown', shortCount(dislikes), rating === 'dislike');
      set(later, laterEntry === null ? 'clock' : 'check', laterEntry === null ? 'Watch later' : 'In Watch later', laterEntry !== null);
    };
    const setRating = async (next: Rating): Promise<void> => {
      const target: Rating = rating === next ? 'none' : next;
      try {
        await rate(v.id, target);
        // Keep the counts in step without reloading the video.
        if (rating === 'like') likes -= 1;
        if (rating === 'dislike') dislikes -= 1;
        if (target === 'like') likes += 1;
        if (target === 'dislike') dislikes += 1;
        rating = target;
        draw();
      } catch (err: unknown) {
        toast(`Couldn't rate the video: ${messageOf(err)}`, 'error');
      }
    };
    meta(like).onSelect = () => setRating('like');
    meta(dislike).onSelect = () => setRating('dislike');
    meta(later).onSelect = async () => {
      try {
        if (laterEntry === null) {
          await addToWatchLater(v.id);
          laterEntry = await watchLaterEntry(v.id);
          toast('Added to Watch later');
        } else {
          await removeFromWatchLater(laterEntry);
          laterEntry = null;
          toast('Removed from Watch later');
        }
        draw();
      } catch (err: unknown) {
        toast(`Couldn't change Watch later: ${messageOf(err)}`, 'error');
      }
    };
    draw();
    for (const b of [like, dislike, later, save]) this.actions.appendChild(b);
    // The current state, in the background.
    getRating(v.id).then((r) => {
      rating = r;
      draw();
    }, () => undefined);
    watchLaterEntry(v.id).then((e) => {
      laterEntry = e;
      draw();
    }, () => undefined);
  }

  override focusDefault(): void {
    if (!focusFirst(this.actions)) focusFirst(this.el);
  }
}

/**
 * Shows a long text in a dialog. Each paragraph is a stop for the
 * highlight, so Up/Down scroll through it with the remote.
 */
function showText(title: string, text: string): void {
  const paragraphs = text.split(/\n{2,}/).map((p) => h('p', { class: 'long-text-par focusable' }, p));
  const close = openModal(h('div', { class: 'dialog-panel long-text' }, [
    h('h2', { class: 'dialog-title' }, title),
    h('div', { class: 'long-text-body scroll-y' }, paragraphs),
    h('div', { class: 'dialog-actions' }, h('div', { class: 'button ghost focusable', onSelect: () => close() }, 'Close')),
  ]));
}
