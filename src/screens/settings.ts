/**
 * Settings: the instance, content, playback, storage (image cache and watch
 * history) and About (with links to the project and to Ko-fi).
 */
import { Screen } from '../ui/router';
import { h } from '../util/dom';
import {
  chooseOption, confirmDialog, toast, type Option,
} from '../ui/overlay';
import { deviceNoun, isAndroidHost } from '../host';
import { checkForUpdate } from '../updates';
import { showLink } from '../ui/linkDialog';
import {
  CACHE_BUDGETS_MB, LANGUAGES, QUALITY_CHOICES, getSettings, updateSettings, type Settings,
} from '../settings';
import { cacheStats, clearImageCache, setCacheBudget } from '../cache/imageCache';
import { clearHistory, historySize } from '../history';
import { followedChannels, unfollow } from '../following';
import { getServerConfig } from '../session';
import { instanceUrl } from '../api/peertube';
import { formatBytes } from '../util/format';
import { isSignedIn, signOut, signedInAs } from '../api/auth';
import {
  forgetInstance, instancesFull, savedInstances, type SavedInstance,
} from '../instances';
import { showSignIn } from '../ui/signIn';
import { focusFirst } from '../nav/focus';

/** The project's home page. */
export const PROJECT_URL = 'https://github.com/pustal/Peertube-for-WebOS';
/** Where to support the project. */
export const KOFI_URL = 'https://ko-fi.com/pustal';

/** Subtitle languages offered (PeerTube uses these codes). */
const SUBTITLE_LANGUAGES: ReadonlyArray<Option<string>> = [{ label: 'Off', value: '' }]
  .concat(LANGUAGES.map((l) => ({ label: l.label, value: l.code })));

/** Keys of settings whose values can be offered in a choice menu. */
type ChoiceKey = { [K in keyof Settings]: Settings[K] extends string | number | boolean ? K : never }[keyof Settings];

export class SettingsScreen extends Screen {
  private readonly opts: SettingsOptions;
  private usageText: HTMLElement | null = null;
  private usageBar: HTMLElement | null = null;
  private historyValue: HTMLElement | null = null;

  /** @param opts  see {@link SettingsOptions} */
  constructor(opts: SettingsOptions) {
    super();
    this.section = 'settings';
    this.opts = opts;
    this.el.classList.add('screen-settings');
    this.render();
  }

  override onShow(): void {
    this.refreshUsage();
  }

  /**
   * One settings line.
   * @param value     returns the text on the right (re-read on refresh)
   * @param onSelect  what OK does; gets the value element to update
   * @param note      grey text under the label
   */
  private line(label: string, value: () => string, onSelect: (valueEl: HTMLElement) => void, note?: string): HTMLElement {
    const valueEl = h('span', { class: 'setting-value' }, value());
    return h('div', { class: 'setting focusable', onSelect: () => onSelect(valueEl) }, [
      h('div', { class: 'setting-text' }, [
        h('span', { class: 'setting-label' }, label),
        note ? h('span', { class: 'setting-note' }, note) : null,
      ]),
      valueEl,
    ]);
  }

  /** A line that opens a choice menu and saves the result. */
  private choice<K extends ChoiceKey>(label: string, key: K, options: ReadonlyArray<Option<Settings[K]>>, note?: string, after?: (v: Settings[K]) => void): HTMLElement {
    const labelOf = (v: Settings[K]): string => {
      const o = options.filter((x) => x.value === v)[0];
      return o ? o.label : String(v);
    };
    return this.line(label, () => labelOf(getSettings()[key]), async (valueEl) => {
      const v = await chooseOption<Settings[K]>({ title: label, options, selected: getSettings()[key] });
      if (v === undefined) return;
      const patch: Partial<Settings> = {};
      patch[key] = v;
      updateSettings(patch);
      valueEl.textContent = labelOf(v);
      if (after) after(v);
    }, note);
  }

  private render(): void {
    const cfg = getServerConfig();
    this.usageText = h('span', { class: 'usage-text' });
    this.usageBar = h('div', { class: 'usage-fill' });
    const onOff: ReadonlyArray<Option<boolean>> = [{ label: 'On', value: true }, { label: 'Off', value: false }];

    const history = this.line('Clear watch history', () => countText(historySize()), async (valueEl) => {
      const ok = await confirmDialog({
        title: 'Clear watch history?',
        message: `Resume points and “Continue watching” are removed from this ${deviceNoun()}.`,
        confirm: 'Clear',
        safe: true,
      });
      if (!ok) return;
      clearHistory();
      valueEl.textContent = countText(0);
      toast('Watch history cleared');
    });
    this.historyValue = history.querySelector<HTMLElement>('.setting-value');

    // The current instance, above the list of saved ones.
    const instanceHead: HTMLElement[] = [
      h('h2', { class: 'settings-heading' }, 'Instance'),
      h('div', { class: 'server-card' }, [
        h('div', { class: 'server-url' }, cfg ? cfg.instance.name : instanceUrl()),
        h('div', { class: 'server-meta' }, [
          h('span', null, instanceUrl().replace(/^https?:\/\//, '')),
          cfg ? h('span', null, `PeerTube ${cfg.serverVersion}`) : null,
        ]),
      ]),
      h('h2', { class: 'settings-heading' }, 'Saved instances'),
    ];

    this.el.appendChild(h('h1', { class: 'page-title' }, 'Settings'));
    this.el.appendChild(h('div', { class: 'settings-columns' }, [
      h('div', { class: 'settings-col nav-group nav-zone' }, instanceHead.concat(this.instanceLines(), [
        h('h2', { class: 'settings-heading' }, 'Account'),
        isSignedIn()
          ? this.line('Sign out', () => signedInAs(), async () => {
            const ok = await confirmDialog({
              title: 'Sign out?',
              message: `You will be signed out of ${instanceUrl().replace(/^https?:\/\//, '')} on this ${deviceNoun()}.`,
              confirm: 'Sign out',
              safe: true,
            });
            if (!ok) return;
            await signOut();
            toast('Signed out');
            this.rerender();
          }, 'Signed in. Subscriptions, likes and Watch later come from your account.')
          : this.line('Sign in', () => '', async () => {
            const user = await showSignIn();
            if (!user) return;
            toast(`Signed in as ${user.account.displayName || user.username}`);
            this.rerender();
          }, 'Optional. With an account on this instance: your subscriptions, likes, Watch later and playlists.'),

        h('h2', { class: 'settings-heading' }, 'Content'),
        this.choice('Sensitive videos', 'nsfw', [
          { label: 'Hide', value: 'hide', hint: 'Recommended' },
          { label: 'Show', value: 'show' },
        ], 'Videos their uploaders marked as sensitive (violence, nudity…). Applies to lists loaded from now on.'),

        h('h2', { class: 'settings-heading' }, 'Playback'),
        this.choice('Quality', 'quality', QUALITY_CHOICES,
          'Automatic adapts to the connection when the TV plays HLS; otherwise up to 1080p. If a stream won’t play, the player tries the next one.'),
        this.choice('Streaming player', 'hlsEngine', [
          { label: 'Built-in (hls.js)', value: 'hlsjs', hint: 'Recommended' },
          { label: 'TV’s own player', value: 'native' },
        ], 'The built-in player jumps and resumes quickly in long videos. Try the TV’s own if videos stutter.'),
        this.choice('Subtitles', 'subtitleLanguage', SUBTITLE_LANGUAGES,
          'Turned on by themselves when a video has them in this language.'),
        this.choice('Seek previews', 'seekPreview', onOff,
          'Frames above the timeline while seeking, when the instance makes them (PeerTube 6 and newer). Kept in memory only.'),
        this.choice('Skip back', 'skipBack', [5, 10, 15, 30].map((n) => ({ label: `${n} seconds`, value: n }))),
        this.choice('Skip forward', 'skipForward', [10, 15, 30, 60].map((n) => ({ label: `${n} seconds`, value: n }))),
        this.choice('Remember where I stopped', 'rememberProgress', onOff,
          `Kept on this ${deviceNoun()}, for Resume and “Continue watching”. When signed in, your account’s position (from any device) is used too.`),
        // Android only (a TV has nowhere to go "in the background").
        ...(isAndroidHost() ? [this.choice('Keep playing in the background', 'backgroundPlay', onOff,
          'The sound goes on when you leave the app or lock the screen; pause or skip from the notification. When off, leaving pauses the video.')] : []),
      ])),
      h('div', { class: 'settings-col nav-group nav-zone' }, [
        h('h2', { class: 'settings-heading' }, 'Storage'),
        h('div', { class: 'usage' }, [h('div', { class: 'usage-track' }, this.usageBar), this.usageText]),
        this.choice('Image cache limit', 'cacheBudgetMB', CACHE_BUDGETS_MB.map((mb) => ({
          value: mb,
          label: mb === 0 ? "Don't store (RAM only)" : `${mb} MB`,
          hint: mb === 50 ? 'Recommended' : null,
        })), 'Thumbnails are shrunk before saving. The oldest are removed when the limit is reached.',
        (mb) => {
          setCacheBudget(mb * 1024 * 1024).then(() => this.refreshUsage());
        }),
        this.line('Clear image cache', () => '', async () => {
          await clearImageCache();
          this.refreshUsage();
          toast('Image cache cleared');
        }),
        history,
        this.line('Followed channels', () => countChannels(followedChannels().length), async (valueEl) => {
          if (!followedChannels().length) {
            toast('Open a channel and press Follow to follow it.');
            return;
          }
          const ok = await confirmDialog({
            title: 'Unfollow every channel?',
            message: `The channels you follow on this ${deviceNoun()} are removed. You can follow them again from their pages.`,
            confirm: 'Unfollow all',
            safe: true,
          });
          if (!ok) return;
          for (const c of followedChannels().slice()) unfollow(c);
          valueEl.textContent = countChannels(0);
          toast('Unfollowed every channel');
        }, `Kept on this ${deviceNoun()}. OK unfollows them all.`),

        // Android: updates come from GitHub (webOS has the Homebrew Channel).
        isAndroidHost() ? h('h2', { class: 'settings-heading' }, 'Updates') : null,
        isAndroidHost() ? this.line('Check for updates', () => `Version ${__APP_VERSION__}`, () => {
          checkForUpdate(true);
        }, 'Looks for a newer release on GitHub, and installs it if you want.') : null,
        isAndroidHost() ? this.choice('Check when the app starts', 'updateCheck', onOff,
          'Once a day at most. Only a new version is shown.') : null,

        h('h2', { class: 'settings-heading' }, 'About'),
        h('p', { class: 'about-text' }, `PeerTube for webOS ${__APP_VERSION__}. An unofficial client for PeerTube, not affiliated with Framasoft or the PeerTube project.`),
        // Links open a QR code (and, on the TV, the browser): see ui/linkDialog.ts.
        this.line('Source code on GitHub', () => PROJECT_URL.replace(/^https:\/\//, ''), () => showLink({
          title: 'PeerTube for webOS on GitHub',
          text: 'Source code, releases and issues.',
          url: PROJECT_URL,
        })),
        this.line('Please consider buying me a Ko-fi', () => KOFI_URL.replace(/^https:\/\//, ''), () => showLink({
          title: 'Buy me a Ko-fi',
          text: 'If you enjoy this app, a Ko-fi helps keep it going. Thank you!',
          url: KOFI_URL,
        })),
      ]),
    ]));
    this.refreshUsage();
  }

  /**
   * A line per saved instance (OK opens its actions: switch, sign out,
   * remove) and "Add an instance".
   */
  private instanceLines(): HTMLElement[] {
    const current = instanceUrl();
    const lines = savedInstances().map((inst) => this.line(
      inst.name,
      () => (inst.url === current ? 'Current' : (isSignedIn(inst.url) ? signedInAs(inst.url) : '')),
      () => this.instanceActions(inst),
      `${inst.url.replace(/^https?:\/\//, '')}${isSignedIn(inst.url) ? ` · signed in as ${signedInAs(inst.url)}` : ''}`,
    ));
    if (!instancesFull()) {
      lines.push(this.line('Add an instance', () => '', () => this.opts.onAddInstance(),
        'Each instance gets a tab in the sidebar, with its own sign-in.'));
    }
    return lines;
  }

  /** The actions for one saved instance. */
  private async instanceActions(inst: SavedInstance): Promise<void> {
    const isCurrent = inst.url === instanceUrl();
    type Action = 'switch' | 'signout' | 'remove';
    const options: Array<Option<Action>> = [];
    if (!isCurrent) options.push({ label: `Switch to ${inst.name}`, value: 'switch' });
    if (isSignedIn(inst.url)) options.push({ label: 'Sign out', value: 'signout', hint: signedInAs(inst.url) });
    options.push({ label: 'Remove from the TV', value: 'remove' });
    const action = await chooseOption<Action>({ title: inst.name, options });
    if (action === 'switch') {
      this.opts.onSwitchInstance(inst.url);
    } else if (action === 'signout') {
      await signOut(inst.url);
      toast(`Signed out of ${inst.name}`);
      this.rerender();
    } else if (action === 'remove') {
      const ok = await confirmDialog({
        title: `Remove ${inst.name}?`,
        message: `Its tab goes away and you are signed out of it on this ${deviceNoun()}. Its watch history on the ${deviceNoun()} is kept, should you add it again.`,
        confirm: 'Remove',
        safe: true,
      });
      if (!ok) return;
      await signOut(inst.url);
      forgetInstance(inst.url);
      toast(`Removed ${inst.name}`);
      if (!isCurrent) {
        this.rerender();
        return;
      }
      // The current instance went away: open another saved one, or the picker.
      const next = savedInstances()[0];
      if (next) this.opts.onSwitchInstance(next.url);
      else this.opts.onNoInstance();
    }
  }

  /** Draws the screen again (after signing in or out) and highlights its first line. */
  private rerender(): void {
    this.el.innerHTML = '';
    this.render();
    focusFirst(this.el);
  }

  /** Updates the image cache usage bar and the history count. */
  private refreshUsage(): void {
    if (this.historyValue) this.historyValue.textContent = countText(historySize());
    if (!this.usageText || !this.usageBar) return;
    const st = cacheStats();
    const pct = st.budgetBytes ? Math.min(100, (st.storedBytes / st.budgetBytes) * 100) : 0;
    this.usageBar.style.width = `${pct}%`;
    this.usageText.textContent = st.budgetBytes
      ? `Images: ${formatBytes(st.storedBytes)} of ${formatBytes(st.budgetBytes)} used`
      : `Not storing images. ${formatBytes(st.memoryBytes)} in memory.`;
    if (!st.persistent && st.budgetBytes) this.usageText.textContent += ' (storage unavailable, using memory)';
  }
}

/** What Settings asks the app to do with instances. */
export interface SettingsOptions {
  /** Opens the instance picker to add one. */
  onAddInstance: () => void;
  /** Switches to a saved instance. */
  onSwitchInstance: (url: string) => void;
  /** No instance is left (the current one was removed): back to the picker. */
  onNoInstance: () => void;
}

/** "None" / "1 channel" / "12 channels". */
function countChannels(n: number): string {
  if (!n) return 'None';
  return n === 1 ? '1 channel' : `${n} channels`;
}

/** "No videos" / "1 video" / "12 videos". */
function countText(n: number): string {
  if (!n) return 'Empty';
  return n === 1 ? '1 video' : `${n} videos`;
}
