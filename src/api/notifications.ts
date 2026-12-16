/**
 * The signed-in account's notifications on the current instance: new
 * videos and lives from subscriptions, comments on its videos, mentions
 * and replies, new followers, and news about its own uploads.
 *
 * Like everything in api/account.ts, every call needs a session.
 */
import { authed, authedJson } from './auth';
import type { Page } from './peertube';
import type { ActorImage, ResultList } from './types';

/**
 * PeerTube's notification types (UserNotificationType). Only the ones the
 * app describes are named; others are shown generically.
 */
export const NotificationType = {
  NEW_VIDEO_FROM_SUBSCRIPTION: 1,
  NEW_COMMENT_ON_MY_VIDEO: 2,
  BLACKLIST_ON_MY_VIDEO: 4,
  UNBLACKLIST_ON_MY_VIDEO: 5,
  MY_VIDEO_PUBLISHED: 6,
  MY_VIDEO_IMPORT_SUCCESS: 7,
  MY_VIDEO_IMPORT_ERROR: 8,
  NEW_FOLLOW: 10,
  COMMENT_MENTION: 11,
  NEW_PEERTUBE_VERSION: 18,
  MY_VIDEO_STUDIO_EDITION_FINISHED: 19,
  NEW_LIVE_FROM_SUBSCRIPTION: 21,
  MY_VIDEO_TRANSCRIPTION_GENERATED: 22,
} as const;

/** An account or channel, as notifications describe it. */
export interface NotificationActor {
  id?: number;
  name: string;
  displayName: string;
  host: string;
  avatars?: ActorImage[];
}

/** A video, as notifications describe it. */
export interface NotificationVideo {
  id: number;
  uuid: string;
  shortUUID?: string;
  name: string;
  /** The channel it was published on (absent in some notifications). */
  channel?: NotificationActor;
}

/** One notification. Which of the optional parts are set depends on its type. */
export interface UserNotification {
  id: number;
  type: number;
  read: boolean;
  createdAt: string;
  video?: NotificationVideo | null;
  comment?: {
    id: number;
    threadId: number;
    video: NotificationVideo;
    account: NotificationActor;
  } | null;
  videoImport?: { id: number; video?: NotificationVideo | null; targetUrl?: string; torrentName?: string } | null;
  videoBlacklist?: { id: number; video: NotificationVideo } | null;
  actorFollow?: {
    id: number;
    follower: NotificationActor;
    state?: string;
    following: { type: 'account' | 'channel' | 'instance'; name: string; displayName: string; host: string };
  } | null;
  peertube?: { latestVersion: string } | null;
}

/** A page of the account's notifications, newest first. */
export function listNotifications(page: Page, unreadOnly?: boolean): Promise<ResultList<UserNotification>> {
  return authedJson<ResultList<UserNotification>>('GET', '/users/me/notifications', {
    query: {
      start: page.start, count: page.count, sort: '-createdAt', unread: unreadOnly ? true : undefined,
    },
  });
}

/** How many notifications are unread (asks for one, reads the total). */
export async function countUnread(): Promise<number> {
  const res = await listNotifications({ start: 0, count: 1 }, true);
  return res.total || 0;
}

/** Marks some notifications as read. */
export async function markRead(ids: number[]): Promise<void> {
  if (!ids.length) return;
  await authed('POST', '/users/me/notifications/read', { json: { ids } });
}

/** Marks every notification as read. */
export async function markAllRead(): Promise<void> {
  await authed('POST', '/users/me/notifications/read-all');
}

/** The video a notification is about, if any. */
export function notificationVideo(n: UserNotification): NotificationVideo | null {
  if (n.video) return n.video;
  if (n.comment) return n.comment.video;
  if (n.videoBlacklist) return n.videoBlacklist.video;
  if (n.videoImport && n.videoImport.video) return n.videoImport.video;
  return null;
}
