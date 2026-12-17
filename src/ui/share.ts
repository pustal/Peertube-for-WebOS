/**
 * Sharing a video, channel or playlist.
 *
 * On an Android phone or tablet this opens Android's share sheet (messages,
 * mail, copy…). TVs have no share sheet (webOS, Android TV), so there the
 * link is shown as a QR code to scan with a phone, with the address in text
 * (see linkDialog.ts).
 *
 * The link is the page on the item's own instance, which every PeerTube
 * user can open, whichever instance they use.
 */
import { canShareNatively, shareNatively } from '../host';
import { showLink } from './linkDialog';
import type { Video, VideoPlaylist } from '../api/types';

/** Shares a link: the share sheet where there is one, a QR code otherwise. */
export function shareLink(title: string, url: string): void {
  if (canShareNatively()) {
    shareNatively(title, url);
    return;
  }
  showLink({ title: 'Share', text: `${title}\nScan the code with a phone to open it there.`, url });
}

/**
 * A video's watch page: its own URL from the API, or the short form on the
 * instance it was loaded from.
 * @param base  the instance the video was loaded from
 */
export function videoLink(v: Video, base: string): string {
  return v.url || `${base}/w/${v.shortUUID || v.uuid}`;
}

/** A playlist's page, as for {@link videoLink}. */
export function playlistLink(p: VideoPlaylist, base: string): string {
  return p.url || `${base}/w/p/${p.shortUUID || p.uuid}`;
}
