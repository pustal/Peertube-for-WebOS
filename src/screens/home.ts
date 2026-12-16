/**
 * Home: a "marquee" at the top that describes the highlighted card, and
 * rows of videos below it.
 */
import { Screen } from '../ui/router';
import { clear, h } from '../util/dom';
import { createRow, type Row } from '../ui/row';
import {
  actorName, cardItem, isOnAir, playlistCard, videoCard,
} from '../ui/cards';
import {
  ensureVisible, focusFirst, getFocused, userActions,
} from '../nav/focus';
import { bindImage } from '../cache/imageCache';
import { listPlaylists, listVideos, type ListOptions } from '../api/peertube';
import { playlistThumbnailUrl, thumbnailUrl } from '../api/media';
import type { Video, VideoPlaylist } from '../api/types';
import { continueWatching, resumePosition } from '../history';
import { followingFeed } from '../api/feed';
import { subscriptionVideos, watchHistory } from '../api/account';
import { isSignedIn } from '../api/auth';
import { followedChannels } from '../following';
import { getServerConfig } from '../session';
import {
  countLabel, formatDuration, markdownToText, timeAgo,
} from '../util/format';

/** Videos per row. */
const ROW_SIZE = 20;
/** Marquee updates wait this long, so holding an arrow key doesn't load every backdrop. */
const MARQUEE_DELAY_MS = 180;

/** Most videos in "Continue watching". */
const RESUME_ROW_SIZE = 20;

/**
 * Partly watched videos: the account's (any device) when signed in, then
 * the ones saved on this TV that the account doesn't list.
 */
async function continueWatchingVideos(): Promise<Video[]> {
  let fromAccount: Video[] = [];
  if (isSignedIn()) {
    try {
      fromAccount = (await watchHistory({ start: 0, count: 40 })).data.filter((v) => !v.isLive && resumePosition(v) > 0);
    } catch (e) { /* the TV's list alone */ }
  }
  const seen: Record<string, true> = {};
  for (const v of fromAccount) seen[v.uuid] = true;
  const local = continueWatching().map((e) => e.video).filter((v) => !seen[v.uuid]);
  return fromAccount.concat(local).slice(0, RESUME_ROW_SIZE);
}

/**
 * The newest videos of the account's subscriptions (when signed in) and of
 * the channels followed on the TV, merged by date.
 * @param count  how many to return
 */
async function followedVideos(count: number): Promise<Video[]> {
  const parts: Array<Promise<Video[]>> = [];
  if (isSignedIn()) parts.push(subscriptionVideos({ start: 0, count }).then((r) => r.data, () => []));
  if (followedChannels().length) parts.push(followingFeed().catch(() => []));
  const lists = await Promise.all(parts);
  const seen: Record<string, true> = {};
  const all: Video[] = [];
  for (const list of lists) {
    for (const v of list) {
      if (seen[v.uuid]) continue;
      seen[v.uuid] = true;
      all.push(v);
    }
  }
  all.sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());
  return all.slice(0, count);
}

export class HomeScreen extends Screen {
  private readonly marquee: HTMLElement;
  private readonly marqueeImg: HTMLImageElement;
  private readonly marqueeTitle: HTMLElement;
  private readonly marqueeMeta: HTMLElement;
  private readonly marqueeText: HTMLElement;
  private readonly rows: HTMLElement;
  private marqueeTimer = 0;
  /** Holds the "Continue watching" row, rebuilt when coming back to Home. */
  private readonly resumeHolder: HTMLElement;
  /** The resume list the row was last built from (uuid:position pairs). */
  private resumeKey = '';

  constructor() {
    super();
    this.section = 'home';
    this.el.classList.add('screen-home');
    // Rows align below the marquee (marquee height = 46% of the screen).
    this.el.setAttribute('data-scroll-top', '0.5');

    this.marqueeImg = h('img', { class: 'marquee-img', alt: '' });
    this.marqueeTitle = h('h1', { class: 'marquee-title' });
    this.marqueeMeta = h('div', { class: 'marquee-meta' });
    this.marqueeText = h('p', { class: 'marquee-text' });
    this.marquee = h('div', { class: 'marquee' }, [
      h('div', { class: 'marquee-art' }, this.marqueeImg),
      h('div', { class: 'marquee-copy' }, [this.marqueeTitle, this.marqueeMeta, this.marqueeText]),
    ]);
    this.rows = h('div', { class: 'home-rows' });
    this.resumeHolder = h('div', { class: 'row-holder' });
    this.el.appendChild(this.marquee);
    this.el.appendChild(this.rows);
  }

  override mount(): void {
    const onFocusItem = (card: HTMLElement): void => this.showInMarquee(card);
    const videoRow = (title: string, opts: Omit<ListOptions, 'start' | 'count'>, filter?: (v: Video) => boolean): Row => createRow<Video>({
      title,
      kind: 'video',
      render: (v) => videoCard(v),
      onFocusItem,
      load: () => listVideos(Object.assign({ start: 0, count: ROW_SIZE }, opts))
        .then((r) => (filter ? r.data.filter(filter) : r.data)),
    });

    const cfg = getServerConfig();
    const instanceName = cfg ? cfg.instance.name : 'this instance';
    const rows: Row[] = [
      { el: this.resumeHolder, ready: this.renderResumeRow() },
      createRow<Video>({
        title: 'From channels you follow',
        kind: 'video',
        render: (v) => videoCard(v),
        onFocusItem,
        // Empty (and hidden) until a channel is followed or subscribed to.
        load: () => followedVideos(ROW_SIZE),
      }),
      videoRow('Live now', { sort: '-publishedAt', live: true }, isOnAir),
      videoRow('Trending', { sort: '-trending' }),
      videoRow('Recently added', { sort: '-publishedAt' }),
      videoRow(`From ${instanceName}`, { sort: '-publishedAt', scope: 'local' }),
      videoRow('Most liked', { sort: '-likes' }),
      createRow<VideoPlaylist>({
        title: 'Playlists',
        kind: 'playlist',
        render: (p) => playlistCard(p),
        onFocusItem,
        // Empty playlists are left out: there is nothing to play.
        load: () => listPlaylists({ start: 0, count: ROW_SIZE }).then((r) => r.data.filter((p) => p.videosLength > 0)),
      }),
    ];
    for (const r of rows) this.rows.appendChild(r.el);

    // Highlight the first row (in screen order) that has content, unless
    // the user already moved somewhere (e.g. into the sidebar) meanwhile.
    const actionsBefore = userActions();
    (async () => {
      for (const r of rows) {
        const n = await r.ready; // eslint-disable-line no-await-in-loop
        if (!n) continue;
        if (this.isTop() && userActions() === actionsBefore) focusFirst(r.el);
        break;
      }
    })();
    Promise.all(rows.map((r) => r.ready)).then((counts) => {
      if (this.destroyed || !counts.every((n) => !n)) return;
      this.rows.appendChild(h('div', { class: 'grid-empty' }, `${instanceName} has no public videos yet. Try another instance in Settings.`));
    });
  }

  override focusDefault(): void {
    focusFirst(this.rows);
  }

  /**
   * (Re)builds "Continue watching": the account's partly watched videos
   * (from any device) when signed in, then those saved on this TV. Built
   * off screen and swapped in when ready, so it doesn't flicker; skipped
   * when nothing changed.
   * @returns the number of videos in it
   */
  private async renderResumeRow(): Promise<number> {
    const videos = await continueWatchingVideos();
    if (this.destroyed) return 0;
    const key = videos.map((v) => `${v.uuid}:${resumePosition(v)}`).join(',');
    if (key === this.resumeKey && this.resumeHolder.firstChild) return videos.length;
    this.resumeKey = key;
    const row = createRow<Video>({
      title: 'Continue watching',
      kind: 'video',
      render: (v) => videoCard(v),
      onFocusItem: (card) => this.showInMarquee(card),
      items: videos,
    });
    const focused = getFocused();
    const hadFocus = !!focused && this.resumeHolder.contains(focused);
    clear(this.resumeHolder);
    this.resumeHolder.appendChild(row.el);
    // The highlighted card was replaced: highlight the new row (or the next one).
    if (hadFocus) {
      if (!focusFirst(this.resumeHolder)) focusFirst(this.rows);
    } else if (focused && this.rows.contains(focused) && this.isTop()) {
      // A row appeared above the highlight: scroll it back into place.
      ensureVisible(focused);
    }
    return videos.length;
  }

  /** Back from a video: the resume points may have changed. */
  override onShow(): void {
    this.renderResumeRow();
  }

  /** Updates the marquee for the highlighted card, after a short pause. */
  private showInMarquee(card: HTMLElement): void {
    window.clearTimeout(this.marqueeTimer);
    this.marqueeTimer = window.setTimeout(() => this.renderMarquee(card), MARQUEE_DELAY_MS);
  }

  private renderMarquee(card: HTMLElement): void {
    const item = cardItem(card);
    if (!item || this.destroyed) return;
    let title: string;
    let meta: Array<string | null>;
    let text: string;
    let image: string | null;
    if (item.kind === 'video') {
      const v = item.video;
      title = v.name;
      meta = [
        actorName(v.channel),
        v.isLive ? 'Live' : formatDuration(v.duration),
        v.isLive ? null : countLabel(v.views, 'view'),
        timeAgo(v.publishedAt),
      ];
      text = markdownToText(v.truncatedDescription || v.description);
      // Backdrops are big; keep them in RAM only so they never use storage.
      image = thumbnailUrl(v, 960);
    } else if (item.kind === 'playlist') {
      const p = item.playlist;
      const owner = p.videoChannel || p.ownerAccount;
      title = p.displayName;
      meta = ['Playlist', owner ? actorName(owner) : null, countLabel(p.videosLength || 0, 'video'), timeAgo(p.updatedAt)];
      text = markdownToText(p.description);
      image = playlistThumbnailUrl(p, 960);
    } else {
      title = actorName(item.channel);
      meta = [item.channel.host, countLabel(item.channel.followersCount, 'follower')];
      text = markdownToText(item.channel.description);
      image = null;
    }
    this.marqueeTitle.textContent = title;
    clear(this.marqueeMeta);
    for (const m of meta) if (m) this.marqueeMeta.appendChild(h('span', null, m));
    this.marqueeText.textContent = text;
    this.marqueeImg.classList.remove('loaded');
    bindImage(this.marqueeImg, image, { width: 960, quality: 0.8, persist: false, eager: true });
  }

  override onHide(): void {
    window.clearTimeout(this.marqueeTimer);
  }
}

