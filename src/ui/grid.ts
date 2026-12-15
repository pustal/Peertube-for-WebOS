/**
 * Paged grid of cards with load-on-demand.
 *
 * Pages are fetched when the highlight gets within two rows of the end, so
 * nothing is requested that the user is not about to see. Far-away card
 * images are released by the image cache's IntersectionObserver.
 */
import { h } from '../util/dom';
import { meta } from '../nav/meta';
import { focusFirst, userActions } from '../nav/focus';
import { messageOf } from '../api/client';
import type { ResultList } from '../api/types';
import { skeletonCard, type CardKind } from './cards';

/** Fetches one page; `start` is the index of its first item. */
export type PageLoader<T> = (start: number, count: number) => Promise<ResultList<T>>;

/** Options of {@link Grid}. */
export interface GridOptions<T> {
  kind: CardKind;
  render: (item: T) => HTMLElement;
  fetchPage: PageLoader<T>;
  /** Items per page (default 30). */
  perPage?: number;
  emptyText?: string;
  /** Highlight the first card when page 1 arrives (default true). */
  autofocus?: boolean;
  /** Runs with the total count once known. */
  onCount?: (total: number) => void;
}

export class Grid<T> {
  readonly el: HTMLElement;
  private readonly opts: GridOptions<T>;
  private readonly perPage: number;
  private fetchPage: PageLoader<T>;
  /** Bumped by reset(), so answers to an older request are ignored. */
  private generation = 0;
  private total: number | null = null;
  private loaded = 0;
  private loading = false;
  /** The page that was loaded last (1-based; 0 = none yet). */
  private page = 0;
  /** Leave the highlight where it is when the first page arrives. */
  private holdFocus = false;

  constructor(opts: GridOptions<T>) {
    this.opts = opts;
    this.perPage = opts.perPage || 30;
    this.fetchPage = opts.fetchPage;
    this.el = h('div', { class: `grid grid-${opts.kind} nav-group` });
    this.reset();
  }

  /** True when every item is loaded. */
  get done(): boolean {
    return this.total !== null && this.loaded >= this.total;
  }

  /**
   * Clears the grid and starts again, optionally with a new page source
   * (e.g. another sort order).
   */
  reset(fetchPage?: PageLoader<T>): Promise<void> {
    if (fetchPage) this.fetchPage = fetchPage;
    // On a reload the highlight is on the toolbar button that was just
    // pressed: leave it there, so the user can keep adjusting the view.
    const cur = this.generation > 0 ? document.querySelector('.focused') : null;
    this.holdFocus = !!(cur && document.documentElement.contains(cur) && !this.el.contains(cur));
    this.generation += 1;
    this.page = 0;
    this.total = null;
    this.loaded = 0;
    this.loading = false;
    this.el.innerHTML = '';
    meta(this.el).last = null;
    this.el.classList.remove('is-empty');
    return this.loadMore();
  }

  /** Fetches the next page and appends its cards. */
  async loadMore(): Promise<void> {
    if (this.loading || this.done) return;
    this.loading = true;
    const gen = this.generation;
    const actionsBefore = userActions();
    const skeletons: HTMLElement[] = [];
    if (this.page === 0) {
      for (let i = 0; i < 12; i += 1) {
        const s = skeletonCard(this.opts.kind);
        skeletons.push(s);
        this.el.appendChild(s);
      }
    }
    try {
      const res = await this.fetchPage(this.loaded, this.perPage);
      if (gen !== this.generation) return; // a reset happened meanwhile
      for (const s of skeletons) this.el.removeChild(s);
      this.page += 1;
      this.total = res.total;
      if (this.opts.onCount) this.opts.onCount(res.total);
      const list = res.data || [];
      for (const item of list) {
        const card = this.opts.render(item);
        meta(card).onFocus = () => this.onCardFocus(card);
        this.el.appendChild(card);
      }
      this.loaded += list.length;
      if (list.length === 0) this.total = this.loaded; // guard against bad totals
      if (this.loaded === 0) {
        this.el.classList.add('is-empty');
        this.el.appendChild(h('div', { class: 'grid-empty' }, this.opts.emptyText || 'Nothing here.'));
      }
      // First page arrived: move the highlight into the grid unless the
      // user pressed something while waiting.
      if (this.page === 1 && this.opts.autofocus !== false && this.loaded > 0) {
        const screenEl = this.el.closest<HTMLElement>('.screen');
        const visible = !!screenEl && screenEl.style.display !== 'none';
        if (visible && !this.holdFocus && userActions() === actionsBefore) focusFirst(this.el);
      }
    } catch (err: unknown) {
      if (gen !== this.generation) return;
      for (const s of skeletons) if (s.parentNode) this.el.removeChild(s);
      this.el.appendChild(h('div', { class: 'grid-empty' }, `Couldn't load: ${messageOf(err)}`));
      // Stop asking for more after a failure.
      this.total = this.loaded;
    } finally {
      if (gen === this.generation) this.loading = false;
    }
  }

  /** Triggers the next page when the highlight nears the end. */
  private onCardFocus(card: HTMLElement): void {
    if (this.done || this.loading) return;
    const cards = this.el.children;
    let index = 0;
    for (let i = cards.length - 1; i >= 0; i -= 1) {
      if (cards[i] === card) {
        index = i;
        break;
      }
    }
    if (index >= this.loaded - this.columns() * 2) this.loadMore();
  }

  /** Number of cards per row, measured from layout. */
  private columns(): number {
    const cards = this.el.children;
    if (cards.length < 2) return 1;
    const top = (cards[0] as HTMLElement).offsetTop;
    let n = 0;
    while (n < cards.length && (cards[n] as HTMLElement).offsetTop === top) n += 1;
    return n || 1;
  }
}
