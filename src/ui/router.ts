/**
 * Screen stack.
 *
 * Screens are kept alive while covered (hidden with display:none) so going
 * back is instant and restores the highlight and scroll position. To bound
 * memory on the TV, the stack is capped; the oldest screens above the
 * section root are destroyed first.
 */
import { focus, focusFirst, getFocused } from '../nav/focus';
import { releaseImages } from '../cache/imageCache';
import type { SectionId } from './navigate';

/** Max screens alive at once (section root + 5 levels of drill-down). */
const MAX_DEPTH = 6;

/**
 * Base class for screens. Subclasses build `this.el` in their constructor
 * and override the hooks they need.
 */
export class Screen {
  /** Root element of the screen. */
  readonly el: HTMLDivElement;
  /** Sidebar section this screen belongs to (highlights the nav item). */
  section: SectionId | null = null;
  /** Hide the sidebar (player, setup). */
  fullscreen = false;
  /** Set by the router when the screen is attached. */
  router: Router | null = null;
  /** True once destroy() ran; async work checks it before touching the DOM. */
  destroyed = false;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'screen';
  }

  /** Called once after the element is attached. Load data here. */
  mount(): void {}

  /** True while this screen is the visible one. */
  isTop(): boolean {
    return !!this.router && this.router.top === this;
  }

  /** Called when the screen becomes the top of the stack. */
  onShow(): void {}

  /** Called when another screen covers this one, or before destroy. */
  onHide(): void {}

  /**
   * Handles a key before default navigation.
   * @returns true when handled
   */
  onKey(_e: KeyboardEvent): boolean {
    return false;
  }

  /** Called when Back is pressed; return true to stay (e.g. close a panel). */
  onBack(): boolean {
    return false;
  }

  /** Puts the highlight on the screen's main element. */
  focusDefault(): void {
    focusFirst(this.el);
  }

  /** Frees resources. */
  destroy(): void {
    this.destroyed = true;
    releaseImages(this.el);
    if (this.el.parentNode) this.el.parentNode.removeChild(this.el);
  }
}

/** A screen on the stack, with what to restore when it is shown again. */
interface StackEntry {
  screen: Screen;
  focus: HTMLElement | null;
  scrollY: number;
}

/** Callbacks of the router. */
export interface RouterHooks {
  /** Runs whenever another screen becomes the visible one. */
  onChange?: (screen: Screen) => void;
}

export class Router {
  private readonly container: HTMLElement;
  private readonly hooks: RouterHooks;
  private readonly stack: StackEntry[] = [];

  /**
   * @param container  element screens are appended to
   * @param hooks      callbacks
   */
  constructor(container: HTMLElement, hooks?: RouterHooks) {
    this.container = container;
    this.hooks = hooks || {};
  }

  /** The visible screen. */
  get top(): Screen | null {
    const e = this.stack[this.stack.length - 1];
    return e ? e.screen : null;
  }

  /** Opens a screen on top of the current one. */
  push(screen: Screen): void {
    this.coverTop();
    this.stack.push({ screen, focus: null, scrollY: 0 });
    // Trim: keep the section root (index 0) and the newest screens.
    while (this.stack.length > MAX_DEPTH) {
      const dropped = this.stack.splice(1, 1)[0];
      dropped.screen.onHide();
      dropped.screen.destroy();
    }
    this.attach(screen);
  }

  /** Swaps the top screen for another without going back. */
  replaceTop(screen: Screen): void {
    const e = this.stack.pop();
    if (e) {
      e.screen.onHide();
      e.screen.destroy();
    }
    this.stack.push({ screen, focus: null, scrollY: 0 });
    this.attach(screen);
  }

  /** Replaces the whole stack with a single screen (sidebar sections). */
  reset(screen: Screen): void {
    let e = this.stack.pop();
    while (e) {
      e.screen.onHide();
      e.screen.destroy();
      e = this.stack.pop();
    }
    this.stack.push({ screen, focus: null, scrollY: 0 });
    this.attach(screen);
  }

  /**
   * Goes back one screen.
   * @returns false when already at the root
   */
  back(): boolean {
    if (this.stack.length <= 1) return false;
    const e = this.stack.pop();
    if (e) {
      e.screen.onHide();
      e.screen.destroy();
    }
    const prev = this.stack[this.stack.length - 1];
    prev.screen.el.style.display = '';
    window.scrollTo(0, prev.scrollY);
    if (prev.focus && document.documentElement.contains(prev.focus)) focus(prev.focus, { scroll: false });
    else prev.screen.focusDefault();
    prev.screen.onShow();
    if (this.hooks.onChange) this.hooks.onChange(prev.screen);
    return true;
  }

  /** Hides the current top screen, remembering highlight and scroll. */
  private coverTop(): void {
    const e = this.stack[this.stack.length - 1];
    if (!e) return;
    e.focus = getFocused();
    e.scrollY = window.pageYOffset;
    e.screen.onHide();
    e.screen.el.style.display = 'none';
  }

  private attach(screen: Screen): void {
    screen.router = this;
    this.container.appendChild(screen.el);
    window.scrollTo(0, 0);
    if (this.hooks.onChange) this.hooks.onChange(screen);
    screen.mount();
    screen.focusDefault();
    screen.onShow();
  }
}
