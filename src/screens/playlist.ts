/**
 * Playlist page: thumbnail, name, channel, video count and description,
 * Play all and Shuffle, then the playlist's videos in order.
 *
 * Play all and Shuffle hand the player a queue (see screens/player.ts): it
 * goes on to the next video by itself, with Previous and Next in its
 * controls. Up to QUEUE_LIMIT videos are queued.
 */
import { Screen } from '../ui/router';
import { h, icon } from '../util/dom';
import { Grid } from '../ui/grid';
import { toast } from '../ui/overlay';
import { openItem } from '../ui/navigate';
import { actorName, lazyImage, videoCard } from '../ui/cards';
import { focusFirst } from '../nav/focus';
import { playlistVideos } from '../api/peertube';
import { playlistThumbnailUrl } from '../api/media';
import { messageOf } from '../api/client';
import type { Video, VideoPlaylist } from '../api/types';
import { countLabel, markdownToText, timeAgo } from '../util/format';

/** Most videos queued by Play all / Shuffle. */
const QUEUE_LIMIT = 200;
/** Videos asked per request when building the queue (the API's maximum is 100). */
const QUEUE_PAGE = 100;

export class PlaylistScreen extends Screen {
  private readonly playlist: VideoPlaylist;
  /** The instance that answered for the playlist's videos (set by the first page). */
  private base: string | undefined;
  private readonly grid: Grid<Video>;
  private readonly actions: HTMLElement;
  private busy = false;

  constructor(playlist: VideoPlaylist) {
    super();
    this.playlist = playlist;
    this.el.classList.add('screen-playlist');
    const owner = playlist.videoChannel || playlist.ownerAccount;
    const facts = [
      owner ? actorName(owner) : null,
      countLabel(playlist.videosLength || 0, 'video'),
      playlist.updatedAt ? `Updated ${timeAgo(playlist.updatedAt)}` : null,
    ].filter((s): s is string => !!s);
    const thumb = playlistThumbnailUrl(playlist, 640);

    this.actions = h('div', { class: 'detail-actions nav-group', 'data-no-memory': true }, [
      h('div', { class: 'button primary focusable', 'data-autofocus': true, onSelect: () => this.playAll(false) }, [icon('play'), 'Play all']),
      h('div', { class: 'button ghost focusable', onSelect: () => this.playAll(true) }, [icon('shuffle'), 'Shuffle']),
      owner && playlist.videoChannel ? h('div', {
        class: 'button ghost focusable', onSelect: () => openItem('channel', owner),
      }, [icon('person'), actorName(owner)]) : null,
    ]);
    this.el.appendChild(h('div', { class: 'entity-header' }, [
      h('div', { class: 'entity-art playlist-art' }, thumb ? lazyImage(thumb, 640) : icon('list')),
      h('div', { class: 'entity-copy' }, [
        h('div', { class: 'detail-kicker' }, 'Playlist'),
        h('h1', { class: 'detail-title' }, playlist.displayName),
        h('div', { class: 'detail-facts' }, facts.map((f) => h('span', null, f))),
        playlist.description ? h('p', { class: 'detail-text' }, markdownToText(playlist.description)) : null,
        this.actions,
      ]),
    ]));
    this.grid = new Grid<Video>({
      kind: 'video',
      render: (v) => videoCard(v),
      fetchPage: (start, count) => playlistVideos(this.playlist, { start, count }, this.base).then((r) => {
        this.base = r.base;
        return { total: r.total, data: r.data };
      }),
      emptyText: 'This playlist has no videos that can be watched.',
      autofocus: false,
    });
    this.el.appendChild(this.grid.el);
  }

  /** Loads the playlist (up to QUEUE_LIMIT videos) and plays it. */
  private async playAll(shuffle: boolean): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      let videos: Video[] = [];
      let total = Infinity;
      for (let start = 0; start < Math.min(total, QUEUE_LIMIT); start += QUEUE_PAGE) {
        // eslint-disable-next-line no-await-in-loop
        const page = await playlistVideos(this.playlist, { start, count: QUEUE_PAGE }, this.base);
        this.base = page.base;
        total = page.total;
        videos = videos.concat(page.data);
        if (!page.data.length) break;
      }
      if (this.destroyed) return;
      videos = videos.filter((v) => !v.isLive).slice(0, QUEUE_LIMIT);
      if (!videos.length) {
        toast('This playlist has no videos that can be watched.', 'error');
        return;
      }
      if (shuffle) videos = shuffled(videos);
      openItem('player', {
        video: videos[0],
        start: 0,
        base: this.base,
        queue: { videos, title: this.playlist.displayName, base: this.base },
        queueIndex: 0,
      });
    } catch (err: unknown) {
      toast(`Couldn't load the playlist: ${messageOf(err)}`, 'error');
    } finally {
      this.busy = false;
    }
  }

  override focusDefault(): void {
    focusFirst(this.actions);
  }
}

/** A copy of a list in random order (Fisher–Yates). */
function shuffled<T>(list: readonly T[]): T[] {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}
