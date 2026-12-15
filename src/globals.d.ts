/**
 * Ambient declarations for values that exist at run time but are not part of
 * the standard DOM typings.
 */

/** App version from appinfo.json, injected by build.mjs. */
declare const __APP_VERSION__: string;
/** True in `--dev` builds, injected by build.mjs. */
declare const __DEV__: boolean;

/**
 * webOS's bridge to the Luna service bus. Only present when running as an
 * app on a webOS TV (not in a desktop browser).
 */
interface PalmServiceBridge {
  onservicecallback: ((message: string) => void) | null;
  call(uri: string, payload: string): void;
  cancel(): void;
}

interface Window {
  PalmServiceBridge?: new () => PalmServiceBridge;
}
