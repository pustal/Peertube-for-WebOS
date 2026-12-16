/**
 * The latest videos of the followed channels, merged into one list: the
 * "subscriptions" feed, built on the TV.
 *
 * Each followed channel is asked for its newest videos (a few channels at a
 * time, so a TV on Wi-Fi isn't flooded), and the answers are merged by date.
 * The result is kept in memory for a few minutes, so going back and forth
 * to Home doesn't reload it.
 */
import { channelVideosAnywhere } from './peertube';
import type { Video } from './types';
import { followedChannels, onFollowingChange } from '../following';

/** Videos asked of each channel. */
const PER_CHANNEL = 8;
/** Channels asked at once. */
const CONCURRENCY = 4;
/** How long a loaded feed is reused. */
const TTL_MS = 5 * 60 * 1000;

let cached: { at: number; videos: Video[] } | null = null;
let pending: Promise<Video[]> | null = null;

// A follow or unfollow makes the cached feed wrong.
onFollowingChange(() => {
  cached = null;
});

/**
 * Runs `work` for every item, at most `limit` at a time.
 * @returns the results in the items' order; a failed item gives null
 */
async function mapLimited<T, R>(items: readonly T[], limit: number, work: (item: T) => Promise<R>): Promise<Array<R | null>> {
  const out: Array<R | null> = new Array<R | null>(items.length).fill(null);
  let next = 0;
  const runner = async (): Promise<void> => {
    while (next < items.length) {
      const i = next;
      next += 1;
      try {
        out[i] = await work(items[i]); // eslint-disable-line no-await-in-loop
      } catch (e) {
        out[i] = null; // one unreachable instance must not hide the others
      }
    }
  };
  const runners: Array<Promise<void>> = [];
  for (let k = 0; k < Math.min(limit, items.length); k += 1) runners.push(runner());
  await Promise.all(runners);
  return out;
}

/**
 * The newest videos of every followed channel, newest first.
 * @param fresh  ignore the cached feed
 */
export function followingFeed(fresh?: boolean): Promise<Video[]> {
  if (!fresh && cached && Date.now() - cached.at < TTL_MS) return Promise.resolve(cached.videos);
  if (pending) return pending;
  const channels = followedChannels();
  pending = mapLimited(channels, CONCURRENCY, (c) => channelVideosAnywhere(c, '-publishedAt', { start: 0, count: PER_CHANNEL }))
    .then((results) => {
      const seen: Record<string, true> = {};
      const all: Video[] = [];
      for (const r of results) {
        for (const v of (r ? r.data : [])) {
          if (seen[v.uuid]) continue;
          seen[v.uuid] = true;
          all.push(v);
        }
      }
      all.sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());
      cached = { at: Date.now(), videos: all };
      return all;
    })
    .finally(() => {
      pending = null;
    });
  return pending;
}
