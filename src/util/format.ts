/**
 * Formatting helpers for durations, dates, counts and PeerTube text.
 */

/**
 * Formats seconds as h:mm:ss or m:ss.
 * @param sec  seconds; anything invalid shows as 0:00
 */
export function formatDuration(sec: number): string {
  if (!sec || !isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec % 60);
  const m = Math.floor(sec / 60) % 60;
  const hrs = Math.floor(sec / 3600);
  const ss = String(s).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Formats an ISO date as e.g. "11 Mar 2024".
 * @returns '' for a missing or invalid date
 */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/**
 * How long ago an ISO date was, e.g. "3 days ago"; dates older than a year
 * are shown as a date instead.
 * @param iso  the date
 * @param now  the current time in ms (for tests)
 */
export function timeAgo(iso: string | null | undefined, now?: number): string {
  if (!iso) return '';
  const then = new Date(iso).getTime();
  if (isNaN(then)) return '';
  const sec = Math.max(0, ((now === undefined ? Date.now() : now) - then) / 1000);
  const steps: Array<[number, string]> = [
    [60, 'second'], [60, 'minute'], [24, 'hour'], [7, 'day'], [4.35, 'week'], [12, 'month'],
  ];
  let value = sec;
  for (const [size, unit] of steps) {
    if (value < size) {
      const n = Math.max(1, Math.floor(value));
      return unit === 'second' ? 'just now' : `${n} ${unit}${n === 1 ? '' : 's'} ago`;
    }
    value /= size;
  }
  return formatDate(iso);
}

/**
 * A count in short form: 950, 1.2K, 34K, 1.5M.
 */
export function shortCount(n: number): string {
  if (!n || n < 0) return '0';
  if (n < 1000) return String(n);
  if (n < 10000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  if (n < 1000000) return `${Math.round(n / 1000)}K`;
  return `${(n / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
}

/** "1 view" / "1.2K views". */
export function countLabel(n: number, singular: string, plural?: string): string {
  return `${shortCount(n)} ${n === 1 ? singular : (plural || `${singular}s`)}`;
}

/**
 * Formats a byte count as e.g. "12.4 MB".
 */
export function formatBytes(bytes: number): string {
  if (!bytes) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  if (mb >= 10) return `${Math.round(mb)} MB`;
  return `${mb.toFixed(1)} MB`;
}

/**
 * Turns PeerTube's Markdown (descriptions) into plain text for the TV:
 * links keep their text, emphasis and heading marks are dropped, and runs of
 * blank lines are collapsed. A TV has no use for clickable links, and plain
 * text can't inject markup.
 */
export function markdownToText(md: string | null | undefined): string {
  if (!md) return '';
  return md
    .replace(/\r\n?/g, '\n')
    // Images: drop entirely.
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    // Links: [text](url) → text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    // Headings, block quotes and list bullets at line starts.
    .replace(/^\s{0,3}(#{1,6}|>)\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '• ')
    // Emphasis and inline code markers.
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[^\w*])[*_]([^*_\n]+)[*_](?=[^\w*]|$)/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
