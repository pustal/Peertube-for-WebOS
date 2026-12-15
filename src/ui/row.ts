/**
 * Horizontal row of cards ("shelf"), as used on Home, Search and channel
 * pages. The track slides with a transform (see nav/focus.ts) instead of
 * scrolling, which is much cheaper on TV GPUs.
 */
import { h } from '../util/dom';
import { meta } from '../nav/meta';
import { messageOf } from '../api/client';
import { skeletonCard, type CardKind } from './cards';

/** Options of {@link createRow}. */
export interface RowOptions<T> {
  title: string;
  /** Card shape (for the loading placeholders and the layout). */
  kind: CardKind;
  /** Draws one card. */
  render: (item: T) => HTMLElement;
  /** Loads the items; or pass `items`. */
  load?: () => Promise<T[]>;
  items?: T[];
  /** Hide the whole row when it is empty (default true). */
  hideWhenEmpty?: boolean;
  /** Shown in an empty row that is not hidden. */
  emptyText?: string;
  /** Runs when a card in the row gets the highlight. */
  onFocusItem?: (card: HTMLElement) => void;
}

/** A row and a promise of its item count once loaded. */
export interface Row {
  el: HTMLElement;
  ready: Promise<number>;
}

/** Creates a row. */
export function createRow<T>(opts: RowOptions<T>): Row {
  const track = h('div', { class: 'row-track' });
  const el = h('section', { class: `row row-${opts.kind} nav-group`, 'data-scroll': 'align' }, [
    h('h2', { class: 'row-title' }, opts.title),
    h('div', { class: 'row-viewport' }, track),
  ]);

  const fill = (list: T[]): number => {
    track.innerHTML = '';
    if (!list.length) {
      if (opts.hideWhenEmpty !== false) el.style.display = 'none';
      else track.appendChild(h('div', { class: 'row-empty' }, opts.emptyText || 'Nothing here yet.'));
      return 0;
    }
    el.style.display = '';
    for (const item of list) {
      const card = opts.render(item);
      if (opts.onFocusItem) meta(card).onFocus = opts.onFocusItem;
      track.appendChild(card);
    }
    return list.length;
  };

  let ready: Promise<number>;
  if (opts.items) {
    ready = Promise.resolve(fill(opts.items));
  } else if (opts.load) {
    for (let i = 0; i < 6; i += 1) track.appendChild(skeletonCard(opts.kind));
    ready = opts.load().then(fill, (err: unknown) => {
      console.warn('row failed', opts.title, err);
      track.innerHTML = '';
      track.appendChild(h('div', { class: 'row-empty' }, `Couldn't load: ${messageOf(err)}`));
      return 0;
    });
  } else {
    ready = Promise.resolve(fill([]));
  }
  return { el, ready };
}
