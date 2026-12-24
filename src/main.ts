/**
 * PeerTube for webOS: entry point.
 *
 * Wires the router, sidebar, focus engine and image cache together, routes
 * remote-control keys, and decides between the setup screen and Home.
 *
 * The same page runs in the Android wrapper (android/): see host.ts for how
 * it gets keys and closes the app there, and nav/touch.ts for phones.
 */
import './polyfills';
import { h } from './util/dom';
import { KEY, directionOf, isBack, isTextField } from './util/keys';
import {
  focusFirst, getFocused, initFocus, move, select,
} from './nav/focus';
import { Router } from './ui/router';
import { Sidebar } from './ui/sidebar';
import { openSection, registerNavigation } from './ui/navigate';
import {
  closeTopModal, confirmDialog, hasModal, toast,
} from './ui/overlay';
import { initImageCache } from './cache/imageCache';
import { getSettings } from './settings';
import { connectTo, onConnected, resume } from './session';
import { messageOf } from './api/client';
import { startUnreadTracking } from './unread';
import { exitApp, listenToHost } from './host';
import { autoCheckForUpdate } from './updates';
import { startLinks } from './links';
import { initTouch } from './nav/touch';

import { BrowseScreen } from './screens/browse';
import { ChannelScreen } from './screens/channel';
import { FollowingScreen } from './screens/following';
import { HomeScreen } from './screens/home';
import { NotificationsScreen } from './screens/notifications';
import { PlayerScreen } from './screens/player';
import { PlaylistScreen } from './screens/playlist';
import { SearchScreen } from './screens/search';
import { SettingsScreen } from './screens/settings';
import { SetupScreen } from './screens/setup';
import { VideoScreen } from './screens/video';

const appRoot = document.getElementById('app');
if (!appRoot) throw new Error('index.html has no #app element');

const sidebar = new Sidebar({
  onSwitch: (url) => switchInstance(url),
  onAdd: () => addInstance(),
});
const content = h('main', { class: 'content nav-zone' });
appRoot.appendChild(sidebar.el);
appRoot.appendChild(content);
initFocus(appRoot);
initTouch();
listenToHost();
onConnected((cfg) => sidebar.setInstanceName(cfg.instance.name));

const router = new Router(content, {
  onChange(screen) {
    sidebar.setVisible(!screen.fullscreen);
    if (screen.section) sidebar.setActive(screen.section);
  },
});

/** Shows the instance picker as the only screen (first run, errors). */
function showSetup(error?: string): void {
  router.reset(new SetupScreen({
    error,
    onConnected: () => openSection('home'),
  }));
}

/** Opens the instance picker over the current screen, to add an instance (Back cancels). */
function addInstance(): void {
  router.push(new SetupScreen({
    adding: true,
    onConnected: () => openSection('home'),
  }));
}

let switching = false;

/** Switches to a saved instance (its own sign-in comes along) and opens its Home. */
async function switchInstance(url: string): Promise<void> {
  if (switching) return;
  switching = true;
  const name = url.replace(/^https?:\/\//, '');
  toast(`Opening ${name}…`);
  try {
    await connectTo(url);
    openSection('home');
  } catch (err: unknown) {
    toast(`Couldn't open ${name}: ${messageOf(err)}`, 'error');
  } finally {
    switching = false;
  }
}

registerNavigation(router, {
  video: (video) => new VideoScreen(video),
  videoComments: (video) => new VideoScreen(video, { showComments: true }),
  channel: (channel) => new ChannelScreen(channel),
  playlist: (playlist) => new PlaylistScreen(playlist),
  player: (opts) => new PlayerScreen(opts),
}, {
  home: () => new HomeScreen(),
  search: () => new SearchScreen(),
  following: () => new FollowingScreen(),
  notifications: () => new NotificationsScreen(),
  videos: () => new BrowseScreen('videos'),
  live: () => new BrowseScreen('live'),
  settings: () => new SettingsScreen({
    onAddInstance: () => addInstance(),
    onSwitchInstance: (url) => switchInstance(url),
    onNoInstance: () => showSetup(),
  }),
});

// ---------------------------------------------------------------------------
// Keys
// ---------------------------------------------------------------------------

let exitPromptOpen = false;

/** Back at the root of Home asks before closing the app. */
async function askExit(): Promise<void> {
  if (exitPromptOpen) return;
  exitPromptOpen = true;
  const ok = await confirmDialog({
    title: 'Close PeerTube?', confirm: 'Close', cancel: 'Stay', safe: true,
  });
  exitPromptOpen = false;
  if (ok) exitApp();
}

function handleBack(): void {
  if (closeTopModal()) return;
  const top = router.top;
  if (top && top.onBack()) return;
  if (router.back()) return;
  // At a section root: other sections go back to Home, Home asks to exit.
  if (top && top.section && top.section !== 'home') {
    openSection('home');
    return;
  }
  askExit();
}

document.addEventListener('keydown', (e: KeyboardEvent) => {
  const typing = isTextField(document.activeElement);
  const top = router.top;

  // Screens get first pick (player keys, text fields) unless a modal is open.
  if (!hasModal() && top && top.onKey(e)) {
    if (!typing) e.preventDefault();
    return;
  }
  if (isBack(e)) {
    e.preventDefault();
    handleBack();
    return;
  }
  if (typing) return; // let the field handle everything else

  const dir = directionOf(e);
  if (dir) {
    e.preventDefault();
    const focused = getFocused();
    if (!focused || !document.documentElement.contains(focused)) focusFirst();
    else move(dir);
    return;
  }
  if (e.keyCode === KEY.ENTER) {
    e.preventDefault();
    select();
  }
});

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

async function start(): Promise<void> {
  const s = getSettings();
  await initImageCache(s.cacheBudgetMB * 1024 * 1024);
  if (!s.instanceUrl) {
    showSetup();
    return;
  }
  try {
    await resume();
    openSection('home');
  } catch (err: unknown) {
    showSetup(messageOf(err));
  }
}

// The badge on the sidebar's Notifications item.
startUnreadTracking();
// Android: a newer release on GitHub, once a day (see updates.ts).
autoCheckForUpdate();

// Android: links that open the app ("Open in the app" on PeerTube sites,
// shared links), once the first screen is up (see links.ts).
start().then(() => startLinks());
