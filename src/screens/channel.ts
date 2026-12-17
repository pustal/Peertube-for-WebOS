/**
 * Channel page: banner, avatar, name, followers and description, a Follow
 * button, then the channel's videos in a grid with a sort toolbar.
 *
 * The channel is loaded from the current instance when it knows it, else
 * from the channel's own instance (e.g. a Sepia Search result); its videos
 * then come from the same place.
 */
import { Screen } from '../ui/router';
import { h, icon } from '../util/dom';
import { Grid } from '../ui/grid';
import { toast } from '../ui/overlay';
import { isSubscribed, subscribe, unsubscribe } from '../api/account';
import { isSignedIn } from '../api/auth';
import { messageOf } from '../api/client';
import {
  actorName, lazyImage, playlistCard, videoCard,
} from '../ui/cards';
import { createRow } from '../ui/row';
import { shareLink } from '../ui/share';
import { focusFirst } from '../nav/focus';
import { bindImage } from '../cache/imageCache';
import {
  SORT_LABELS, channelHandle, channelPlaylists, channelVideosAnywhere, instanceUrl, resolveChannel, type VideoSort,
} from '../api/peertube';
import { avatarUrl, bannerUrl } from '../api/media';
import type {
  ActorSummary, Video, VideoChannel, VideoPlaylist,
} from '../api/types';
import { countLabel, markdownToText, shortCount } from '../util/format';
import {
  MAX_CHANNELS, follow, isFollowing, unfollow,
} from '../following';

const SORTS: VideoSort[] = ['-publishedAt', '-views', '-likes'];

export class ChannelScreen extends Screen {
  /** What is known of the channel (the full channel once loaded). */
  private channel: ActorSummary | VideoChannel;
  /** Resolves with the instance to ask for the channel's videos. */
  private readonly located: Promise<string>;
  private sort: VideoSort = '-publishedAt';
  private readonly grid: Grid<Video>;
  private readonly header: HTMLElement;
  private readonly backdrop: HTMLImageElement;
  private readonly countEl: HTMLElement;
  private readonly followButton: HTMLElement;
  private readonly sortButtons = new Map<VideoSort, HTMLElement>();

  /** @param channel  at least the channel's name and host */
  constructor(channel: ActorSummary) {
    super();
    this.channel = channel;
    this.el.classList.add('screen-channel');
    this.backdrop = h('img', { class: 'detail-backdrop-img', alt: '' });
    this.header = h('div', { class: 'entity-header' });
    this.countEl = h('span', { class: 'page-count' });
    this.renderHeader(channel);

    // Where the channel lives; a failure falls back to the current instance,
    // whose error the grid then shows.
    this.located = resolveChannel(channel).then((found) => {
      this.channel = found.channel;
      if (!this.destroyed) this.renderHeader(found.channel);
      return found.base;
    }, (err: unknown) => {
      console.warn('channel details failed', err);
      return instanceUrl();
    });

    this.followButton = h('div', { class: 'button primary focusable', onSelect: () => this.toggleFollow() });
    this.refreshFollow();
    for (const sort of SORTS) {
      this.sortButtons.set(sort, h('div', {
        class: 'button ghost toggle focusable' + (sort === this.sort ? ' on' : ''),
        onSelect: () => this.setSort(sort),
      }, SORT_LABELS[sort]));
    }
    this.grid = new Grid<Video>({
      kind: 'video',
      render: (v) => videoCard(v),
      fetchPage: (start, count) => this.located.then((base) => channelVideosAnywhere(this.channel, this.sort, { start, count }, base)),
      emptyText: 'This channel has no videos yet.',
      onCount: (n) => {
        this.countEl.textContent = n ? `${shortCount(n)} ${n === 1 ? 'video' : 'videos'}` : '';
      },
    });

    this.el.appendChild(h('div', { class: 'detail-backdrop channel-backdrop' }, this.backdrop));
    this.el.appendChild(this.header);
    this.el.appendChild(h('div', { class: 'toolbar nav-group', 'data-no-memory': true }, [
      this.followButton,
      h('div', {
        class: 'button ghost focusable',
        onSelect: () => shareLink(actorName(this.channel), this.channel.url || `https://${this.channel.host}/c/${this.channel.name}`),
      }, [icon('share'), 'Share']),
    ]));
    // The channel's playlists, above its videos (hidden when it has none).
    this.el.appendChild(createRow<VideoPlaylist>({
      title: 'Playlists',
      kind: 'playlist',
      render: (p) => playlistCard(p),
      load: () => this.located.then((base) => channelPlaylists(this.channel, { start: 0, count: 20 }, base))
        .then((r) => r.data.filter((p) => p.videosLength > 0)),
    }).el);
    this.el.appendChild(h('div', { class: 'toolbar videos-bar nav-group', 'data-no-memory': true }, [
      h('h2', { class: 'row-title' }, 'Videos'),
      Array.from(this.sortButtons.values()),
      this.countEl,
    ]));
    this.el.appendChild(this.grid.el);
  }

  /** Avatar, name and facts (more of them once the full channel is loaded). */
  private renderHeader(c: ActorSummary | VideoChannel): void {
    const full = 'followersCount' in c ? c : null;
    const avatar = avatarUrl(c, 300);
    const facts = [
      c.host,
      full ? countLabel(full.followersCount, 'follower') : null,
      full && full.ownerAccount ? `by ${actorName(full.ownerAccount)}` : null,
    ].filter((s): s is string => !!s);
    this.header.innerHTML = '';
    this.header.appendChild(h('div', { class: 'entity-art avatar-large' }, avatar
      ? lazyImage(avatar, 300)
      : icon('person')));
    this.header.appendChild(h('div', { class: 'entity-copy' }, [
      h('h1', { class: 'detail-title' }, actorName(c)),
      h('div', { class: 'detail-facts' }, facts.map((f) => h('span', null, f))),
      full && full.description ? h('p', { class: 'detail-text' }, markdownToText(full.description)) : null,
    ]));
    const banner = full ? bannerUrl(full, 1280) : null;
    if (banner) bindImage(this.backdrop, banner, { width: 1280, quality: 0.8, persist: false, eager: true });
  }

  /**
   * Whether the channel is followed: the account's subscription when
   * signed in, else the list kept on the TV.
   */
  private following = false;
  /** Bumped per check, so a slow answer can't overwrite a newer state. */
  private followCheck = 0;

  /** Reads the follow state (from the account when signed in). */
  private async refreshFollow(): Promise<void> {
    const mine = ++this.followCheck;
    if (!isSignedIn()) {
      this.following = isFollowing(this.channel);
      this.updateFollowButton();
      return;
    }
    try {
      const subscribed = await isSubscribed(channelHandle(this.channel));
      if (mine !== this.followCheck || this.destroyed) return;
      this.following = subscribed;
    } catch (e) {
      this.following = false;
    }
    this.updateFollowButton();
  }

  /** Follows or unfollows the channel: with the account, or on the TV. */
  private async toggleFollow(): Promise<void> {
    const name = actorName(this.channel);
    if (isSignedIn()) {
      const handle = channelHandle(this.channel);
      try {
        if (this.following) await unsubscribe(handle);
        else await subscribe(handle);
        this.following = !this.following;
        toast(this.following ? `Subscribed to ${name}` : `Unsubscribed from ${name}`);
      } catch (err: unknown) {
        toast(`Couldn't change the subscription: ${messageOf(err)}`, 'error');
      }
    } else if (this.following) {
      unfollow(this.channel);
      this.following = false;
      toast(`Stopped following ${name}`);
    } else if (follow(this.channel)) {
      this.following = true;
      toast(`Following ${name}. Its new videos appear on Home and under Following.`);
    } else {
      toast(`You can follow up to ${MAX_CHANNELS} channels. Unfollow one first.`, 'error');
    }
    this.updateFollowButton();
  }

  private updateFollowButton(): void {
    const on = this.following;
    const words = isSignedIn() ? ['Subscribed', 'Subscribe'] : ['Following', 'Follow'];
    this.followButton.className = `button ${on ? 'ghost' : 'primary'} focusable${this.followButton.classList.contains('focused') ? ' focused' : ''}`;
    this.followButton.innerHTML = '';
    this.followButton.appendChild(icon(on ? 'check' : 'plus'));
    this.followButton.appendChild(document.createTextNode(on ? words[0] : words[1]));
  }

  /** Changes the sort order and reloads the grid. */
  private setSort(sort: VideoSort): void {
    this.sort = sort;
    this.sortButtons.forEach((b, s) => b.classList.toggle('on', s === sort));
    this.grid.reset();
  }

  override focusDefault(): void {
    if (!focusFirst(this.grid.el)) focusFirst(this.el);
  }
}
