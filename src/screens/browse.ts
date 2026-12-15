/**
 * The Videos and Live sections: a grid of every video the instance knows,
 * with a toolbar for the sort order and for "all instances" vs "only this
 * instance". The choices are remembered per section for the session.
 */
import { Screen } from '../ui/router';
import { h } from '../util/dom';
import { Grid } from '../ui/grid';
import { videoCard } from '../ui/cards';
import { focusFirst } from '../nav/focus';
import {
  SORT_LABELS, listVideos, type VideoScope, type VideoSort,
} from '../api/peertube';
import type { Video } from '../api/types';
import { getServerConfig } from '../session';
import { shortCount } from '../util/format';

/** Which section this screen is. */
export type BrowseKind = 'videos' | 'live';

/** The view a section was left in, kept until the app closes. */
const remembered: Record<BrowseKind, { sort: VideoSort; scope: VideoScope }> = {
  videos: { sort: '-trending', scope: 'all' },
  live: { sort: '-publishedAt', scope: 'all' },
};

/** Sort orders offered in each section. */
const SORTS: Record<BrowseKind, VideoSort[]> = {
  videos: ['-trending', '-publishedAt', '-likes', '-views'],
  live: ['-publishedAt', '-views'],
};

export class BrowseScreen extends Screen {
  private readonly kind: BrowseKind;
  private readonly grid: Grid<Video>;
  private readonly countEl: HTMLElement;
  private readonly sortButtons = new Map<VideoSort, HTMLElement>();
  private readonly scopeButtons = new Map<VideoScope, HTMLElement>();
  private readonly toolbar: HTMLElement;

  constructor(kind: BrowseKind) {
    super();
    this.kind = kind;
    this.section = kind;
    this.el.classList.add('screen-browse');
    const view = remembered[kind];
    const cfg = getServerConfig();
    const local = cfg ? `Only ${cfg.instance.name}` : 'Only this instance';

    const toggle = (label: string, on: boolean, onSelect: () => void): HTMLElement => h('div', {
      class: 'button ghost toggle focusable' + (on ? ' on' : ''), onSelect,
    }, label);
    for (const sort of SORTS[kind]) {
      this.sortButtons.set(sort, toggle(SORT_LABELS[sort], sort === view.sort, () => this.setView({ sort })));
    }
    this.scopeButtons.set('all', toggle('All instances', view.scope === 'all', () => this.setView({ scope: 'all' })));
    this.scopeButtons.set('local', toggle(local, view.scope === 'local', () => this.setView({ scope: 'local' })));

    this.countEl = h('span', { class: 'page-count' });
    this.toolbar = h('div', { class: 'toolbar nav-group', 'data-no-memory': true }, [
      Array.from(this.sortButtons.values()),
      h('span', { class: 'toolbar-gap' }),
      Array.from(this.scopeButtons.values()),
    ]);
    this.grid = new Grid<Video>({
      kind: 'video',
      render: (v) => videoCard(v),
      fetchPage: (start, count) => this.fetch(start, count),
      emptyText: kind === 'live' ? 'No live streams right now.' : 'No videos here.',
      onCount: (n) => {
        this.countEl.textContent = n ? `${shortCount(n)} ${n === 1 ? 'video' : 'videos'}` : '';
      },
    });
    this.el.appendChild(h('div', { class: 'page-head' }, [
      h('h1', { class: 'page-title' }, kind === 'live' ? 'Live' : 'Videos'),
      this.countEl,
    ]));
    this.el.appendChild(this.toolbar);
    this.el.appendChild(this.grid.el);
  }

  /** One page of the current view. */
  private fetch(start: number, count: number): ReturnType<typeof listVideos> {
    const view = remembered[this.kind];
    return listVideos({
      start, count, sort: view.sort, scope: view.scope, live: this.kind === 'live' ? true : undefined,
    });
  }

  /** Changes the sort order or scope and reloads the grid. */
  private setView(patch: Partial<{ sort: VideoSort; scope: VideoScope }>): void {
    const view = Object.assign(remembered[this.kind], patch);
    this.sortButtons.forEach((b, sort) => b.classList.toggle('on', sort === view.sort));
    this.scopeButtons.forEach((b, scope) => b.classList.toggle('on', scope === view.scope));
    this.grid.reset();
  }

  override focusDefault(): void {
    if (!focusFirst(this.grid.el)) focusFirst(this.toolbar);
  }
}
