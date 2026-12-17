/**
 * User settings, persisted in localStorage.
 *
 * localStorage is fine here: the whole object is a few hundred bytes. Large
 * data (thumbnails) never goes in localStorage; see cache/imageCache.ts.
 */

const STORAGE_KEY = 'peertube.settings.v1';

/** Thumbnail cache size choices, in MB. 0 = keep thumbnails in RAM only. */
export const CACHE_BUDGETS_MB: readonly number[] = [0, 25, 50, 100, 200];

/**
 * Sensitive-content policy, as PeerTube names it. `hide` asks the server to
 * leave sensitive videos out of every list; `show` lists them like any other.
 */
export type NsfwPolicy = 'hide' | 'show';

/**
 * Preferred playback quality. `auto` uses the adaptive (HLS) stream when the
 * TV can play it; a number picks that height (or the nearest lower one).
 */
export type QualityPreference = 'auto' | 2160 | 1440 | 1080 | 720 | 480 | 360;

/** Choices for the Quality setting, best first. */
export const QUALITY_CHOICES: ReadonlyArray<{ value: QualityPreference; label: string }> = [
  { value: 'auto', label: 'Automatic (adapts to the connection)' },
  { value: 2160, label: '4K (2160p)' },
  { value: 1440, label: '1440p' },
  { value: 1080, label: 'Full HD (1080p)' },
  { value: 720, label: 'HD (720p)' },
  { value: 480, label: '480p' },
  { value: 360, label: '360p' },
];

/**
 * Which player plays HLS: hls.js (quick to seek and resume) or the TV's own
 * (lighter on the CPU; slow to seek on some models).
 */
export type HlsEngineChoice = 'hlsjs' | 'native';

/** Where Search looks: the current instance, or all of PeerTube (Sepia Search). */
export type SearchScope = 'instance' | 'everywhere';

/** Languages offered for subtitles, and used to name audio tracks. */
export const LANGUAGES: ReadonlyArray<{ code: string; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'fr', label: 'French' },
  { code: 'de', label: 'German' },
  { code: 'es', label: 'Spanish' },
  { code: 'it', label: 'Italian' },
  { code: 'pt', label: 'Portuguese' },
  { code: 'nl', label: 'Dutch' },
  { code: 'pl', label: 'Polish' },
  { code: 'sv', label: 'Swedish' },
  { code: 'ru', label: 'Russian' },
  { code: 'ja', label: 'Japanese' },
  { code: 'zh', label: 'Chinese' },
];

/** Every setting. */
export interface Settings {
  /** Base URL of the PeerTube instance, e.g. "https://framatube.org". */
  instanceUrl: string;
  /** Persistent thumbnail cache budget in MB (see CACHE_BUDGETS_MB). */
  cacheBudgetMB: number;
  /** Whether sensitive (NSFW) videos are listed. */
  nsfw: NsfwPolicy;
  /** Preferred playback quality. */
  quality: QualityPreference;
  /** Seconds skipped by Left/Right in the player. */
  skipBack: number;
  skipForward: number;
  /** Subtitles language to turn on by itself when a video has it ('' = off). */
  subtitleLanguage: string;
  /** Remember where you stopped watching (kept on the TV only). */
  rememberProgress: boolean;
  /** Where Search looks (the last choice is kept). */
  searchScope: SearchScope;
  /** Which player plays HLS streams. */
  hlsEngine: HlsEngineChoice;
  /** Show seek preview frames in the player when the instance has them. */
  seekPreview: boolean;
  /**
   * Audio language picked last in the player's Audio menu ('' = each
   * video's default track). Used for videos with several audio tracks.
   */
  audioLanguage: string;
  /** Android only: look for a newer release on GitHub once a day, at start-up. */
  updateCheck: boolean;
  /** Android only: keep playing (the sound) when the app is left or the screen locks. */
  backgroundPlay: boolean;
}

/** Default values for every setting. */
export const DEFAULTS: Readonly<Settings> = {
  instanceUrl: '',
  cacheBudgetMB: 50,
  nsfw: 'hide',
  quality: 'auto',
  skipBack: 10,
  skipForward: 30,
  subtitleLanguage: '',
  rememberProgress: true,
  searchScope: 'instance',
  seekPreview: true,
  hlsEngine: 'hlsjs',
  audioLanguage: '',
  updateCheck: true,
  backgroundPlay: false,
};

let current: Settings = load();
const listeners: Array<(next: Settings, prev: Settings) => void> = [];

/** Reads settings from storage, falling back to defaults for missing keys. */
function load(): Settings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return Object.assign({}, DEFAULTS, typeof parsed === 'object' && parsed !== null ? parsed as Partial<Settings> : {});
  } catch (e) {
    return Object.assign({}, DEFAULTS);
  }
}

/** Returns the current settings (treat as read-only). */
export function getSettings(): Readonly<Settings> {
  return current;
}

/** Updates some settings, persists them and notifies listeners. */
export function updateSettings(patch: Partial<Settings>): void {
  const prev = current;
  current = Object.assign({}, current, patch);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch (e) {
    console.warn('could not persist settings', e);
  }
  for (const fn of listeners) fn(current, prev);
}

/** Subscribes to settings changes. */
export function onSettingsChange(fn: (next: Settings, prev: Settings) => void): void {
  listeners.push(fn);
}
