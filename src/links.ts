/**
 * Opening PeerTube links given to the app (Android): from "Open in the app"
 * on a PeerTube site, from links to PeerTube pages, or shared from another
 * app. The Android wrapper passes them on (see host.ts and MainActivity.kt).
 *
 * Understood links:
 * - PeerTube's own app links, `peertube://joinpeertube.org/…?host=<instance>`
 *   (the same ones its site builds for the official app):
 *   `/video/<id>`, `/video-channel/<name>`, `/` (the instance itself), and
 *   `/login-redirect` (sign in there, after creating an account).
 * - Web pages of any instance: `/w/<id>`, `/videos/watch/<id>`,
 *   `/w/p/<id>`, `/videos/watch/playlist/<id>`, `/video-playlists/<id>`,
 *   `/c/<name>`, `/video-channels/<name>`.
 *
 * Videos, channels and playlists open from their own instance, whichever is
 * current; a link to an instance switches to it (adding it to the tabs).
 * With no instance chosen yet, the link's instance becomes the first.
 */
import { onOpenLink, takePendingLink } from './host';
import { connectTo, getServerConfig } from './session';
import { getPlaylist, getVideo, instanceUrl, rebaseVideos, resolveChannel } from './api/peertube';
import { isSignedIn } from './api/auth';
import { messageOf } from './api/client';
import { openItem, openSection } from './ui/navigate';
import { showSignIn } from './ui/signIn';
import { toast } from './ui/overlay';

/** What a link points to. */
export type LinkTarget =
  | { kind: 'instance'; host: string }
  | { kind: 'login'; host: string }
  | { kind: 'video'; host: string; id: string }
  | { kind: 'channel'; host: string; name: string }
  | { kind: 'playlist'; host: string; id: string };

/** Host names as PeerTube gives them: letters, digits, dots, dashes, maybe a port. */
const HOST = /^[a-z0-9.-]+(:\d+)?$/i;

/** A path segment, decoded (null when it isn't valid). */
function segment(s: string | undefined): string | null {
  if (!s) return null;
  try {
    const decoded = decodeURIComponent(s);
    return decoded && !/[/?#]/.test(decoded) ? decoded : null;
  } catch (e) {
    return null;
  }
}

/**
 * Reads a link.
 * @returns what it points to, or null when it isn't a PeerTube link the app understands
 */
export function parseLink(link: string): LinkTarget | null {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch (e) {
    return null;
  }
  const parts = url.pathname.split('/').filter((p) => p !== '');

  if (url.protocol === 'peertube:') {
    // peertube://joinpeertube.org/<path>?host=<instance>
    const host = (url.searchParams.get('host') || '').toLowerCase();
    if (!HOST.test(host)) return null;
    const id = segment(parts[1]);
    if (parts[0] === 'video' && id && id !== 'p') return { kind: 'video', host, id };
    if (parts[0] === 'video-channel' && id) return { kind: 'channel', host, name: id };
    if (parts[0] === 'login-redirect' || parts[0] === 'signup-verified') return { kind: 'login', host };
    return { kind: 'instance', host };
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.host.toLowerCase();
  const [a, b, c] = parts;
  if (a === 'w' && b === 'p' && segment(c)) return { kind: 'playlist', host, id: segment(c) as string };
  if (a === 'w' && segment(b)) return { kind: 'video', host, id: segment(b) as string };
  if (a === 'videos' && b === 'watch' && c === 'playlist' && segment(parts[3])) {
    return { kind: 'playlist', host, id: segment(parts[3]) as string };
  }
  if (a === 'videos' && b === 'watch' && segment(c)) return { kind: 'video', host, id: segment(c) as string };
  if (a === 'video-playlists' && segment(b)) return { kind: 'playlist', host, id: segment(b) as string };
  if ((a === 'c' || a === 'video-channels') && segment(b)) return { kind: 'channel', host, name: segment(b) as string };
  return null;
}

/** Makes an instance the current one (and saves it), then shows its Home. */
async function switchTo(host: string): Promise<void> {
  const url = `https://${host}`;
  if (getServerConfig() && instanceUrl() === url) return;
  toast(`Opening ${host}…`);
  await connectTo(url);
  openSection('home');
}

/** Opens what a link points to. Failures are shown as a message. */
export async function openLink(link: string): Promise<void> {
  const target = parseLink(link);
  if (!target) {
    toast('That isn’t a link to a PeerTube video, channel or playlist.', 'error');
    return;
  }
  const base = `https://${target.host}`;
  try {
    // Nothing chosen yet (first start): the link's instance becomes the first one.
    if (!getServerConfig()) await switchTo(target.host);
    switch (target.kind) {
      case 'instance':
        await switchTo(target.host);
        break;
      case 'login':
        await switchTo(target.host);
        if (!isSignedIn()) await showSignIn();
        break;
      case 'video': {
        const video = rebaseVideos([await getVideo(target.id, base)], base)[0];
        openItem('video', video);
        break;
      }
      case 'channel': {
        // "name@other.host" for a channel shown on another instance's site.
        const at = target.name.indexOf('@');
        const actor = at > 0
          ? { name: target.name.slice(0, at), host: target.name.slice(at + 1) }
          : { name: target.name, host: target.host };
        const { channel } = await resolveChannel(actor);
        openItem('channel', channel);
        break;
      }
      case 'playlist':
        openItem('playlist', await getPlaylist(target.id, base));
        break;
      default:
        break;
    }
  } catch (err: unknown) {
    toast(`Couldn't open the link: ${messageOf(err)}`, 'error');
  }
}

/**
 * Starts taking links: the one the app was opened with (call once the first
 * screen is up), and any given to it later.
 */
export function startLinks(): void {
  onOpenLink((url) => {
    openLink(url);
  });
  const pending = takePendingLink();
  if (pending) openLink(pending);
}
