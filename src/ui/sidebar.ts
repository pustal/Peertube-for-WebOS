/**
 * Left navigation rail. Collapsed to icons; widens to show labels while the
 * highlight is inside it.
 *
 * Notifications is only there when signed in on the current instance, with
 * the number of unread ones on it (see unread.ts).
 *
 * Under the sections it holds a tab for every saved instance (see
 * instances.ts): its logo (or initial), a dot when signed in there, and
 * "Add instance" at the end. Choosing a tab switches to that instance.
 */
import {
  brandMark, clear, h, icon, type IconName,
} from '../util/dom';
import { focus, onFocusChange } from '../nav/focus';
import { bindImage } from '../cache/imageCache';
import { meta } from '../nav/meta';
import { openSection, type SectionId } from './navigate';
import {
  instancesFull, onInstancesChange, savedInstances, type SavedInstance,
} from '../instances';
import { isSignedIn, onSessionChange, signedInAs } from '../api/auth';
import { getSettings, onSettingsChange } from '../settings';
import { onUnreadChange, unreadCount } from '../unread';

const SECTIONS: ReadonlyArray<{ id: SectionId; label: string; icon: IconName }> = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'search', label: 'Search', icon: 'search' },
  { id: 'following', label: 'Following', icon: 'heart' },
  { id: 'notifications', label: 'Notifications', icon: 'bell' },
  { id: 'videos', label: 'Videos', icon: 'grid' },
  { id: 'live', label: 'Live', icon: 'live' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];

/** What the rail asks the app to do. */
export interface SidebarActions {
  /** Switch to a saved instance. */
  onSwitch: (url: string) => void;
  /** Add (connect to) another instance. */
  onAdd: () => void;
}

export class Sidebar {
  readonly el: HTMLElement;
  private readonly items = new Map<SectionId, HTMLElement>();
  private readonly instanceLabel: HTMLElement;
  private readonly tabs: HTMLElement;
  private readonly actions: SidebarActions;
  /** The unread count on the Notifications item. */
  private readonly badge: HTMLElement;

  constructor(actions: SidebarActions) {
    this.actions = actions;
    this.badge = h('span', { class: 'nav-badge' });
    const list = SECTIONS.map((s) => {
      const item = h('div', {
        class: 'nav-item focusable',
        dataset: { section: s.id },
        onSelect: () => openSection(s.id),
      }, [icon(s.icon), h('span', { class: 'nav-label' }, s.label), s.id === 'notifications' ? this.badge : null]);
      this.items.set(s.id, item);
      return item;
    });
    this.instanceLabel = h('span', { class: 'brand-sub' });
    this.tabs = h('div', { class: 'instance-tabs scroll-y' });
    this.el = h('nav', { class: 'sidebar nav-group nav-zone no-scroll' }, [
      h('div', { class: 'brand' }, [
        brandMark(),
        h('span', { class: 'brand-words' }, [h('span', { class: 'brand-word' }, 'PeerTube'), this.instanceLabel]),
      ]),
      h('div', { class: 'nav-list' }, list),
      h('div', { class: 'nav-divider' }),
      this.tabs,
    ]);
    onFocusChange((el) => {
      this.el.classList.toggle('expanded', this.el.contains(el));
    });
    const redraw = (): void => {
      this.renderTabs();
      this.renderNotifications();
    };
    onInstancesChange(redraw);
    onSessionChange(redraw);
    onSettingsChange((next, prev) => {
      if (next.instanceUrl !== prev.instanceUrl) redraw();
    });
    onUnreadChange(() => this.renderNotifications());
    redraw();
  }

  /**
   * Shows Notifications only when signed in on the current instance, with
   * the unread count (99+ past 99).
   */
  private renderNotifications(): void {
    const item = this.items.get('notifications');
    if (!item) return;
    const signedIn = isSignedIn();
    // Hidden items can't take the highlight (the focus engine skips them).
    item.style.display = signedIn ? '' : 'none';
    const n = signedIn ? unreadCount() : 0;
    this.badge.textContent = n > 99 ? '99+' : String(n);
    this.badge.style.display = n > 0 ? '' : 'none';
  }

  /** Shows the instance's name under the logo. */
  setInstanceName(name: string): void {
    this.instanceLabel.textContent = name;
  }

  /** Draws a tab per saved instance, and "Add instance". */
  private renderTabs(): void {
    const focusedUrl = this.focusedTabUrl();
    clear(this.tabs);
    const current = getSettings().instanceUrl;
    for (const inst of savedInstances()) {
      const tab = this.tab(inst, inst.url === current);
      this.tabs.appendChild(tab);
      // The highlighted tab was redrawn: move the highlight to its new element.
      if (focusedUrl === inst.url) focus(tab, { scroll: false });
    }
    if (!instancesFull()) {
      this.tabs.appendChild(h('div', {
        class: 'nav-item instance-tab add-tab focusable', onSelect: () => this.actions.onAdd(),
      }, [h('span', { class: 'tab-logo' }, icon('plus')), h('span', { class: 'nav-label' }, 'Add instance')]));
    }
  }

  /** The URL of the tab that has the highlight, to keep it across redraws. */
  private focusedTabUrl(): string | null {
    const f = this.tabs.querySelector<HTMLElement>('.focused');
    return f && f.dataset.url ? f.dataset.url : null;
  }

  /** One instance tab. */
  private tab(inst: SavedInstance, active: boolean): HTMLElement {
    const user = signedInAs(inst.url);
    const initial = (inst.name || inst.url.replace(/^https?:\/\//, '')).charAt(0).toUpperCase();
    let logo: HTMLElement = h('span', { class: 'tab-initial' }, initial);
    if (inst.avatar) {
      // Through the bounded image cache, like every other image.
      const img = h('img', { class: 'tab-logo-img', alt: '' });
      bindImage(img, inst.avatar, { width: 96, eager: true });
      logo = img;
    }
    return h('div', {
      class: `nav-item instance-tab focusable${active ? ' active' : ''}`,
      dataset: { url: inst.url },
      onSelect: () => {
        if (!active) this.actions.onSwitch(inst.url);
      },
    }, [
      h('span', { class: 'tab-logo' }, [logo, isSignedIn(inst.url) ? h('span', { class: 'tab-dot' }) : null]),
      h('span', { class: 'nav-label tab-label' }, [
        h('span', { class: 'tab-name' }, inst.name),
        h('span', { class: 'tab-sub' }, user ? `Signed in as ${user}` : inst.url.replace(/^https?:\/\//, '')),
      ]),
    ]);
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
