/**
 * Tiny DOM helpers. The app deliberately avoids a UI framework: TVs have slow
 * CPUs and little RAM, and a few hundred lines of direct DOM code keeps the
 * bundle small and the frame rate predictable.
 */
import { meta, type FocusHandler, type SelectHandler } from '../nav/meta';

/** Plain attribute values; null, undefined and false mean "leave it out". */
type AttrValue = string | number | boolean | null | undefined;

/**
 * Attributes accepted by {@link h}. Besides the special keys below, any
 * other key is set with setAttribute, and keys starting with `on` followed
 * by an upper-case letter (e.g. `onClick`, `onInput`) add an event listener.
 */
export interface Attrs {
  /** className string. */
  class?: string;
  /** Inline styles, merged into element.style. */
  style?: Partial<Record<StyleKey, string>>;
  /** Merged into element.dataset. */
  dataset?: Record<string, string>;
  /** Called when the element is activated with OK or a click (see nav/focus.ts). */
  onSelect?: SelectHandler;
  /** Called when the element gains the highlight. */
  onFocus?: FocusHandler;
  /** Sets textContent. */
  text?: string;
  [attribute: string]: AttrValue | EventListener | SelectHandler | Partial<Record<StyleKey, string>> | Record<string, string> | undefined;
}

/** Writable string properties of CSSStyleDeclaration (e.g. 'width'). */
type StyleKey = {
  [K in keyof CSSStyleDeclaration]: CSSStyleDeclaration[K] extends string ? K : never
}[keyof CSSStyleDeclaration] & string;

/** What {@link append} accepts as children. */
export type Child = Node | string | number | null | undefined | false | Child[];

/**
 * Creates an element.
 *
 * @example h('div', { class: 'card focusable', onSelect: fn }, [h('span', null, 'Hi')])
 *
 * @param tag       Tag name, e.g. 'div'.
 * @param attrs     Attributes (see {@link Attrs}).
 * @param children  Nested arrays, nodes, strings or numbers; null is ignored.
 */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Attrs | null, children?: Child): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) {
    for (const key of Object.keys(attrs)) {
      const val = attrs[key];
      if (val === null || val === undefined || val === false) continue;
      if (key === 'class') el.className = String(val);
      else if (key === 'style') Object.assign(el.style, val);
      else if (key === 'dataset') Object.assign(el.dataset, val);
      else if (key === 'onSelect') meta(el).onSelect = val as SelectHandler;
      else if (key === 'onFocus') meta(el).onFocus = val as FocusHandler;
      else if (key === 'text') el.textContent = String(val);
      else if (/^on[A-Z]/.test(key) && typeof val === 'function') el.addEventListener(key.slice(2).toLowerCase(), val as EventListener);
      else el.setAttribute(key, val === true ? '' : String(val));
    }
  }
  append(el, children);
  return el;
}

/** Appends children (nested arrays, nodes, strings; null is ignored). */
export function append(parent: Node, children: Child): void {
  if (children === null || children === undefined || children === false) return;
  if (Array.isArray(children)) {
    for (const c of children) append(parent, c);
  } else if (children instanceof Node) {
    parent.appendChild(children);
  } else {
    parent.appendChild(document.createTextNode(String(children)));
  }
}

/** Removes all children of an element. */
export function clear(el: Element): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

/** Inline SVG icon set (stroke icons, 24x24 viewBox, currentColor). */
const ICONS = {
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
  grid: '<rect x="3" y="3" width="7.5" height="7.5" rx="1"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1"/>',
  live: '<circle cx="12" cy="12" r="2.5" fill="currentColor"/><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M4.9 4.9a10 10 0 0 0 0 14.2M19.1 4.9a10 10 0 0 1 0 14.2"/>',
  play: '<path d="M7 4l13 8-13 8z" fill="currentColor"/>',
  pause: '<path d="M7 4h4v16H7zM14 4h4v16h-4z" fill="currentColor"/>',
  back10: '<path d="M4 12a8 8 0 1 0 3-6.3"/><path d="M4 3v5h5"/><text x="12" y="15.5" font-size="7" text-anchor="middle" fill="currentColor" stroke="none">10</text>',
  fwd30: '<path d="M20 12a8 8 0 1 1-3-6.3"/><path d="M20 3v5h-5"/><text x="12" y="15.5" font-size="7" text-anchor="middle" fill="currentColor" stroke="none">30</text>',
  restart: '<path d="M4 4v16"/><path d="M13 5l-7 7 7 7zM21 5l-7 7 7 7z" fill="currentColor"/>',
  captions: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 10.5a2.5 2.5 0 1 0 0 3M17 10.5a2.5 2.5 0 1 0 0 3"/>',
  quality: '<path d="M4 7h16M4 12h10M4 17h6"/>',
  speed: '<path d="M12 20a8 8 0 1 1 8-8"/><path d="M12 12l4-4"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/>',
  check: '<path d="M4 12l5 5L20 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  list: '<path d="M4 6h12M4 12h12M4 18h8"/><path d="M17 15l4 2.5-4 2.5z" fill="currentColor"/>',
  next: '<path d="M5 4l11 8-11 8z" fill="currentColor"/><path d="M19 4v16"/>',
  prev: '<path d="M19 4L8 12l11 8z" fill="currentColor"/><path d="M5 4v16"/>',
  shuffle: '<path d="M3 7h4l10 10h4M3 17h4l3-3M14 10l3-3h4M18 4l3 3-3 3M18 14l3 3-3 3"/>',
  heart: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  thumbUp: '<path d="M7 11v9H4v-9zM7 11l4-8a2 2 0 0 1 2.5 2.5L12.5 10H19a2 2 0 0 1 2 2.3l-1.2 6A2 2 0 0 1 17.8 20H7"/>',
  thumbDown: '<path d="M17 13V4h3v9zM17 13l-4 8a2 2 0 0 1-2.5-2.5l1-4.5H5a2 2 0 0 1-2-2.3l1.2-6A2 2 0 0 1 6.2 4H17"/>',
  comment: '<path d="M4 5h16v11H9l-5 4z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  pip: '<rect x="3" y="5" width="18" height="14" rx="2"/><rect x="12" y="11" width="7" height="6" rx="1" fill="currentColor"/>',
  share: '<circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="M8.2 10.8l7.6-4.1M8.2 13.2l7.6 4.1"/>',
  audio: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
} as const;

/** Name of an icon in the built-in set. */
export type IconName = keyof typeof ICONS;

/**
 * Returns an inline SVG icon element.
 * @param name  icon name
 * @param cls   extra class names
 */
export function icon(name: IconName, cls?: string): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = 'icon' + (cls ? ' ' + cls : '');
  span.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + ICONS[name] + '</svg>';
  return span;
}

/**
 * The app's logo, as used in the sidebar and on the setup screen: the same
 * image as the launcher icon (made by scripts/make-icons.py), so the app and
 * its icon always match.
 */
export function brandMark(): HTMLImageElement {
  return h('img', { class: 'brand-mark', src: 'icons/largeIcon.png', alt: '' });
}
