/**
 * Cards for videos and channels.
 *
 * Every card is a `.focusable` element whose image is bound through the
 * bounded image cache at the size the card is actually displayed. Widths
 * below are stored pixel widths, not CSS widths.
 *
 * Cards remember what they show (see {@link cardItem}), so the Home marquee
 * can describe the highlighted card.
 */
import { h, icon } from '../util/dom';
import { bindImage } from '../cache/imageCache';
import { avatarUrl, playlistThumbnailUrl, thumbnailUrl } from '../api/media';
import type {
  ActorSummary, Video, VideoChannel, VideoPlaylist,
} from '../api/types';
import { countLabel, formatDuration, timeAgo } from '../util/format';
import { resumePosition } from '../history';
import { openItem } from './navigate';

/** Stored width of a video card thumbnail. */
const VIDEO_THUMB_WIDTH = 400;
/** Stored width of an avatar. */
const AVATAR_WIDTH = 160;

/** What a card shows. */
export type CardItem =
  | { kind: 'video'; video: Video }
  | { kind: 'channel'; channel: VideoChannel }
  | { kind: 'playlist'; playlist: VideoPlaylist };

/** The kinds of card, for skeletons and layout. */
export type CardKind = CardItem['kind'];

const items = new WeakMap<HTMLElement, CardItem>();

/** What a card element shows, if it is a card. */
export function cardItem(el: HTMLElement): CardItem | undefined {
  return items.get(el);
}

/**
 * True for a live video that is on air now. Lists of live videos also hold
 * permanent lives that are waiting for their next broadcast (state 4) and
 * ended ones (state 5).
 */
export function isOnAir(v: Video): boolean {
  return v.isLive && (!v.state || v.state.id === 1);
}

/**
 * Creates a lazily loaded <img> for an image URL.
 * @param url    the image (null shows the placeholder)
 * @param width  stored width in pixels
 */
export function lazyImage(url: string | null, width: number): HTMLImageElement {
  const img = h('img', { class: 'thumb-img', alt: '', draggable: 'false' });
  bindImage(img, url, { width, quality: 0.8 });
  return img;
}

/** The name to show for a channel or account ("Display name"). */
export function actorName(a: ActorSummary): string {
  return a.displayName || a.name;
}

/**
 * Video card: 16:9 thumbnail with duration (or a LIVE badge) and the resume
 * point, title, channel, views and age.
 * @param video     the video
 * @param onSelect  what OK does (default: open the video page)
 */
export function videoCard(video: Video, onSelect?: (v: Video) => void): HTMLElement {
  const resume = resumePosition(video.uuid);
  const progress = !video.isLive && video.duration && resume ? Math.min(1, resume / video.duration) : 0;
  const sub = [
    actorName(video.channel),
    video.isLive ? countLabel(video.viewers || 0, 'watching', 'watching') : countLabel(video.views, 'view'),
    video.isLive ? null : timeAgo(video.publishedAt),
  ].filter((s): s is string => !!s);
  const card = h('div', {
    class: 'card card-video focusable',
    onSelect: () => (onSelect ? onSelect(video) : openItem('video', video)),
  }, [
    h('div', { class: 'thumb ratio-16x9' }, [
      lazyImage(thumbnailUrl(video, VIDEO_THUMB_WIDTH), VIDEO_THUMB_WIDTH),
      video.isLive
        ? h('span', { class: 'badge badge-live' + (isOnAir(video) ? '' : ' off-air') }, isOnAir(video) ? 'LIVE' : 'Offline')
        : h('span', { class: 'badge badge-duration' }, formatDuration(video.duration)),
      video.nsfw ? h('span', { class: 'badge badge-nsfw' }, 'Sensitive') : null,
      progress ? h('div', { class: 'resume-bar' }, h('div', { style: { width: `${progress * 100}%` } })) : null,
    ]),
    h('div', { class: 'card-text' }, [
      h('div', { class: 'card-title' }, video.name),
      h('div', { class: 'card-sub' }, sub.map((s) => h('span', null, s))),
    ]),
  ]);
  items.set(card, { kind: 'video', video });
  return card;
}

/** Channel card: round avatar, name, host and followers. */
export function channelCard(channel: VideoChannel): HTMLElement {
  const url = avatarUrl(channel, AVATAR_WIDTH);
  const card = h('div', {
    class: 'card card-channel focusable',
    onSelect: () => openItem('channel', channel),
  }, [
    h('div', { class: 'avatar' }, url
      ? lazyImage(url, AVATAR_WIDTH)
      : h('span', { class: 'avatar-initial' }, actorName(channel).charAt(0).toUpperCase())),
    h('div', { class: 'card-text' }, [
      h('div', { class: 'card-title' }, actorName(channel)),
      h('div', { class: 'card-sub' }, [
        h('span', null, channel.host),
        // A negative count means unknown (e.g. a channel followed on the TV).
        typeof channel.followersCount === 'number' && channel.followersCount >= 0
          ? h('span', null, countLabel(channel.followersCount, 'follower')) : null,
      ]),
    ]),
  ]);
  items.set(card, { kind: 'channel', channel });
  return card;
}

/** Playlist card: thumbnail with the video count, title and channel. */
export function playlistCard(playlist: VideoPlaylist): HTMLElement {
  const owner = playlist.videoChannel || playlist.ownerAccount;
  const card = h('div', {
    class: 'card card-playlist focusable',
    onSelect: () => openItem('playlist', playlist),
  }, [
    h('div', { class: 'thumb ratio-16x9' }, [
      lazyImage(playlistThumbnailUrl(playlist, VIDEO_THUMB_WIDTH), VIDEO_THUMB_WIDTH),
      h('div', { class: 'playlist-count' }, [icon('list'), h('span', null, String(playlist.videosLength || 0))]),
    ]),
    h('div', { class: 'card-text' }, [
      h('div', { class: 'card-title' }, playlist.displayName),
      h('div', { class: 'card-sub' }, [
        owner ? h('span', null, actorName(owner)) : null,
        h('span', null, countLabel(playlist.videosLength || 0, 'video')),
      ]),
    ]),
  ]);
  items.set(card, { kind: 'playlist', playlist });
  return card;
}

/** A small round avatar chip linking to a channel. */
export function channelChip(channel: ActorSummary): HTMLElement {
  const url = avatarUrl(channel, 96);
  return h('div', { class: 'chip chip-person focusable', onSelect: () => openItem('channel', channel) }, [
    h('div', { class: 'chip-avatar' }, url ? lazyImage(url, 96) : icon('person')),
    h('span', null, actorName(channel)),
    h('span', { class: 'chip-hint' }, channel.host),
  ]);
}

/** Placeholder card shown while a row or grid page is loading. */
export function skeletonCard(kind: CardKind): HTMLElement {
  return h('div', { class: `card card-${kind} skeleton` }, [
    kind === 'channel' ? h('div', { class: 'avatar' }) : h('div', { class: 'thumb ratio-16x9' }),
    h('div', { class: 'card-text' }, [h('div', { class: 'skeleton-line' }), h('div', { class: 'skeleton-line short' })]),
  ]);
}
