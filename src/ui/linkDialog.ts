/**
 * Showing a web link on a TV, where it can't simply be clicked: a QR code
 * to scan with a phone, the address in text, and a button that opens it in
 * the device's own web browser (on webOS, and in the Android wrapper).
 */
import qrcode from 'qrcode-generator';
import { h } from '../util/dom';
import { focus } from '../nav/focus';
import { openModal, toast } from './overlay';
import { isAndroidHost, openInHostBrowser } from '../host';

/** The answer of a Luna service call (the parts read here). */
interface LunaResponse {
  returnValue?: boolean;
  errorText?: string;
}

/** The webOS service bridge, when running on a TV. */
function serviceBridge(): (new () => PalmServiceBridge) | null {
  return typeof window !== 'undefined' && window.PalmServiceBridge ? window.PalmServiceBridge : null;
}

/** Opens a web page in the TV's browser (webOS application manager). */
function openInTvBrowser(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const Bridge = serviceBridge();
    if (!Bridge) {
      reject(new Error('not running on a TV'));
      return;
    }
    const bridge = new Bridge();
    bridge.onservicecallback = (msg: string) => {
      let res: LunaResponse = {};
      try {
        res = JSON.parse(msg) as LunaResponse;
      } catch (e) { /* treated as a failure below */ }
      if (res.returnValue) resolve();
      else reject(new Error(res.errorText || 'the browser could not be opened'));
    };
    bridge.call('luna://com.webos.applicationManager/launch',
      JSON.stringify({ id: 'com.webos.app.browser', params: { target: url } }));
  });
}

/**
 * A QR code for a text, as an inline SVG (dark on light, with a quiet zone,
 * so phones read it reliably from a TV screen).
 */
function qrSvg(text: string): HTMLElement {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const box = h('div', { class: 'qr-code' });
  // The SVG is generated locally from our own constant URLs.
  box.innerHTML = qr.createSvgTag({ cellSize: 8, margin: 4, scalable: true });
  return box;
}

/**
 * Shows a link in a dialog.
 * @param opts.title  e.g. "PeerTube for webOS on GitHub"
 * @param opts.text   a line under the title
 */
export function showLink(opts: { title: string; url: string; text?: string }): void {
  let close: () => void = () => undefined;
  const buttons: HTMLElement[] = [];
  if (serviceBridge()) {
    buttons.push(h('div', {
      class: 'button primary focusable',
      onSelect: () => openInTvBrowser(opts.url).then(() => close(), (err: unknown) => toast(`Couldn't open the browser: ${err instanceof Error ? err.message : String(err)}`, 'error')),
    }, 'Open in the TV’s browser'));
  } else if (isAndroidHost()) {
    buttons.push(h('div', {
      class: 'button primary focusable',
      onSelect: () => {
        openInHostBrowser(opts.url);
        close();
      },
    }, 'Open in the browser'));
  }
  buttons.push(h('div', { class: 'button ghost focusable', onSelect: () => close() }, 'Close'));
  const panel = h('div', { class: 'dialog-panel link-dialog' }, [
    h('h2', { class: 'dialog-title' }, opts.title),
    opts.text ? h('p', { class: 'dialog-message' }, opts.text) : null,
    h('div', { class: 'link-body' }, [
      qrSvg(opts.url),
      h('div', { class: 'link-side' }, [
        h('p', { class: 'link-hint' }, 'Scan with your phone, or go to:'),
        h('p', { class: 'link-url' }, opts.url.replace(/^https?:\/\//, '')),
      ]),
    ]),
    h('div', { class: 'dialog-actions' }, buttons),
  ]);
  close = openModal(panel);
  focus(buttons[0]);
}
