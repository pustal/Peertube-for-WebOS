/**
 * First-run / change-instance screen.
 *
 * PeerTube is a network of independent sites ("instances"). The app browses
 * one at a time: its own videos and those of the instances it follows. The
 * user types an address, or picks one of the largest instances from the
 * public directory.
 */
import { Screen } from '../ui/router';
import { brandMark, clear, h } from '../util/dom';
import { focus, focusFirst } from '../nav/focus';
import { KEY } from '../util/keys';
import { getSettings } from '../settings';
import { connectTo } from '../session';
import { FALLBACK_INSTANCES, popularInstances } from '../api/directory';
import type { DirectoryInstance } from '../api/types';
import { shortCount } from '../util/format';
import { messageOf } from '../api/client';

/** How many directory instances to list. */
const SUGGESTIONS = 30;

/** Options of {@link SetupScreen}. */
export interface SetupOptions {
  /** Runs after a successful connection. */
  onConnected: () => void;
  /** A message to show straight away (e.g. the saved instance is down). */
  error?: string;
  /** Adding another instance (opened over the app; Back cancels). */
  adding?: boolean;
}

export class SetupScreen extends Screen {
  private readonly opts: SetupOptions;
  private readonly input: HTMLInputElement;
  private readonly button: HTMLElement;
  private readonly status: HTMLElement;
  private readonly list: HTMLElement;
  private busy = false;

  /**
   * @param opts  see {@link SetupOptions}
   */
  constructor(opts: SetupOptions) {
    super();
    this.opts = opts;
    this.fullscreen = true;
    this.el.classList.add('screen-setup');

    // Adding another instance starts empty; otherwise the saved one is shown.
    const saved = opts.adding ? '' : getSettings().instanceUrl.replace(/^https?:\/\//, '');
    this.input = h('input', {
      class: 'field-input focusable',
      type: 'url',
      value: saved,
      placeholder: 'e.g. framatube.org',
      autocomplete: 'off',
      autocapitalize: 'off',
      spellcheck: 'false',
      'data-autofocus': true,
    });
    this.button = h('div', { class: 'button primary focusable', onSelect: () => this.submit(this.input.value) }, 'Connect');
    this.status = h('p', { class: 'setup-status' + (opts.error ? ' error' : '') }, opts.error || '');
    this.list = h('div', { class: 'instance-list scroll-y nav-group' }, h('p', { class: 'setup-help' }, 'Loading the instance directory…'));

    this.el.appendChild(h('div', { class: 'setup-columns' }, [
      h('div', { class: 'setup-panel nav-zone' }, [
        h('div', { class: 'setup-brand' }, [brandMark(), h('span', { class: 'setup-word' }, 'PeerTube')]),
        h('h1', { class: 'setup-title' }, opts.adding ? 'Add an instance' : 'Choose an instance'),
        h('p', { class: 'setup-help' }, opts.adding
          ? 'It gets a tab in the sidebar next to your other instances, with its own sign-in. Back returns without adding.'
          : 'PeerTube is a network of independent video sites, called instances. You will see the videos of the one you choose, and of the instances it follows. You can add more later; each gets a tab in the sidebar.'),
        h('label', { class: 'field' }, [h('span', { class: 'field-label' }, 'Instance address'), this.input]),
        this.button,
        this.status,
      ]),
      h('div', { class: 'setup-side nav-zone' }, [
        h('h2', { class: 'settings-heading' }, 'Popular instances'),
        this.list,
        h('p', { class: 'setup-note' }, 'From the public directory at instances.joinpeertube.org. Each instance has its own rules and content.'),
      ]),
    ]));
  }

  override mount(): void {
    popularInstances(SUGGESTIONS)
      .then((list) => this.renderInstances(list.length ? list : FALLBACK_INSTANCES))
      .catch(() => this.renderInstances(FALLBACK_INSTANCES, 'The directory could not be reached.'));
  }

  /** Fills the list of suggested instances. */
  private renderInstances(list: readonly DirectoryInstance[], note?: string): void {
    if (this.destroyed) return;
    clear(this.list);
    if (note) this.list.appendChild(h('p', { class: 'setup-help' }, note));
    for (const inst of list) {
      const facts = [
        inst.host,
        typeof inst.totalLocalVideos === 'number' ? `${shortCount(inst.totalLocalVideos)} videos` : null,
        inst.languages && inst.languages.length ? inst.languages.slice(0, 3).join(', ').toUpperCase() : null,
      ].filter((s): s is string => !!s);
      this.list.appendChild(h('div', {
        class: 'instance-item focusable',
        onSelect: () => {
          this.input.value = inst.host;
          this.submit(inst.host);
        },
      }, [
        h('div', { class: 'instance-name' }, inst.name || inst.host),
        h('div', { class: 'instance-facts' }, facts.map((f) => h('span', null, f))),
        inst.shortDescription ? h('div', { class: 'instance-desc' }, inst.shortDescription) : null,
      ]));
    }
  }

  /** Checks the address and connects. */
  private async submit(address: string): Promise<void> {
    if (this.busy) return;
    if (!address.trim()) {
      this.setStatus('Enter an instance address, or pick one from the list.', true);
      focus(this.input);
      return;
    }
    this.busy = true;
    this.setStatus('Connecting…', false);
    this.button.classList.add('disabled');
    try {
      const cfg = await connectTo(address);
      this.setStatus(`Connected to ${cfg.instance.name} (PeerTube ${cfg.serverVersion}).`, false);
      this.opts.onConnected();
    } catch (err: unknown) {
      this.setStatus(messageOf(err), true);
      this.button.classList.remove('disabled');
      focus(this.button);
    } finally {
      this.busy = false;
    }
  }

  private setStatus(text: string, isError: boolean): void {
    this.status.textContent = text;
    this.status.className = 'setup-status' + (isError ? ' error' : '');
  }

  override focusDefault(): void {
    focusFirst(this.el.querySelector<HTMLElement>('.setup-panel') || this.el);
  }

  /** While typing: OK connects; Up/Down leave the field. */
  override onKey(e: KeyboardEvent): boolean {
    if (document.activeElement !== this.input) return false;
    if (e.keyCode === KEY.ENTER) {
      this.input.blur();
      focus(this.button);
      this.submit(this.input.value);
      return true;
    }
    if (e.keyCode === KEY.UP || e.keyCode === KEY.DOWN) {
      this.input.blur();
      return false;
    }
    // Left/Right move the caret inside the field.
    return e.keyCode === KEY.LEFT || e.keyCode === KEY.RIGHT;
  }

  override onBack(): boolean {
    if (document.activeElement === this.input) {
      this.input.blur();
      focus(this.input);
      return true;
    }
    return false;
  }
}
