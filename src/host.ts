/**
 * The app that hosts this page, when it isn't webOS itself.
 *
 * On webOS the page is the app: keys arrive as webOS key codes and
 * `window.close()` closes it. The Android wrapper (android/) shows the same
 * page in a WebView and talks to it through two objects:
 *
 * - `window.AndroidHost`, which it adds (a Java interface): closing the app,
 *   keeping the screen on while a video plays, and opening links.
 * - `window.peertubeHost`, which this module adds: the wrapper hands it the
 *   remote's keys that a WebView doesn't pass to pages (Back, the media and
 *   colour keys), as the webOS key codes the rest of the app understands.
 */

/** What the Android wrapper offers (see android/.../MainActivity.kt). */
interface AndroidHostBridge {
  /** Closes the app. */
  exit(): void;
  /** Keeps the screen on (true) or lets it sleep again (false). */
  keepScreenOn(on: boolean): void;
  /** Opens a web page in the device's browser. */
  openUrl(url: string): void;
}

/** What this page offers the wrapper. */
interface PageApi {
  /**
   * Delivers a key as if the page had received it.
   * @param keyCode  a webOS key code (see util/keys.ts)
   */
  key(keyCode: number): void;
}

declare global {
  interface Window {
    AndroidHost?: AndroidHostBridge;
    peertubeHost?: PageApi;
  }
}

/** True inside the Android wrapper. */
export function isAndroidHost(): boolean {
  return !!window.AndroidHost;
}

/** Closes the app (on webOS, and in the Android wrapper). */
export function exitApp(): void {
  if (window.AndroidHost) window.AndroidHost.exit();
  else window.close(); // webOS; in a desktop browser this does nothing
}

/**
 * Opens a web page in the device's own browser.
 * @returns false when there is no host app to ask (webOS has its own way)
 */
export function openInHostBrowser(url: string): boolean {
  if (!window.AndroidHost) return false;
  window.AndroidHost.openUrl(url);
  return true;
}

/**
 * Keeps the screen awake while a video plays. webOS does this by itself;
 * Android needs to be told.
 */
export function keepScreenOn(on: boolean): void {
  if (window.AndroidHost) window.AndroidHost.keepScreenOn(on);
}

/**
 * Lets the wrapper send keys: each one becomes a keydown event on the
 * document, with its keyCode set, so the usual key handling runs.
 */
export function listenToHost(): void {
  window.peertubeHost = {
    key(keyCode: number): void {
      const e = document.createEvent('KeyboardEvent');
      e.initEvent('keydown', true, true);
      // keyCode is read-only on real events; define it on this one.
      Object.defineProperty(e, 'keyCode', { get: () => keyCode });
      Object.defineProperty(e, 'which', { get: () => keyCode });
      document.dispatchEvent(e);
    },
  };
}
