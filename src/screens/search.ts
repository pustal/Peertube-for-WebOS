/**
 * Search for videos and channels, either on the instance (which includes
 * the instances it follows) or on all of PeerTube with Sepia Search
 * (https://sepiasearch.org, run by Framasoft). The choice is remembered.
 *
 * Press OK on the field to open the TV keyboard. Results update shortly
 * after typing stops; press Down to leave the field and browse them.
 */
import { Screen } from '../ui/router';
import { clear, h, icon } from '../util/dom';
import { createRow } from '../ui/row';
import { channelCard, playlistCard, videoCard } from '../ui/cards';
import { focus } from '../nav/focus';
import { KEY } from '../util/keys';
import {
  searchChannels, searchPlaylists, searchVideos, sepiaSearchChannels, sepiaSearchPlaylists, sepiaSearchVideos,
} from '../api/peertube';
import { getSettings, updateSettings, type SearchScope } from '../settings';
import { getServerConfig } from '../session';
import type { Video, VideoChannel, VideoPlaylist } from '../api/types';

const DEBOUNCE_MS = 600;
const PER_ROW = 24;

export class SearchScreen extends Screen {
  private readonly input: HTMLInputElement;
  private readonly results: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly scopeButtons = new Map<SearchScope, HTMLElement>();
  private timer = 0;
  private lastQuery = '';
  /** Bumped per search, so late answers to an older search are ignored. */
  private generation = 0;

  constructor() {
    super();
    this.section = 'search';
    this.el.classList.add('screen-search');
    this.input = h('input', {
      class: 'search-input focusable',
      type: 'search',
      placeholder: 'Search videos, channels and playlists',
      autocomplete: 'off',
      spellcheck: 'false',
      'data-autofocus': true,
      onInput: () => this.schedule(),
    });
    this.results = h('div', { class: 'search-results' });
    this.hint = h('p', { class: 'search-hint' }, 'Press OK to type.');
    const cfg = getServerConfig();
    const scope = getSettings().searchScope;
    const toggle = (value: SearchScope, label: string): HTMLElement => {
      const b = h('div', {
        class: 'button ghost toggle focusable' + (value === scope ? ' on' : ''),
        onSelect: () => this.setScope(value),
      }, label);
      this.scopeButtons.set(value, b);
      return b;
    };
    this.el.appendChild(h('div', { class: 'search-bar' }, [icon('search'), this.input]));
    this.el.appendChild(h('div', { class: 'toolbar search-scope nav-group', 'data-no-memory': true }, [
      toggle('instance', cfg ? `On ${cfg.instance.name}` : 'On this instance'),
      toggle('everywhere', 'All of PeerTube (Sepia Search)'),
    ]));
    this.el.appendChild(this.hint);
    this.el.appendChild(this.results);
  }

  /** Switches between this instance and Sepia Search, and searches again. */
  private setScope(scope: SearchScope): void {
    updateSettings({ searchScope: scope });
    this.scopeButtons.forEach((b, value) => b.classList.toggle('on', value === scope));
    this.lastQuery = '';
    this.run();
  }

  /** Searches once typing pauses. */
  private schedule(): void {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.run(), DEBOUNCE_MS);
  }

  private run(): void {
    const text = this.input.value.trim();
    if (text === this.lastQuery) return;
    this.lastQuery = text;
    this.generation += 1;
    const gen = this.generation;
    clear(this.results);
    if (text.length < 2) {
      this.hint.textContent = 'Type at least two letters.';
      return;
    }
    this.hint.textContent = '';
    const page = { start: 0, count: PER_ROW };
    const everywhere = getSettings().searchScope === 'everywhere';
    const findVideos = everywhere ? sepiaSearchVideos : searchVideos;
    const findChannels = everywhere ? sepiaSearchChannels : searchChannels;
    const findPlaylists = everywhere ? sepiaSearchPlaylists : searchPlaylists;
    const rows = [
      createRow<Video>({
        title: 'Videos', kind: 'video', render: (v) => videoCard(v), load: () => findVideos(text, page).then((r) => r.data),
      }),
      createRow<VideoChannel>({
        title: 'Channels', kind: 'channel', render: (c) => channelCard(c), load: () => findChannels(text, page).then((r) => r.data),
      }),
      createRow<VideoPlaylist>({
        title: 'Playlists',
        kind: 'playlist',
        render: (p) => playlistCard(p),
        load: () => findPlaylists(text, page).then((r) => r.data.filter((p) => p.videosLength > 0)),
      }),
    ];
    for (const r of rows) this.results.appendChild(r.el);
    Promise.all(rows.map((r) => r.ready)).then((counts) => {
      if (gen !== this.generation) return;
      if (counts.every((n) => !n)) this.hint.textContent = `Nothing found for “${text}”.`;
    });
  }

  /**
   * While typing: Up/Down leave the field, OK closes the keyboard and
   * searches immediately.
   */
  override onKey(e: KeyboardEvent): boolean {
    if (document.activeElement !== this.input) return false;
    if (e.keyCode === KEY.ENTER) {
      this.input.blur();
      window.clearTimeout(this.timer);
      this.run();
      return true;
    }
    if (e.keyCode === KEY.DOWN || e.keyCode === KEY.UP) {
      this.input.blur();
      return false; // let navigation move the highlight
    }
    return e.keyCode === KEY.LEFT || e.keyCode === KEY.RIGHT; // caret movement stays in the field
  }

  override onBack(): boolean {
    if (document.activeElement === this.input) {
      this.input.blur();
      focus(this.input);
      return true;
    }
    return false;
  }

  override onHide(): void {
    window.clearTimeout(this.timer);
  }
}
