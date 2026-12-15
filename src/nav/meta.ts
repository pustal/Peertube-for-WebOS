/**
 * Per-element data used by the navigation code, kept in a WeakMap instead of
 * ad-hoc properties on DOM nodes so it stays typed and is garbage-collected
 * with the element.
 */

/** Called when an element is activated (OK or a pointer click). */
export type SelectHandler = (el: HTMLElement) => void;
/** Called when an element gains the highlight. */
export type FocusHandler = (el: HTMLElement) => void;

/** Everything the app may attach to one element. */
export interface ElementMeta {
  /** Runs on OK / click (see nav/focus.ts select()). */
  onSelect?: SelectHandler;
  /** Runs when the element gets the highlight. */
  onFocus?: FocusHandler;
  /** For `nav-group` containers: the child that had the highlight last. */
  last?: HTMLElement | null;
  /** For `row-track` elements: the current horizontal shift in px. */
  trackX?: number;
}

const store = new WeakMap<Element, ElementMeta>();

/** The metadata of an element (created empty on first use). */
export function meta(el: Element): ElementMeta {
  let m = store.get(el);
  if (!m) {
    m = {};
    store.set(el, m);
  }
  return m;
}

/** The metadata of an element, or undefined when it has none. */
export function peekMeta(el: Element): ElementMeta | undefined {
  return store.get(el);
}
