/**
 * The Following section.
 *
 * Signed in: the account's subscriptions, its playlists (with "Watch
 * later") and the newest videos of its subscriptions, page by page.
 *
 * Signed out (or as well, when channels were followed on the TV before
 * signing in): the channels followed on this TV and their newest videos,
 * merged into one feed (see api/feed.ts).
 */
import { Screen } from '../ui/router';
import { clear, h, icon } from '../util/dom';
import { createRow } from '../ui/row';
import { Grid } from '../ui/grid';
import { confirmDialog, toast } from '../ui/overlay';
import {
  channelCard, playlistCard, videoCard,
} from '../ui/cards';
import { focusFirst, userActions } from '../nav/focus';
import { messageOf } from '../api/client';
import { followingFeed } from '../api/feed';
import {
  myPlaylists, playlistsChangeCount, subscribe, subscriptionVideos, subscriptions,
} from '../api/account';
import { isSignedIn, signedInAs } from '../api/auth';
import { channelHandle } from '../api/peertube';
import type { Video, VideoChannel, VideoPlaylist } from '../api/types';
import { asActor, followedChannels, unfollow } from '../following';

export class FollowingScreen extends Screen {
  /** The playlists change count when "Your playlists" was drawn. */
  private readonly playlistsSeen = playlistsChangeCount();

  constructor() {
    super();
    this.section = 'following';
    this.el.classList.add('screen-following');
    this.el.appendChild(h('div', { class: 'page-head' }, [
      h('h1', { class: 'page-title' }, 'Following'),
      isSignedIn() ? h('span', { class: 'page-count' }, `Signed in as ${signedInAs()}`) : null,
    ]));
  }

  override mount(): void {
    if (isSignedIn()) this.mountAccount();
    else this.mountLocal();
  }

  /** Playlists edited, made or deleted meanwhile: draw the section again. */
  override onShow(): void {
    if (!isSignedIn() || playlistsChangeCount() === this.playlistsSeen || !this.router) return;
    const router = this.router;
    window.setTimeout(() => {
      if (!this.destroyed && router.top === this) router.replaceTop(new FollowingScreen());
    }, 0);
  }

  /** The account's subscriptions, playlists and feed. */
  private mountAccount(): void {
    this.el.appendChild(createRow<VideoChannel>({
      title: 'Subscriptions',
      kind: 'channel',
      render: (c) => channelCard(c),
      load: () => subscriptions({ start: 0, count: 50 }).then((r) => r.data),
      hideWhenEmpty: false,
      emptyText: 'No subscriptions yet. Open a channel and press Subscribe.',
    }).el);
    this.el.appendChild(createRow<VideoPlaylist>({
      title: 'Your playlists',
      kind: 'playlist',
      render: (p) => playlistCard(p),
      load: () => myPlaylists({ start: 0, count: 50 }).then((r) => r.data),
    }).el);
    this.mountLocalImport();
    this.el.appendChild(h('h2', { class: 'row-title' }, 'Latest videos'));
    const grid = new Grid<Video>({
      kind: 'video',
      render: (v) => videoCard(v),
      fetchPage: (start, count) => subscriptionVideos({ start, count }),
      emptyText: 'No videos from your subscriptions yet.',
      autofocus: false,
    });
    this.el.appendChild(grid.el);
  }

  /**
   * Channels followed on the TV before signing in: listed with a button
   * that subscribes the account to all of them (and then forgets them on
   * the TV).
   */
  private mountLocalImport(): void {
    const channels = followedChannels();
    if (!channels.length) return;
    const button = h('div', { class: 'button ghost focusable', onSelect: () => this.importLocal() }, [
      icon('plus'), `Subscribe to these ${channels.length} with your account`,
    ]);
    this.el.appendChild(createRow<VideoChannel>({
      title: 'Followed on this TV',
      kind: 'channel',
      render: (c) => channelCard(c),
      items: channels.map((f): VideoChannel => Object.assign(asActor(f), { followersCount: -1 })),
    }).el);
    this.el.appendChild(h('div', { class: 'toolbar nav-group' }, button));
  }

  /** Subscribes the account to every channel followed on the TV. */
  private async importLocal(): Promise<void> {
    const channels = followedChannels().slice();
    const ok = await confirmDialog({
      title: 'Subscribe with your account?',
      message: `Your account subscribes to the ${channels.length} channels followed on this TV, and the TV's list is cleared.`,
      confirm: 'Subscribe',
    });
    if (!ok) return;
    let failed = 0;
    for (const c of channels) {
      try {
        await subscribe(channelHandle(c)); // eslint-disable-line no-await-in-loop
        unfollow(c);
      } catch (e) {
        failed += 1;
      }
    }
    toast(failed ? `${channels.length - failed} subscribed; ${failed} couldn't be (they stay followed on the TV).` : 'Subscribed to all of them');
    if (this.router && this.isTop()) this.router.replaceTop(new FollowingScreen());
  }

  /** The channels followed on this TV and their merged feed. */
  private mountLocal(): void {
    const channels = followedChannels();
    if (!channels.length) {
      this.el.appendChild(h('div', { class: 'grid-empty' },
        'You don’t follow any channel yet. Open a channel and press Follow: its new videos will show up here and on Home. Followed channels are kept on this TV; sign in (Settings) to use your account’s subscriptions instead.'));
      return;
    }
    // Channel cards: a followed channel has no follower count of its own.
    const asCards = channels.map((f): VideoChannel => Object.assign(asActor(f), { followersCount: -1 }));
    this.el.appendChild(createRow<VideoChannel>({
      title: 'Channels', kind: 'channel', render: (c) => channelCard(c), items: asCards,
    }).el);
    this.el.appendChild(h('h2', { class: 'row-title' }, 'Latest videos'));
    const feed = h('div', { class: 'grid grid-video nav-group' });
    this.el.appendChild(feed);
    this.loadFeed(feed);
  }

  /** Loads the merged feed of the TV's followed channels into a grid. */
  private async loadFeed(feed: HTMLElement): Promise<void> {
    feed.appendChild(h('div', { class: 'grid-empty' }, 'Loading the latest videos…'));
    const actionsBefore = userActions();
    try {
      const videos = await followingFeed();
      if (this.destroyed) return;
      clear(feed);
      if (!videos.length) {
        feed.appendChild(h('div', { class: 'grid-empty' }, 'No videos from these channels yet.'));
        return;
      }
      for (const v of videos) feed.appendChild(videoCard(v));
      if (this.isTop() && userActions() === actionsBefore) focusFirst(feed);
    } catch (err: unknown) {
      if (this.destroyed) return;
      clear(feed);
      feed.appendChild(h('div', { class: 'grid-empty' }, `Couldn't load: ${messageOf(err)}`));
    }
  }
}
