/**
 * The app that hosts this page, when it isn't webOS itself.
 *
 * On webOS the page is the app: keys arrive as webOS key codes and
 * `window.close()` closes it. The Android wrapper (android/) shows the same
 * page in a WebView and talks to it through two objects:
 *
 * - `window.AndroidHost`, which it adds (a Java interface): closing the app,
 *   keeping the screen on while a video plays, opening and sharing links,
 *   picture-in-picture, and installing an update (see updates.ts).
 * - `window.peertubeHost`, which this module adds: the wrapper hands it the
 *   remote's keys that a WebView doesn't pass to pages (Back, the media and
 *   colour keys), as the webOS key codes the rest of the app understands,
 *   and news of an update being downloaded.
 */
import { updateCallbacks } from './updates';


/** What the Android wrapper offers (see android/.../MainActivity.kt). */
interface AndroidHostBridge {
  /** Closes the app. */
  exit(): void;
  /** Opens a web page in the device's browser. */
  openUrl(url: string): void;
  /**
   * Downloads an APK and opens Android's installer with it. Progress and
   * failures come back through {@link PageApi}.
   * @param version  the version the release says it is, checked against the APK
   */
  installUpdate(apkUrl: string, version: string): void;
  /** True when Android's share sheet is available (phones and tablets, not TVs). */
  canShare(): boolean;
  /** Opens Android's share sheet with a link. */
  share(title: string, url: string): void;
  /** True when the device can show a video in a small window (Android 8+, most phones). */
  canPip(): boolean;
  /** Shrinks the app to a small window over other apps. */
  enterPip(): void;
  /**
   * Tells the app whether a video is playing, and its size: that keeps the
   * screen on, sets the small window's shape and its play/pause button, and
   * lets the app shrink to it by itself when the user leaves while playing.
   */
  setPlayback(playing: boolean, width: number, height: number): void;
}

/** What this page offers the wrapper. */
interface PageApi {
  /**
   * Delivers a key as if the page had received it.
   * @param keyCode  a webOS key code (see util/keys.ts)
   */
  key(keyCode: number): void;
  /** Update download progress, 0…1. */
  updateProgress(fraction: number): void;
  /** The update is downloaded and handed to Android's installer. */
  updateReady(): void;
  /** The update couldn't be downloaded or installed. */
  updateFailed(message: string): void;
  /** The app entered (true) or left (false) picture-in-picture. */
  pipChanged(inPip: boolean): void;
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

/** True where links can go to Android's share sheet. */
export function canShareNatively(): boolean {
  return !!window.AndroidHost && window.AndroidHost.canShare();
}

/** Opens Android's share sheet (check {@link canShareNatively} first). */
export function shareNatively(title: string, url: string): void {
  if (window.AndroidHost) window.AndroidHost.share(title, url);
}

/** True where the player can offer picture-in-picture. */
export function canPip(): boolean {
  return !!window.AndroidHost && window.AndroidHost.canPip();
}

/** Shrinks the app to a picture-in-picture window. */
export function enterPip(): void {
  if (window.AndroidHost) window.AndroidHost.enterPip();
}

/**
 * Tells the host whether a video plays. webOS keeps the screen awake by
 * itself; Android needs to be told, and uses it for picture-in-picture.
 * @param video  the player's video element (its size shapes the small window)
 */
export function reportPlayback(playing: boolean, video: HTMLVideoElement): void {
  if (window.AndroidHost) window.AndroidHost.setPlayback(playing, video.videoWidth, video.videoHeight);
}

/** Listeners for {@link onPipChange}. */
const pipListeners: Array<(inPip: boolean) => void> = [];

/**
 * Runs whenever the app enters or leaves picture-in-picture.
 * @returns a function that stops listening
 */
export function onPipChange(fn: (inPip: boolean) => void): () => void {
  pipListeners.push(fn);
  return () => {
    const i = pipListeners.indexOf(fn);
    if (i >= 0) pipListeners.splice(i, 1);
  };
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
    updateProgress: (fraction: number) => updateCallbacks.progress(fraction),
    updateReady: () => updateCallbacks.ready(),
    updateFailed: (message: string) => updateCallbacks.failed(message),
    pipChanged: (inPip: boolean) => {
      // The small window shows only the video (see .pip in app.css).
      document.body.classList.toggle('pip', inPip);
      pipListeners.forEach((fn) => fn(inPip));
    },
  };
}
