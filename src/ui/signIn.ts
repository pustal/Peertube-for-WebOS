/**
 * The sign-in dialog: username (or email) and password, and a two-factor
 * code for accounts that need one. Only the tokens the instance hands back
 * are kept; the password is never stored.
 */
import { h } from '../util/dom';
import { focus } from '../nav/focus';
import { KEY } from '../util/keys';
import { openModal } from './overlay';
import { TwoFactorRequired, signIn, type Me } from '../api/auth';
import { messageOf } from '../api/client';
import { instanceHost } from '../api/peertube';

/**
 * Opens the dialog.
 * @returns the signed-in user, or null when cancelled
 */
export function showSignIn(): Promise<Me | null> {
  return new Promise((resolve) => {
    let close: () => void = () => undefined;
    let busy = false;
    const field = (type: string, placeholder: string): HTMLInputElement => h('input', {
      class: 'field-input focusable', type, placeholder, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
    });
    const user = field('text', 'Username or email');
    const pass = field('password', 'Password');
    const otp = field('text', 'Two-factor code');
    const otpField = h('label', { class: 'field', style: { display: 'none' } }, [h('span', { class: 'field-label' }, 'Two-factor code'), otp]);
    const status = h('p', { class: 'setup-status' });
    const button = h('div', { class: 'button primary focusable', onSelect: () => submit() }, 'Sign in');
    const cancel = h('div', { class: 'button ghost focusable', onSelect: () => done(null) }, 'Cancel');

    const done = (value: Me | null): void => {
      close();
      resolve(value);
    };
    const setStatus = (text: string, error: boolean): void => {
      status.textContent = text;
      status.className = 'setup-status' + (error ? ' error' : '');
    };

    const submit = async (): Promise<void> => {
      if (busy) return;
      if (!user.value.trim() || !pass.value) {
        setStatus('Enter your username and password.', true);
        focus(user.value.trim() ? pass : user);
        return;
      }
      busy = true;
      button.classList.add('disabled');
      setStatus('Signing in…', false);
      try {
        const me = await signIn(user.value.trim(), pass.value, otpField.style.display === 'none' ? undefined : otp.value.trim());
        pass.value = '';
        done(me);
      } catch (err: unknown) {
        if (err instanceof TwoFactorRequired) {
          otpField.style.display = '';
          setStatus(err.message, false);
          focus(otp);
        } else {
          setStatus(messageOf(err), true);
          focus(button);
        }
      } finally {
        busy = false;
        button.classList.remove('disabled');
      }
    };

    // While typing: OK moves on to the next field (or signs in from the
    // last one); Down leaves the field.
    const order = [user, pass, otp];
    for (const input of order) {
      input.addEventListener('keydown', (e: KeyboardEvent) => {
        if (e.keyCode !== KEY.ENTER && e.keyCode !== KEY.DOWN) return;
        e.preventDefault();
        e.stopPropagation();
        input.blur();
        const next = order[order.indexOf(input) + 1];
        const visible = next && (next !== otp || otpField.style.display !== 'none');
        if (e.keyCode === KEY.ENTER && !visible) {
          focus(button);
          submit();
        } else {
          focus(visible && next ? next : button);
        }
      });
    }

    const panel = h('div', { class: 'dialog-panel sign-in' }, [
      h('h2', { class: 'dialog-title' }, `Sign in to ${instanceHost()}`),
      h('p', { class: 'dialog-message' }, 'With an account on this instance you get your subscriptions, likes and “Watch later”. Your password is only sent to the instance and is not kept on the TV.'),
      h('label', { class: 'field' }, [h('span', { class: 'field-label' }, 'Username or email'), user]),
      h('label', { class: 'field' }, [h('span', { class: 'field-label' }, 'Password'), pass]),
      otpField,
      h('div', { class: 'dialog-actions' }, [button, cancel]),
      status,
    ]);
    close = openModal(panel, { onDismiss: () => resolve(null) });
    focus(user);
  });
}
