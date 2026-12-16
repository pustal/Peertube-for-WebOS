/**
 * Left navigation rail. Collapsed to icons; widens to show labels while the
 * highlight is inside it.
 */
import {
  brandMark, h, icon, type IconName,
} from '../util/dom';
import { onFocusChange } from '../nav/focus';
import { meta } from '../nav/meta';
import { openSection, type SectionId } from './navigate';

const SECTIONS: ReadonlyArray<{ id: SectionId; label: string; icon: IconName }> = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'search', label: 'Search', icon: 'search' },
  { id: 'following', label: 'Following', icon: 'heart' },
  { id: 'videos', label: 'Videos', icon: 'grid' },
  { id: 'live', label: 'Live', icon: 'live' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];

export class Sidebar {
  readonly el: HTMLElement;
  private readonly items = new Map<SectionId, HTMLElement>();
  private readonly instanceLabel: HTMLElement;

  constructor() {
    const list = SECTIONS.map((s) => {
      const item = h('div', {
        class: 'nav-item focusable',
        dataset: { section: s.id },
        onSelect: () => openSection(s.id),
      }, [icon(s.icon), h('span', { class: 'nav-label' }, s.label)]);
      this.items.set(s.id, item);
      return item;
    });
    this.instanceLabel = h('span', { class: 'brand-sub' });
    this.el = h('nav', { class: 'sidebar nav-group nav-zone no-scroll' }, [
      h('div', { class: 'brand' }, [
        brandMark(),
        h('span', { class: 'brand-words' }, [h('span', { class: 'brand-word' }, 'PeerTube'), this.instanceLabel]),
      ]),
      h('div', { class: 'nav-list' }, list),
    ]);
    onFocusChange((el) => {
      this.el.classList.toggle('expanded', this.el.contains(el));
    });
  }

  /** Shows the instance's name under the logo. */
  setInstanceName(name: string): void {
    this.instanceLabel.textContent = name;
  }

  /** Marks a section as active; entering the rail lands on it. */
  setActive(section: SectionId): void {
    this.items.forEach((item, id) => item.classList.toggle('active', id === section));
    const active = this.items.get(section);
    if (active) meta(this.el).last = active;
  }

  /** Shows or hides the rail (hidden in the player and setup). */
  setVisible(visible: boolean): void {
    this.el.style.display = visible ? '' : 'none';
    document.body.classList.toggle('no-sidebar', !visible);
  }
}
