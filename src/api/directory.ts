/**
 * The public directory of PeerTube instances run by the PeerTube project
 * (https://instances.joinpeertube.org), used to suggest an instance on the
 * setup screen.
 */
import { getJson } from './client';
import type { DirectoryInstance, ResultList } from './types';

const DIRECTORY_URL = 'https://instances.joinpeertube.org/api/v1/instances';

/**
 * Well-known general-purpose instances, offered when the directory can't be
 * reached. Kept short on purpose: the directory is the real source.
 */
export const FALLBACK_INSTANCES: readonly DirectoryInstance[] = [
  { host: 'framatube.org', name: 'Framatube', shortDescription: 'Run by Framasoft, the makers of PeerTube.' },
];

/**
 * The largest healthy instances, by the number of videos they host
 * themselves. Instances that declare themselves as adult-only are left out.
 * @param count  how many to return
 */
export async function popularInstances(count: number): Promise<DirectoryInstance[]> {
  const res = await getJson<ResultList<DirectoryInstance>>(DIRECTORY_URL, {
    start: 0,
    // Ask for more: some are dropped below.
    count: count * 2,
    sort: '-totalLocalVideos',
    healthy: true,
  });
  return (res.data || []).filter((i) => !i.isNSFW).slice(0, count);
}
