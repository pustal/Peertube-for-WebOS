/**
 * Modal choice menus, confirmation dialogs, text prompts and toasts.
 */
import { h, icon } from '../util/dom';
import { focus as focusEl, pushLayer } from '../nav/focus';
import { KEY } from '../util/keys';

/** Dismiss functions of the open modals (top = last), for the Back key. */
const openModals: Array<() => void> = [];

/**
 * Closes the topmost modal.
 * @returns true when a modal was open
 */
export function closeTopModal(): boolean {
  const dismiss = openModals[openModals.length - 1];
  if (!dismiss) return false;
  dismiss();
  return true;
}

/** True while a modal is open. */
export function hasModal(): boolean {
  return openModals.length > 0;
}

/** Options of {@link openModal}. */
export interface ModalOptions {
  /** Slide in from the right instead of centring. */
  side?: boolean;
  /** Runs when Back closes the modal. */
  onDismiss?: () => void;
}

/**
 * Opens a modal panel. The highlight is trapped inside it until it closes.
 * @returns a close function (which does not call onDismiss)
 */
export function openModal(panel: HTMLElement, opts?: ModalOptions): () => void {
  const o = opts || {};
  const scrim = h('div', { class: 'modal-scrim no-scroll' + (o.side ? ' side' : '') }, panel);
  document.body.appendChild(scrim);
  let closed = false;
  let popLayer: (() => void) | null = null;
  const close = (): void => {
    if (closed) return;
    closed = true;
    const i = openModals.indexOf(dismiss);
    if (i >= 0) openModals.splice(i, 1);
    if (scrim.parentNode) scrim.parentNode.removeChild(scrim);
    if (popLayer) popLayer();
  };
  const dismiss = (): void => {
    close();
    if (o.onDismiss) o.onDismiss();
  };
  openModals.push(dismiss);
  popLayer = pushLayer(scrim);
  return close;
}

/** One entry of a choice menu. */
export interface Option<T> {
  label: string;
  value: T;
  /** Grey text on the right. */
  hint?: string | null;
}

/**
 * Shows a list of options.
 * @returns the chosen value, or undefined when dismissed
 */
export function chooseOption<T>(opts: { title: string; options: ReadonlyArray<Option<T>>; selected?: T }): Promise<T | undefined> {
  return new Promise((resolve) => {
    let close: () => void = () => undefined;
    const items = opts.options.map((o) => {
      const isSel = opts.selected !== undefined && o.value === opts.selected;
      return h('div', {
        class: 'menu-item focusable' + (isSel ? ' selected' : ''),
        'data-autofocus': isSel || null,
        onSelect: () => {
          close();
          resolve(o.value);
        },
      }, [
        h('span', { class: 'menu-label' }, o.label),
        o.hint ? h('span', { class: 'menu-hint' }, o.hint) : null,
        isSel ? icon('check', 'menu-check') : null,
      ]);
    });
    const panel = h('div', { class: 'menu-panel' }, [
      h('h2', { class: 'menu-title' }, opts.title),
      h('div', { class: 'menu-list scroll-y' }, items),
    ]);
    close = openModal(panel, { side: true, onDismiss: () => resolve(undefined) });
  });
}

/**
 * Yes/no confirmation.
 * @param opts.safe  highlight Cancel first, for actions that are annoying to trigger by accident
 */
export function confirmDialog(opts: { title: string; message?: string; confirm: string; cancel?: string; safe?: boolean }): Promise<boolean> {
  return new Promise((resolve) => {
    let close: () => void = () => undefined;
    const done = (v: boolean): void => {
      close();
      resolve(v);
    };
    const panel = h('div', { class: 'dialog-panel' }, [
      h('h2', { class: 'dialog-title' }, opts.title),
      opts.message ? h('p', { class: 'dialog-message' }, opts.message) : null,
      h('div', { class: 'dialog-actions' }, [
        h('div', { class: 'button primary focusable', 'data-autofocus': opts.safe ? null : true, onSelect: () => done(true) }, opts.confirm),
        h('div', { class: 'button ghost focusable', 'data-autofocus': opts.safe ? true : null, onSelect: () => done(false) }, opts.cancel || 'Cancel'),
      ]),
    ]);
    close = openModal(panel, { onDismiss: () => resolve(false) });
  });
}

/**
 * Asks for a line of text. The TV keyboard opens straight away; OK saves,
 * Back cancels.
 * @returns the text, or undefined when cancelled
 */
export function promptText(opts: { title: string; value?: string; placeholder?: string; confirm?: string; type?: string; help?: string }): Promise<string | undefined> {
  return new Promise((resolve) => {
    let close: () => void = () => undefined;
    const input = h('input', {
      class: 'field-input focusable',
      type: opts.type || 'text',
      value: opts.value || '',
      placeholder: opts.placeholder || '',
      autocomplete: 'off',
      autocapitalize: 'off',
      spellcheck: 'false',
      'data-autofocus': true,
    });
    const done = (v: string | undefined): void => {
      close();
      resolve(v);
    };
    const saveButton = h('div', { class: 'button primary focusable', onSelect: () => done(input.value) }, opts.confirm || 'Save');
    input.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.keyCode === KEY.ENTER) {
        e.preventDefault();
        e.stopPropagation();
        done(input.value);
      } else if (e.keyCode === KEY.DOWN) {
        // Down leaves the field for the buttons.
        e.preventDefault();
        e.stopPropagation();
        input.blur();
        focusEl(saveButton);
      }
    });
    const panel = h('div', { class: 'dialog-panel' }, [
      h('h2', { class: 'dialog-title' }, opts.title),
      opts.help ? h('p', { class: 'dialog-message' }, opts.help) : null,
      h('div', { class: 'dialog-field' }, input),
      h('div', { class: 'dialog-actions' }, [
        saveButton,
        h('div', { class: 'button ghost focusable', onSelect: () => done(undefined) }, 'Cancel'),
      ]),
    ]);
    close = openModal(panel, { onDismiss: () => resolve(undefined) });
    input.focus();
    // Caret at the end, so Backspace edits the existing text.
    try {
      input.setSelectionRange(input.value.length, input.value.length);
    } catch (e) { /* not supported for this input type */ }
  });
}

let toastTimer = 0;

/**
 * Shows a short message at the bottom of the screen.
 * @param kind  'error' stays longer and is drawn in red
 */
export function toast(message: string, kind?: 'info' | 'error'): void {
  let el = document.getElementById('toast');
  if (!el) {
    el = h('div', { id: 'toast', class: 'toast' });
    document.body.appendChild(el);
  }
  const box = el;
  box.textContent = message;
  box.className = 'toast visible' + (kind === 'error' ? ' error' : '');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    box.className = 'toast' + (kind === 'error' ? ' error' : '');
  }, kind === 'error' ? 5000 : 2800);
}
