/**
 * The Notifications section (signed in only): the account's notifications
 * on the current instance, newest first, as a list to scroll with Up/Down.
 *
 * OK on a notification marks it read and opens what it is about: the video
 * (new uploads and lives from subscriptions, news about the user's own
 * videos), or the video with its comments open (comments and mentions).
 * Notifications about nothing the TV can show (new followers, imports that
 * failed, a new PeerTube version) are just marked read.
 *
 * "Mark all as read" clears them all; "Unread only" hides the read ones.
 */
import { Screen } from '../ui/router';
import { clear, h, icon, type IconName } from '../util/dom';
import { focus, focusFirst } from '../nav/focus';
import { openItem } from '../ui/navigate';
import { toast } from '../ui/overlay';
import { bindImage } from '../cache/imageCache';
import {
  NotificationType, listNotifications, markAllRead, markRead, notificationVideo,
  type NotificationActor, type UserNotification,
} from '../api/notifications';
import { getVideo, instanceUrl } from '../api/peertube';
import { messageOf } from '../api/client';
import { signedInAs } from '../api/auth';
import { readLocally, refreshUnread } from '../unread';
import { timeAgo } from '../util/format';

/** Notifications loaded per page (the API's maximum is 100). */
const PAGE = 30;

/** What OK on a notification does, besides marking it read. */
type Target = { kind: 'video'; uuid: string } | { kind: 'comments'; uuid: string } | null;

/** How a notification is drawn: icon, sentence (in parts, names in bold) and target. */
interface Described {
  icon: IconName;
  /** Plain strings, and the names to stress as `{ b: name }`. */
  parts: Array<string | { b: string }>;
  /** Avatar of whoever the notification is about, if any. */
  actor: NotificationActor | null;
  target: Target;
}

export class NotificationsScreen extends Screen {
  private readonly list: HTMLElement;
  private readonly countLabel: HTMLElement;
  private readonly filterButton: HTMLElement;
  private readonly more: HTMLElement;
  private unreadOnly = false;
  private loaded = 0;
  private total = 0;
  /** Bumped by reload(), so answers to older requests are ignored. */
  private generation = 0;
  private loading = false;
  /** A video is being opened (ignores more OK presses meanwhile). */
  private opening = false;

  constructor() {
    super();
    this.section = 'notifications';
    this.el.classList.add('screen-notifications');
    this.countLabel = h('span', { class: 'page-count' });
    this.filterButton = h('div', { class: 'button ghost focusable', onSelect: () => this.toggleFilter() });
    this.list = h('div', { class: 'notif-list nav-group' });
    this.more = h('div', { class: 'notif-more focusable', onSelect: () => this.loadPage() }, 'Show more');
    this.el.appendChild(h('div', { class: 'page-head' }, [
      h('h1', { class: 'page-title' }, 'Notifications'),
      this.countLabel,
    ]));
    this.el.appendChild(h('div', { class: 'toolbar nav-group' }, [
      h('div', { class: 'button focusable', onSelect: () => this.readAll() }, [icon('check'), 'Mark all as read']),
      this.filterButton,
    ]));
    this.el.appendChild(this.list);
    this.drawFilter();
  }

  override mount(): void {
    this.reload();
  }

  /** Coming back from a video: the badge may have changed elsewhere. */
  override onShow(): void {
    refreshUnread();
  }

  override focusDefault(): void {
    const first = this.list.querySelector<HTMLElement>('.notif');
    if (first) focus(first);
    else focusFirst(this.el);
  }

  private drawFilter(): void {
    clear(this.filterButton);
    this.filterButton.appendChild(icon(this.unreadOnly ? 'eye' : 'list'));
    this.filterButton.appendChild(document.createTextNode(this.unreadOnly ? 'Show all' : 'Unread only'));
  }

  private toggleFilter(): void {
    this.unreadOnly = !this.unreadOnly;
    this.drawFilter();
    this.reload();
  }

  /** Empties the list and loads the first page again. */
  private reload(): void {
    this.generation += 1;
    this.loading = false;
    this.loaded = 0;
    this.total = 0;
    clear(this.list);
    this.list.appendChild(h('div', { class: 'grid-empty' }, 'Loading notifications…'));
    this.loadPage();
  }

  /** Loads the next page under the ones shown. */
  private async loadPage(): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    const mine = this.generation;
    const first = this.loaded === 0;
    try {
      const res = await listNotifications({ start: this.loaded, count: PAGE }, this.unreadOnly);
      if (this.destroyed || mine !== this.generation) return;
      const moreHadFocus = this.more.classList.contains('focused');
      if (first) clear(this.list);
      if (this.more.parentNode) this.list.removeChild(this.more);
      this.total = res.total;
      const rows = (res.data || []).map((n) => this.row(n));
      rows.forEach((r) => this.list.appendChild(r));
      this.loaded += rows.length;
      this.countLabel.textContent = `Signed in as ${signedInAs()}`;
      if (!this.loaded) {
        this.list.appendChild(h('div', { class: 'grid-empty' }, this.unreadOnly
          ? 'No unread notifications.'
          : 'No notifications yet. New videos from your subscriptions, comments on your videos and replies to you show up here.'));
      } else if (this.loaded < this.total && rows.length) {
        this.list.appendChild(this.more);
      }
      // "Show more" was pressed: carry on from the first new notification.
      if (moreHadFocus && rows.length) focus(rows[0]);
      else if (first && this.isTop() && rows.length) focus(rows[0]);
    } catch (err: unknown) {
      if (this.destroyed || mine !== this.generation) return;
      if (first) clear(this.list);
      this.list.appendChild(h('div', { class: 'grid-empty' }, `Couldn't load notifications: ${messageOf(err)}`));
    } finally {
      if (mine === this.generation) this.loading = false;
    }
  }

  /** One notification row. */
  private row(n: UserNotification): HTMLElement {
    const d = describe(n);
    const avatar = h('span', { class: 'notif-icon' }, icon(d.icon));
    const pic = d.actor ? avatarUrl(d.actor) : null;
    if (pic) {
      const img = h('img', { class: 'notif-avatar', alt: '' });
      bindImage(img, pic, { width: 96 });
      avatar.appendChild(img);
    }
    const sentence = h('div', { class: 'notif-text' }, d.parts.map((p) => (typeof p === 'string' ? p : h('b', null, p.b))));
    const el = h('div', {
      class: `notif focusable${n.read ? '' : ' unread'}`,
      onSelect: () => this.open(n, d.target, el),
    }, [
      avatar,
      h('div', { class: 'notif-body' }, [
        sentence,
        h('div', { class: 'notif-meta' }, [
          h('span', null, timeAgo(n.createdAt)),
          d.target ? h('span', null, d.target.kind === 'comments' ? 'OK opens the comments' : 'OK opens the video') : null,
        ]),
      ]),
      h('span', { class: 'notif-dot' }),
    ]);
    return el;
  }

  /** Marks a notification read and opens what it is about. */
  private async open(n: UserNotification, target: Target, el: HTMLElement): Promise<void> {
    if (!n.read) {
      n.read = true;
      el.classList.remove('unread');
      readLocally(1);
      markRead([n.id]).catch(() => { /* the next refresh shows the true count */ });
    }
    if (!target || this.opening) return;
    this.opening = true;
    try {
      // Notifications only carry a video's name and ids: load it first, so
      // the video page opens with everything it needs.
      const video = await getVideo(target.uuid, instanceUrl());
      if (this.destroyed || !this.isTop()) return;
      if (target.kind === 'comments') openItem('videoComments', video);
      else openItem('video', video);
    } catch (err: unknown) {
      toast(`Couldn't open the video: ${messageOf(err)}`, 'error');
    } finally {
      this.opening = false;
    }
  }

  /** "Mark all as read". */
  private async readAll(): Promise<void> {
    try {
      await markAllRead();
    } catch (err: unknown) {
      toast(`Couldn't mark them as read: ${messageOf(err)}`, 'error');
      return;
    }
    readLocally('all');
    toast('All notifications marked as read');
    if (this.unreadOnly) {
      this.reload();
      return;
    }
    const rows = this.list.querySelectorAll('.notif.unread');
    for (let i = 0; i < rows.length; i += 1) rows[i].classList.remove('unread');
  }
}

/** The display name of an actor, falling back to its handle. */
function who(a: NotificationActor | null | undefined): string {
  if (!a) return 'Someone';
  return a.displayName || a.name;
}

/** An actor's smallest avatar, as an absolute URL. */
function avatarUrl(a: NotificationActor): string | null {
  const list = (a.avatars || []).slice().sort((x, y) => (x.width || 0) - (y.width || 0));
  const pick = list.filter((x) => (x.width || 0) >= 48)[0] || list[list.length - 1];
  if (!pick) return null;
  if (pick.fileUrl) return pick.fileUrl;
  return pick.path ? `${instanceUrl()}${pick.path}` : null;
}

/** Turns a notification into an icon, a sentence and what OK opens. */
export function describe(n: UserNotification): Described {
  const video = notificationVideo(n);
  const videoName = video ? video.name : 'a video';
  const openVideo: Target = video ? { kind: 'video', uuid: video.uuid } : null;
  const T = NotificationType;
  switch (n.type) {
    case T.NEW_VIDEO_FROM_SUBSCRIPTION: {
      const channel = video && video.channel ? video.channel : null;
      return { icon: 'play', parts: [{ b: who(channel) }, ' published ', { b: videoName }], actor: channel, target: openVideo };
    }
    case T.NEW_LIVE_FROM_SUBSCRIPTION: {
      const channel = video && video.channel ? video.channel : null;
      return { icon: 'live', parts: [{ b: who(channel) }, ' is live: ', { b: videoName }], actor: channel, target: openVideo };
    }
    case T.NEW_COMMENT_ON_MY_VIDEO:
    case T.COMMENT_MENTION: {
      const author = n.comment ? n.comment.account : null;
      const verb = n.type === T.COMMENT_MENTION ? ' mentioned you on ' : ' commented on your video ';
      return {
        icon: 'comment',
        parts: [{ b: who(author) }, verb, { b: videoName }],
        actor: author,
        target: video ? { kind: 'comments', uuid: video.uuid } : null,
      };
    }
    case T.MY_VIDEO_PUBLISHED:
      return { icon: 'check', parts: ['Your video ', { b: videoName }, ' is published'], actor: null, target: openVideo };
    case T.MY_VIDEO_IMPORT_SUCCESS:
      return { icon: 'check', parts: ['Your import of ', { b: videoName }, ' is done'], actor: null, target: openVideo };
    case T.MY_VIDEO_IMPORT_ERROR: {
      const what = n.videoImport ? n.videoImport.targetUrl || n.videoImport.torrentName || '' : '';
      return { icon: 'info', parts: what ? ['Your import of ', { b: what }, ' failed'] : ['A video import failed'], actor: null, target: null };
    }
    case T.BLACKLIST_ON_MY_VIDEO:
      return { icon: 'info', parts: ['Moderators blocked your video ', { b: videoName }], actor: null, target: null };
    case T.UNBLACKLIST_ON_MY_VIDEO:
      return { icon: 'check', parts: ['Your video ', { b: videoName }, ' is no longer blocked'], actor: null, target: openVideo };
    case T.MY_VIDEO_STUDIO_EDITION_FINISHED:
      return { icon: 'check', parts: ['Your edits of ', { b: videoName }, ' are done'], actor: null, target: openVideo };
    case T.MY_VIDEO_TRANSCRIPTION_GENERATED:
      return { icon: 'captions', parts: ['Subtitles were made for ', { b: videoName }], actor: null, target: openVideo };
    case T.NEW_FOLLOW: {
      const f = n.actorFollow;
      if (!f) return { icon: 'person', parts: ['You have a new follower'], actor: null, target: null };
      const following = f.following.type === 'channel'
        ? [' follows your channel ', { b: f.following.displayName || f.following.name }]
        : [f.following.type === 'instance' ? ' follows your instance' : ' follows you'];
      return { icon: 'person', parts: ([{ b: who(f.follower) }] as Described['parts']).concat(following), actor: f.follower, target: null };
    }
    case T.NEW_PEERTUBE_VERSION:
      return {
        icon: 'info',
        parts: n.peertube ? ['PeerTube ', { b: n.peertube.latestVersion }, ' is out'] : ['A new PeerTube version is out'],
        actor: null,
        target: null,
      };
    default:
      return video
        ? { icon: 'info', parts: ['News about ', { b: videoName }], actor: null, target: openVideo }
        : { icon: 'info', parts: ['A notification for your account (open PeerTube on the web for details)'], actor: null, target: null };
  }
}
