/**
 * App updates for the Android wrapper: looks for a newer release on GitHub
 * and, when the user agrees, has the Android app download and install it.
 *
 * - The latest release is read from GitHub's API (no account needed; the
 *   API allows 60 unauthenticated requests an hour, far more than needed).
 * - It counts as newer when its tag (e.g. "v1.3.0" or "1.3.0") is a higher
 *   version than this build's, and it carries an .apk file.
 * - Downloading, checking and installing are done by the Android app (see
 *   android/.../Updater.kt): it refuses an APK that isn't this app or isn't
 *   newer, and Android refuses one signed with another key.
 *
 * On webOS updates come from the Homebrew Channel, so none of this runs.
 */
import { isAndroidHost } from './host';
import { getSettings } from './settings';
import { confirmDialog, toast } from './ui/overlay';
import { messageOf } from './api/client';

/** The repository releases are published in. */
const RELEASES_API = 'https://api.github.com/repos/pustal/Peertube-for-WebOS/releases/latest';
/** Where the last automatic check's time is kept. */
const LAST_CHECK_KEY = 'peertube.updateCheck.v1';
/** Automatic checks happen at most this often. */
const AUTO_CHECK_EVERY_MS = 24 * 60 * 60 * 1000;
/** Release notes shown in the update dialog are cut to this many characters. */
const NOTES_MAX = 400;

/** The parts of a GitHub release the app reads. */
interface GitHubRelease {
  tag_name: string;
  name: string | null;
  body: string | null;
  html_url: string;
  draft: boolean;
  prerelease: boolean;
  assets: Array<{ name: string; browser_download_url: string; size: number }>;
}

/** A release newer than this build, with its APK. */
export interface AvailableUpdate {
  version: string;
  apkUrl: string;
  /** Bytes. */
  size: number;
  notes: string;
}

/** "v1.10.2" → [1, 10, 2]; anything after the numbers (e.g. "-beta") is ignored. */
function parseVersion(text: string): number[] {
  const m = /(\d+)\.(\d+)(?:\.(\d+))?/.exec(text);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3] || 0)] : [0, 0, 0];
}

/** True when version `a` is higher than `b`. */
export function isNewer(a: string, b: string): boolean {
  const x = parseVersion(a);
  const y = parseVersion(b);
  for (let i = 0; i < 3; i += 1) {
    if (x[i] !== y[i]) return x[i] > y[i];
  }
  return false;
}

/**
 * Asks GitHub for the latest release.
 * @returns the update, or null when this build is the latest (or the
 *          release has no APK yet)
 */
export async function findUpdate(): Promise<AvailableUpdate | null> {
  const res = await fetch(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' } });
  if (res.status === 404) return null; // no release published yet
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  const release = await res.json() as GitHubRelease;
  if (release.draft || release.prerelease) return null;
  const version = parseVersion(release.tag_name || release.name || '').join('.');
  if (!isNewer(version, __APP_VERSION__)) return null;
  const apk = (release.assets || []).filter((a) => /\.apk$/i.test(a.name))[0];
  if (!apk) return null;
  return {
    version,
    apkUrl: apk.browser_download_url,
    size: apk.size,
    notes: (release.body || '').trim(),
  };
}

/** Megabytes, for the dialog. */
function mb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Checks for an update and offers it.
 * @param manual  from the Settings button: also says when there is nothing
 *                new, and when the check fails
 */
export async function checkForUpdate(manual: boolean): Promise<void> {
  if (!isAndroidHost()) return;
  if (manual) toast('Checking for updates…');
  let update: AvailableUpdate | null;
  try {
    update = await findUpdate();
    rememberCheck();
  } catch (err: unknown) {
    if (manual) toast(`Couldn't check for updates: ${messageOf(err)}`, 'error');
    return;
  }
  if (!update) {
    if (manual) toast(`You have the latest version (${__APP_VERSION__}).`);
    return;
  }
  const notes = update.notes.length > NOTES_MAX ? `${update.notes.slice(0, NOTES_MAX).trim()}…` : update.notes;
  const ok = await confirmDialog({
    title: `PeerTube ${update.version} is available`,
    message: `You have ${__APP_VERSION__}. The update is ${mb(update.size)}.${notes ? `\n\n${notes}` : ''}`,
    confirm: 'Update now',
    cancel: 'Later',
  });
  if (ok) installUpdate(update);
}

/**
 * Hands the APK to the Android app, which downloads it (showing progress
 * here, see {@link updateProgress}) and opens Android's installer.
 */
function installUpdate(update: AvailableUpdate): void {
  const host = window.AndroidHost;
  if (!host) return;
  toast(`Downloading PeerTube ${update.version}…`);
  host.installUpdate(update.apkUrl, update.version);
}

/** Last automatic or manual check, in ms since 1970 (0 when never). */
function lastCheck(): number {
  try {
    return Number(localStorage.getItem(LAST_CHECK_KEY)) || 0;
  } catch (e) {
    return 0;
  }
}

function rememberCheck(): void {
  try {
    localStorage.setItem(LAST_CHECK_KEY, String(Date.now()));
  } catch (e) {
    /* storage full or blocked: the next start checks again */
  }
}

/**
 * At start-up, on Android: checks quietly once a day when the setting is on.
 * Only an available update is shown.
 */
export function autoCheckForUpdate(): void {
  if (!isAndroidHost() || !getSettings().updateCheck) return;
  if (Date.now() - lastCheck() < AUTO_CHECK_EVERY_MS) return;
  // After start-up has settled, so the dialog doesn't fight the first screen.
  window.setTimeout(() => checkForUpdate(false), 8000);
}

/**
 * Messages from the Android app while it updates (see Updater.kt). The
 * progress toast is shown at most every 10%, so it doesn't flicker.
 */
let lastShownStep = -1;
export const updateCallbacks = {
  /** @param fraction  0…1 */
  progress(fraction: number): void {
    const step = Math.floor(fraction * 10);
    if (step === lastShownStep) return;
    lastShownStep = step;
    toast(`Downloading the update… ${Math.round(fraction * 100)}%`);
  },
  /** The download is done; Android's installer takes over. */
  ready(): void {
    lastShownStep = -1;
    toast('Download done. Confirm the installation to update.');
  },
  /** @param message  why it didn't work, for the user */
  failed(message: string): void {
    lastShownStep = -1;
    toast(`The update didn't install: ${message}`, 'error');
  },
};
