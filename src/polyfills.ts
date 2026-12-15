/**
 * Small polyfills for the oldest supported engine (Chromium 53, webOS 4.x).
 *
 * esbuild lowers *syntax* (async/await, spread, optional chaining) but does
 * not add missing *library* functions, so the few we use are patched here.
 * Each one is only installed when the browser lacks it.
 */

/* eslint-disable no-extend-native */

if (!Object.entries) {
  Object.entries = <T>(obj: { [key: string]: T }): Array<[string, T]> => Object.keys(obj).map((k): [string, T] => [k, obj[k]]);
}

if (!Object.values) {
  Object.values = <T>(obj: { [key: string]: T }): T[] => Object.keys(obj).map((k) => obj[k]);
}

if (!String.prototype.padStart) {
  String.prototype.padStart = function padStart(this: string, len: number, fill?: string): string {
    let s = String(this);
    const f = fill === undefined ? ' ' : String(fill);
    while (s.length < len) s = f + s;
    return s.slice(-len);
  };
}

if (typeof Promise !== 'undefined' && !Promise.prototype.finally) {
  Promise.prototype.finally = function promiseFinally<T>(this: Promise<T>, fn?: (() => void) | null): Promise<T> {
    const run = (): Promise<void> => Promise.resolve(fn ? fn() : undefined);
    return this.then(
      (v) => run().then(() => v),
      (e: unknown) => run().then(() => { throw e; }),
    );
  };
}

export {};
