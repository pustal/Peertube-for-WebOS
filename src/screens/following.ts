/**
 * The Following section: the channels followed on this TV, and their newest
 * videos merged into one feed (see api/feed.ts).
 */
import { Screen } from '../ui/router';
import { clear, h } from '../util/dom';
import { createRow } from '../ui/row';
import { channelCard, videoCard } from '../ui/cards';
import { focusFirst, userActions } from '../nav/focus';
import { messageOf } from '../api/client';
import { followingFeed } from '../api/feed';
import type { VideoChannel } from '../api/types';
import { asActor, followedChannels } from '../following';

export class FollowingScreen extends Screen {
  private readonly feed: HTMLElement;

  constructor() {
    super();
    this.section = 'following';
    this.el.classList.add('screen-following');
    this.feed = h('div', { class: 'grid grid-video nav-group' });
    this.el.appendChild(h('div', { class: 'page-head' }, h('h1', { class: 'page-title' }, 'Following')));
  }

  override mount(): void {
    const channels = followedChannels();
    if (!channels.length) {
      this.el.appendChild(h('div', { class: 'grid-empty' },
        'You don’t follow any channel yet. Open a channel and press Follow: its new videos will show up here and on Home. Followed channels are kept on this TV.'));
      return;
    }
    // Channel cards: a followed channel has no follower count of its own.
    const asCards = channels.map((f): VideoChannel => Object.assign(asActor(f), { followersCount: -1 }));
    this.el.appendChild(createRow<VideoChannel>({
      title: 'Channels', kind: 'channel', render: (c) => channelCard(c), items: asCards,
    }).el);
    this.el.appendChild(h('h2', { class: 'row-title' }, 'Latest videos'));
    this.el.appendChild(this.feed);
    this.loadFeed();
  }

  /** Loads the merged feed into the grid. */
  private async loadFeed(): Promise<void> {
    this.feed.appendChild(h('div', { class: 'grid-empty' }, 'Loading the latest videos…'));
    const actionsBefore = userActions();
    try {
      const videos = await followingFeed();
      if (this.destroyed) return;
      clear(this.feed);
      if (!videos.length) {
        this.feed.appendChild(h('div', { class: 'grid-empty' }, 'No videos from these channels yet.'));
        return;
      }
      for (const v of videos) this.feed.appendChild(videoCard(v));
      if (this.isTop() && userActions() === actionsBefore) focusFirst(this.feed);
    } catch (err: unknown) {
      if (this.destroyed) return;
      clear(this.feed);
      this.feed.appendChild(h('div', { class: 'grid-empty' }, `Couldn't load: ${messageOf(err)}`));
    }
  }
}
