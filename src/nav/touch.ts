/**
 * Touch screens (phones and tablets running the Android wrapper).
 *
 * The app is made for a remote: a tap already works like a Magic Remote
 * click (see focus.ts), and pages scroll with a vertical swipe because the
 * page itself scrolls. Rows of cards, though, slide with a transform that
 * follows the highlight, so they don't scroll under a finger. This lets a
 * horizontal swipe slide them, within the same bounds the remote uses.
 */
import { meta } from './meta';

/** Pixels a finger must move before the gesture counts as a swipe. */
const SLOP = 8;

/** The row being swiped. */
interface Drag {
  track: HTMLElement;
  startX: number;
  startY: number;
  /** The row's shift when the finger came down. */
  fromX: number;
  maxShift: number;
  /** null until the gesture is known to be horizontal (true) or vertical (false). */
  horizontal: boolean | null;
}

let drag: Drag | null = null;

function onStart(e: TouchEvent): void {
  drag = null;
  if (e.touches.length !== 1 || !(e.target instanceof Element)) return;
  const track = e.target.closest<HTMLElement>('.row-track');
  if (!track || !track.parentElement) return;
  const t = e.touches[0];
  drag = {
    track,
    startX: t.clientX,
    startY: t.clientY,
    fromX: meta(track).trackX || 0,
    maxShift: Math.max(0, track.scrollWidth - track.parentElement.clientWidth),
    horizontal: null,
  };
}

function onMove(e: TouchEvent): void {
  const d = drag;
  if (!d || e.touches.length !== 1) return;
  const t = e.touches[0];
  const dx = t.clientX - d.startX;
  const dy = t.clientY - d.startY;
  if (d.horizontal === null) {
    if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
    d.horizontal = Math.abs(dx) > Math.abs(dy);
  }
  if (!d.horizontal) return; // a vertical swipe scrolls the page as usual
  e.preventDefault();
  const x = Math.min(d.maxShift, Math.max(0, d.fromX - dx));
  meta(d.track).trackX = x;
  d.track.style.transform = `translate3d(${-x}px,0,0)`;
}

function onEnd(): void {
  drag = null;
}

/** Turns on swiping, only on devices with a touch screen. */
export function initTouch(): void {
  if (!('ontouchstart' in window)) return;
  document.addEventListener('touchstart', onStart, { passive: true });
  // Not passive: a horizontal swipe must stop the page from scrolling.
  document.addEventListener('touchmove', onMove, { passive: false });
  document.addEventListener('touchend', onEnd, { passive: true });
  document.addEventListener('touchcancel', onEnd, { passive: true });
  document.body.classList.add('touch');
}
