/**
 * Bounded image cache for thumbnails and avatars.
 *
 * Why this exists
 * ---------------
 * LG TVs have only a few GB of storage for all apps. PeerTube serves its
 * thumbnails as full-size PNGs or JPEGs (a 1920×1080 preview can be 1 MB or
 * more), and the browser's HTTP cache would keep every one of them on disk.
 *
 * What this module does instead
 * -----------------------------
 * 1. Images are fetched with `cache: 'no-store'`, so the browser's own HTTP
 *    cache never writes them to disk.
 * 2. Each image is downscaled on a canvas to the size it is shown at (a video
 *    card is ~400px wide) and re-encoded as JPEG. A 1 MB PNG becomes ~20 KB.
 * 3. Only that small thumbnail is persisted, in IndexedDB. PeerTube's image
 *    file names are unique per version (a new thumbnail gets a new name), so
 *    the URL itself is the key and entries never go stale.
 * 4. The store has a hard byte budget (Settings → Image cache). When it is
 *    exceeded, least-recently-used thumbnails are deleted. Budget 0 keeps
 *    thumbnails in RAM only and writes nothing to storage.
 * 5. "Last used" timestamps are only rewritten when they are older than a few
 *    hours, so browsing does not turn into a constant stream of flash writes.
 * 6. Large images (backdrops) can be requested with `persist: false`; they
 *    live only in the RAM tier.
 *
 * The RAM tier is a small LRU of object URLs, also bounded in bytes, so the
 * app does not leak memory during long browsing sessions.
 */

const DB_NAME = 'peertube-thumbs';
const STORE = 'thumbs';
const DB_VERSION = 1;

/** Max decoded-blob bytes kept as object URLs in RAM. */
const MEMORY_BUDGET = 24 * 1024 * 1024;
/** Max simultaneous image downloads (TV Wi-Fi and CPU are both limited). */
const MAX_CONCURRENT = 4;
/** Only rewrite an entry's last-used time when it is older than this. */
const TOUCH_INTERVAL_MS = 6 * 60 * 60 * 1000;
/** When evicting, go this far below the budget to avoid evicting on every write. */
const EVICT_TARGET = 0.85;
/** Images smaller than this (bytes) and already small enough are stored as-is. */
const PASSTHROUGH_BYTES = 48 * 1024;

/** How an image should be stored and shown. */
export interface ImageOptions {
  /** Width in pixels to shrink to (the image's height follows its ratio). */
  width: number;
  /** JPEG quality 0–1 (default 0.8). */
  quality?: number;
  /** Keep transparency (stored as PNG/WebP instead of JPEG). */
  alpha?: boolean;
  /** False: RAM only, never written to storage (big backdrops). */
  persist?: boolean;
  /** Load straight away instead of when the image nears the viewport. */
  eager?: boolean;
}

/** One stored thumbnail in IndexedDB. */
interface StoredThumb {
  key: string;
  blob: Blob;
  bytes: number;
  /** Last use, ms since the epoch (the LRU index). */
  used: number;
}

/** One thumbnail in the RAM tier. */
interface MemoryEntry {
  url: string;
  bytes: number;
}

/** What is waiting to load into an <img>. */
interface ImageRequest {
  url: string;
  opts: ImageOptions;
}

/** Per-<img> loading state, kept off the element itself. */
interface ImageState {
  req: ImageRequest | null;
  loaded: boolean;
  queued: boolean;
}

let db: IDBDatabase | null = null;
let dbReady: Promise<void> | null = null;
let budgetBytes = 50 * 1024 * 1024;
let storedBytes = 0;

/** RAM tier: key → entry. A Map keeps insertion order, which is LRU order here. */
const memory = new Map<string, MemoryEntry>();
let memoryBytes = 0;

/** Downloads in progress, keyed by cache key, so duplicates share one fetch. */
const inflight = new Map<string, Promise<string>>();

/** Pending loads (LIFO: the most recently requested image is usually the one on screen). */
const queue: HTMLImageElement[] = [];
let active = 0;

const states = new WeakMap<HTMLImageElement, ImageState>();

let webpSupported: boolean | null = null;

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

/**
 * Opens the store and enforces the budget. Safe to call more than once.
 * @param budget  persistent budget in bytes; 0 disables persistence
 */
export function initImageCache(budget: number): Promise<void> {
  budgetBytes = Math.max(0, budget);
  if (!dbReady) {
    dbReady = openDb().then(scanSize).catch((e: unknown) => {
      console.warn('image cache: IndexedDB unavailable, using RAM only', e);
      db = null;
    });
  }
  return dbReady.then(() => evictIfNeeded());
}

/** Changes the persistent budget and evicts down to it immediately. */
export function setCacheBudget(bytes: number): Promise<void> {
  budgetBytes = Math.max(0, bytes);
  return (dbReady || Promise.resolve()).then(() => (budgetBytes === 0 ? clearImageCache() : evictIfNeeded()));
}

function openDb(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error('no indexedDB'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const store = req.result.createObjectStore(STORE, { keyPath: 'key' });
      store.createIndex('used', 'used');
    };
    req.onsuccess = () => {
      db = req.result;
      resolve();
    };
    req.onerror = () => reject(req.error);
  });
}

/** Sums the stored bytes once at startup (cursor over the records). */
function scanSize(): Promise<void> {
  return new Promise((resolve) => {
    storedBytes = 0;
    if (!db) {
      resolve();
      return;
    }
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).openCursor();
    req.onsuccess = () => {
      const cur = req.result;
      if (cur) {
        storedBytes += (cur.value as StoredThumb).bytes || 0;
        cur.continue();
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

// ---------------------------------------------------------------------------
// Public queries / maintenance
// ---------------------------------------------------------------------------

/** Current usage, for the Settings screen. */
export interface CacheStats {
  storedBytes: number;
  budgetBytes: number;
  memoryBytes: number;
  /** False when IndexedDB is unavailable (everything is RAM only). */
  persistent: boolean;
}

/** Current usage, for the Settings screen. */
export function cacheStats(): CacheStats {
  return {
    storedBytes, budgetBytes, memoryBytes, persistent: !!db,
  };
}

/** Deletes every stored thumbnail and drops the RAM tier. */
export function clearImageCache(): Promise<void> {
  memory.forEach((entry) => URL.revokeObjectURL(entry.url));
  memory.clear();
  memoryBytes = 0;
  const database = db;
  if (!database) {
    storedBytes = 0;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const tx = database.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).clear();
    tx.oncomplete = () => {
      storedBytes = 0;
      resolve();
    };
    tx.onerror = () => resolve();
  });
}

/** Deletes least-recently-used entries until under the budget. */
function evictIfNeeded(): Promise<void> {
  const database = db;
  if (!database || storedBytes <= budgetBytes) return Promise.resolve();
  const target = budgetBytes * EVICT_TARGET;
  return new Promise((resolve) => {
    const tx = database.transaction(STORE, 'readwrite');
    const req = tx.objectStore(STORE).index('used').openCursor();
    req.onsuccess = () => {
      const cur = req.result;
      if (cur && storedBytes > target) {
        storedBytes -= (cur.value as StoredThumb).bytes || 0;
        cur.delete();
        cur.continue();
      }
    };
    tx.oncomplete = () => {
      storedBytes = Math.max(0, storedBytes);
      resolve();
    };
    tx.onerror = () => resolve();
  });
}

// ---------------------------------------------------------------------------
// Keys
// ---------------------------------------------------------------------------

/**
 * Cache key of an image at a width: host and path, without the query (some
 * instances add cache-busting parameters), plus the target width.
 */
function keyFor(url: string, width: number): string {
  try {
    const u = new URL(url);
    return `${u.host}${u.pathname}@${width}`;
  } catch (e) {
    return `${url}@${width}`;
  }
}

// ---------------------------------------------------------------------------
// RAM tier
// ---------------------------------------------------------------------------

function memoryGet(key: string): string | null {
  const entry = memory.get(key);
  if (!entry) return null;
  // Re-insert to mark it as the most recently used.
  memory.delete(key);
  memory.set(key, entry);
  return entry.url;
}

function memoryPut(key: string, blob: Blob): string {
  memoryDelete(key);
  const url = URL.createObjectURL(blob);
  memory.set(key, { url, bytes: blob.size });
  memoryBytes += blob.size;
  while (memoryBytes > MEMORY_BUDGET && memory.size > 1) {
    const oldest = memory.keys().next().value;
    if (oldest === undefined) break;
    memoryDelete(oldest);
  }
  return url;
}

function memoryDelete(key: string): void {
  const entry = memory.get(key);
  if (!entry) return;
  // Images already decoded on screen keep showing after the URL is revoked.
  URL.revokeObjectURL(entry.url);
  memoryBytes -= entry.bytes;
  memory.delete(key);
}

// ---------------------------------------------------------------------------
// Persistent tier
// ---------------------------------------------------------------------------

function dbGet(key: string): Promise<StoredThumb | null> {
  const database = db;
  if (!database) return Promise.resolve(null);
  return new Promise((resolve) => {
    let tx: IDBTransaction;
    try {
      tx = database.transaction(STORE, 'readonly');
    } catch (e) {
      resolve(null);
      return;
    }
    const req = tx.objectStore(STORE).get(key);
    req.onsuccess = () => resolve((req.result as StoredThumb | undefined) || null);
    req.onerror = () => resolve(null);
  });
}

function dbPut(record: StoredThumb): void {
  const database = db;
  if (!database || budgetBytes === 0) return;
  // Never let a single image take more than a tenth of the budget.
  if (record.bytes > budgetBytes / 10) return;
  try {
    const tx = database.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(record);
    tx.oncomplete = () => {
      storedBytes += record.bytes;
      evictIfNeeded();
    };
  } catch (e) {
    // QuotaExceeded or similar: shrink and carry on.
    evictIfNeeded();
  }
}

function dbTouch(record: StoredThumb): void {
  const database = db;
  if (!database || Date.now() - record.used < TOUCH_INTERVAL_MS) return;
  record.used = Date.now();
  try {
    database.transaction(STORE, 'readwrite').objectStore(STORE).put(record);
  } catch (e) { /* not important */ }
}

// ---------------------------------------------------------------------------
// Download + resize
// ---------------------------------------------------------------------------

function supportsWebp(): boolean {
  if (webpSupported === null) {
    try {
      const c = document.createElement('canvas');
      c.width = 1;
      c.height = 1;
      webpSupported = c.toDataURL('image/webp').indexOf('data:image/webp') === 0;
    } catch (e) {
      webpSupported = false;
    }
  }
  return webpSupported;
}

/** Decodes a blob into an <img> element. */
function decode(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('decode failed'));
    };
    img.src = url;
  });
}

/**
 * Downscales an image blob to `width` pixels wide.
 * @returns the smaller of the shrunk image and the original
 */
async function shrink(blob: Blob, width: number, alpha: boolean, quality: number): Promise<Blob> {
  // SVGs are tiny already, and a canvas can't always draw them.
  if (/svg/.test(blob.type)) return blob;
  const img = await decode(blob);
  const w = img.naturalWidth || img.width;
  const hgt = img.naturalHeight || img.height;
  if (!w || !hgt) return blob;
  if (w <= width && blob.size <= PASSTHROUGH_BYTES) return blob;

  const scale = Math.min(1, width / w);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(hgt * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return blob;
  if (!alpha) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  const type = alpha ? (supportsWebp() ? 'image/webp' : 'image/png') : 'image/jpeg';
  const out = await new Promise<Blob | null>((resolve) => {
    if (canvas.toBlob) canvas.toBlob(resolve, type, quality);
    else resolve(null);
  });
  // Free the canvas backing store right away (matters on low-RAM TVs).
  canvas.width = 0;
  canvas.height = 0;
  return out && out.size < blob.size ? out : blob;
}

/**
 * Resolves an image to an object URL, going RAM → IndexedDB → network.
 * @returns an object URL for the (shrunk) image
 */
export function resolveImage(url: string, opts: ImageOptions): Promise<string> {
  const width = opts.width || 400;
  const key = keyFor(url, width);

  const hit = memoryGet(key);
  if (hit) return Promise.resolve(hit);
  const pending = inflight.get(key);
  if (pending) return pending;

  const job = (async (): Promise<string> => {
    const persist = opts.persist !== false && budgetBytes > 0;
    if (persist) {
      const rec = await dbGet(key);
      if (rec && rec.blob) {
        dbTouch(rec);
        return memoryPut(key, rec.blob);
      }
    }

    const res = await fetch(url, { cache: 'no-store', credentials: 'omit' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const type = res.headers.get('Content-Type') || '';
    if (type.indexOf('image/') !== 0) throw new Error(`not an image (${type || 'unknown type'})`);
    const original = await res.blob();
    let small: Blob;
    try {
      small = await shrink(original, width, !!opts.alpha, opts.quality || 0.8);
    } catch (e) {
      // Undecodable: show nothing rather than storing a possibly huge original.
      throw new Error('image could not be decoded');
    }
    if (persist) dbPut({ key, blob: small, bytes: small.size, used: Date.now() });
    return memoryPut(key, small);
  })();

  inflight.set(key, job);
  const done = (): void => {
    inflight.delete(key);
  };
  job.then(done, done);
  return job;
}

// ---------------------------------------------------------------------------
// <img> binding with lazy loading
// ---------------------------------------------------------------------------

function stateOf(img: HTMLImageElement): ImageState {
  let s = states.get(img);
  if (!s) {
    s = { req: null, loaded: false, queued: false };
    states.set(img, s);
  }
  return s;
}

/**
 * Loads images only when near the viewport, and drops the pixels of images
 * that scroll far away, so long grids don't hold thousands of decoded bitmaps.
 */
const observer = typeof IntersectionObserver !== 'undefined'
  ? new IntersectionObserver(onIntersect, { rootMargin: '60% 60%' })
  : null;

function onIntersect(entries: IntersectionObserverEntry[]): void {
  for (const entry of entries) {
    const img = entry.target as HTMLImageElement;
    const st = stateOf(img);
    if (entry.isIntersecting || entry.intersectionRatio > 0) {
      if (!st.loaded && !st.queued) enqueue(img);
    } else if (st.loaded) {
      // Far off screen: release the bitmap; it reloads (from RAM or
      // IndexedDB, not the network) if the user comes back.
      img.removeAttribute('src');
      img.classList.remove('loaded');
      st.loaded = false;
    }
  }
}

function enqueue(img: HTMLImageElement): void {
  stateOf(img).queued = true;
  queue.push(img);
  // Deferred so an image created and appended in the same task is in the
  // document by the time the queue runs.
  Promise.resolve().then(pump);
}

function pump(): void {
  while (active < MAX_CONCURRENT && queue.length) {
    const img = queue.pop();
    if (!img) break;
    const st = stateOf(img);
    st.queued = false;
    // (Node.isConnected needs Chromium 54, so use contains())
    const req = st.req;
    if (!req || st.loaded || !document.documentElement.contains(img)) continue;
    active += 1;
    resolveImage(req.url, req.opts)
      .then((objectUrl) => {
        if (st.req !== req) return; // the element was re-bound meanwhile
        img.onload = () => img.classList.add('loaded');
        img.src = objectUrl;
        st.loaded = true;
      })
      .catch(() => {
        img.classList.add('failed');
      })
      .then(() => {
        active -= 1;
        pump();
      });
  }
}

/**
 * Binds an <img> element to an image URL. The image loads when it nears the
 * viewport (or at once with `eager`).
 * @param img   the element
 * @param url   image URL; null marks the image as missing
 * @param opts  size and storage options
 */
export function bindImage(img: HTMLImageElement, url: string | null | undefined, opts: ImageOptions): void {
  const st = stateOf(img);
  if (!url) {
    st.req = null;
    img.removeAttribute('src');
    img.classList.add('failed');
    return;
  }
  img.classList.remove('failed', 'loaded');
  st.req = { url, opts };
  st.loaded = false;
  if (observer && !opts.eager) {
    observer.observe(img);
  } else {
    enqueue(img);
  }
}

/** Stops observing every image inside a removed subtree. */
export function releaseImages(root: Element): void {
  const imgs = root.querySelectorAll('img');
  for (let i = 0; i < imgs.length; i += 1) {
    if (observer) observer.unobserve(imgs[i]);
    const st = states.get(imgs[i]);
    if (st) st.req = null;
  }
}
