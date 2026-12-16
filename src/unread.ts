/**
 * Keeps the number of unread notifications of the account signed in on the
 * current instance, for the badge on the sidebar.
 *
 * The count is asked when the app starts, when the user signs in or
 * switches instance, and then every POLL_MS while the app is visible. A
 * hidden app (another input or app on the TV) asks nothing.
 */
import { countUnread } from './api/notifications';
import { isSignedIn, onSessionChange } from './api/auth';
import { onSettingsChange } from './settings';

/** How often the count is refreshed while the app is visible. */
const POLL_MS = 5 * 60 * 1000;

let unread = 0;
let timer = 0;
/** Bumped on every refresh, so a slow answer can't overwrite a newer one. */
let generation = 0;
const listeners: Array<(count: number) => void> = [];

/** The number of unread notifications (0 when signed out). */
export function unreadCount(): number {
  return unread;
}

/** Runs whenever the count changes. */
export function onUnreadChange(fn: (count: number) => void): void {
  listeners.push(fn);
}

function setCount(n: number): void {
  if (n === unread) return;
  unread = n;
  listeners.forEach((fn) => fn(n));
}

/**
 * Asks the instance for the count now. Failures leave the last count:
 * a badge that is a few minutes old is better than one that flickers.
 */
export async function refreshUnread(): Promise<void> {
  generation += 1;
  const mine = generation;
  if (!isSignedIn()) {
    setCount(0);
    return;
  }
  try {
    const n = await countUnread();
    if (mine === generation) setCount(n);
  } catch (e) {
    /* offline or an expired session: keep the last count */
  }
}

/**
 * Lowers the count after notifications were read here, without waiting for
 * the next refresh.
 */
export function readLocally(howMany: number | 'all'): void {
  setCount(howMany === 'all' ? 0 : Math.max(0, unread - howMany));
}

function schedule(): void {
  window.clearInterval(timer);
  timer = window.setInterval(() => {
    if (!document.hidden) refreshUnread();
  }, POLL_MS);
}

/** Starts tracking: call once at startup. */
export function startUnreadTracking(): void {
  onSessionChange(() => refreshUnread());
  onSettingsChange((next, prev) => {
    if (next.instanceUrl !== prev.instanceUrl) refreshUnread();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshUnread();
  });
  schedule();
  refreshUnread();
}
