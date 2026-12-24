<p align="center"><img src="assets/icons/largeIcon.png" width="128" alt="PeerTube for webOS icon"></p>

# PeerTube for webOS (and Android)

An unofficial [PeerTube](https://joinpeertube.org) client for LG webOS TVs, made for the remote and careful with the TV's small storage. The same app also runs on Android TV, Google TV and Fire TV, and on Android phones and tablets with a layout of their own: see [Android](#android).

PeerTube is a network of independent video sites ("instances"). Pick one, and the app shows its videos and those of the instances it follows. No account is needed, but you can sign in to use yours.

It was inspired by the Android clients [PeerIcheTV](https://github.com/alex-rek/PeerIcheTV), [Thorium](https://github.com/sschueller/peertube-android) and [YaShlang](https://github.com/sadr0b0t/yashlang); no code is shared with them.

If you enjoy it, please consider [buying me a Ko-fi](https://ko-fi.com/pustal).

> **Version 1.7.**

## Screenshots

| Home | Video page |
| :---: | :---: |
| <img src="docs/screenshots/home.jpg" alt="Home"> | <img src="docs/screenshots/video.jpg" alt="Video page"> |
| **Player** | **Channel** |
| <img src="docs/screenshots/player.jpg" alt="Player"> | <img src="docs/screenshots/channel.jpg" alt="Channel"> |
| **Videos** | **Search** |
| <img src="docs/screenshots/videos.jpg" alt="Videos"> | <img src="docs/screenshots/search.jpg" alt="Search"> |
| **Choosing an instance** | **Settings** |
| <img src="docs/screenshots/setup.jpg" alt="Choosing an instance"> | <img src="docs/screenshots/settings.jpg" alt="Settings"> |

<sub>Shown with the Blender Foundation's instance, video.blender.org.</sub>

## Features

- **Choose an instance**: type its address, or pick one of the largest instances from the public directory at [instances.joinpeertube.org](https://instances.joinpeertube.org) (instances that declare themselves adult-only are left out).
- **Instance tabs**: every instance you connect to gets a tab in the sidebar, under the sections, with its logo, and a green dot when you're signed in there. Choose a tab to switch; **Add instance** at the end adds another (up to 12). Each instance keeps its own sign-in and its own watch history on the TV, so you can be signed in to several at once. Settings → Saved instances switches, signs out of, or removes them.
- **Home**: Continue watching, From channels you follow, Live now, Trending, Recently added, the instance's own videos and Most liked. The large banner at the top describes whatever card is highlighted.
- **Videos** and **Live**: every video (or live stream) the instance knows, sorted by trending, date, likes or views, from all instances or only this one. Pages load as you scroll.
- **Search** for videos and channels on the instance, or on **all of PeerTube** with [Sepia Search](https://sepiasearch.org) (the choice is remembered). Videos and channels found elsewhere open from their own instance.
- **Following**: follow channels from any instance with the **Follow** button on their page. Their newest videos are merged into one feed under **Following** and on Home. Followed channels are kept on the TV (up to 200), so no account is needed, and they stay when you change instance.
- **Video page**: title, channel, views, date, likes, description (with a scrollable "Full description" for long ones), category, language, licence and tags, and more videos from the same channel.
- **Comments**: the video page's **Comments** button opens them, newest first; OK on a comment shows its replies. Signed in, you can write a comment or reply.
- **Channel page**: banner, avatar, followers, description, Follow, its playlists, and every video, sorted by date, views or likes.
- **Playlists**: on Home, in Search and on channel pages. A playlist's page lists its videos, with **Play all** and **Shuffle** (up to 200 videos queued).
- **Player**:
  - Plays PeerTube's adaptive HLS stream with [hls.js](https://github.com/video-dev/hls.js), which loads only the part of the video around the playback position: jumping into the middle of a long video, or resuming one, takes a couple of seconds. The TV's own HLS player (Settings → Streaming player) and the MP4 files are fallbacks; if a stream doesn't play, or a jump doesn't land, the player moves on to the next one by itself, keeping the position.
  - **Quality** (automatic, a cap such as 720p, the TV's own player, or an MP4 file) and **Speed** menus, and **Subtitles** (turned on by themselves in your language, if set).
  - **Audio**, for streams with more than one audio track (other languages, commentary). The language you pick is kept for the next videos. PeerTube itself keeps one audio track per upload today, so the button only shows up when a stream really has several.
  - **Seek previews**: frames above the timeline while seeking, from the instance's storyboards (PeerTube 6 and newer), kept in memory only.
  - Left/Right seek (presses add up, then jump once), Channel Up/Down a minute, the media keys, Red to start over, Yellow to play/pause.
  - When playing a playlist, **Previous** and **Next** (or Green and Blue), the position in the list at the top, and the next video starts by itself a few seconds after one ends.
  - Live streams, with no timeline.
- **Resume**: where you stopped is kept on the TV (not on the instance) for Resume and "Continue watching". It can be turned off or cleared in Settings.
- **Sensitive videos** are hidden by default (Settings → Sensitive videos).
- **Account** (optional, Settings → Account → Sign in): sign in to the instance with your username and password (and two-factor code, if your account uses one). Then:
  - **Subscribe** on channel pages instead of Follow; **Following** shows your subscriptions, your playlists (with Watch later) and the newest videos of your subscriptions, and Home's "From channels you follow" includes them. Channels followed on the TV stay there whatever instance you sign in to (they are still shown, with their newest videos, under Following), and **Also subscribe with your account** copies them to the account.
  - **Like**, **Dislike**, **Watch later** and **Save** (add to, or remove from, any of your playlists, or make a new one, private or public) on video pages.
  - **Notifications** in the sidebar, with the number of unread ones (checked every 5 minutes while the app is open): new videos and lives from your subscriptions, comments on your videos, mentions and replies, new followers, and news about your uploads. OK opens the video (or its comments) and marks it read; **Mark all as read** and **Unread only** are at the top.
  - **Edit** on your own playlists: rename them, choose who can see them (private, unlisted or public), delete them, and reorder or remove their videos. OK picks a video up, Up and Down carry it (Channel Up and Down five places at a time), OK puts it down and Back puts it back. Watch later can be reordered and trimmed too.
  - What you watch goes into your account's watch history (if it is on), and **Resume** and **Continue watching** use your account's position, so you can stop on your phone and carry on on the TV, and the other way round.

  Only the access tokens the instance hands back are kept on the TV, never the password; Sign out revokes them. Every instance tab has its own sign-in.
- **Magic Remote**: point and click works alongside the D-pad.
- **About** (Settings): the version, and links to the project on GitHub and to Ko-fi, as QR codes (or opened in the TV's browser).

## Storage

LG TVs have little space for apps, and PeerTube serves thumbnails as large PNGs. The app keeps that in check (see [`src/cache/imageCache.ts`](src/cache/imageCache.ts)):

1. **No browser disk cache.** Images are fetched with `cache: 'no-store'`, so Chromium never writes them to its HTTP cache.
2. **Shrunk before storing.** Each thumbnail is scaled on a canvas to the size it is shown at and saved as a small JPEG (a ~1 MB preview becomes ~20 KB).
3. **A hard size limit.** Settings → Storage → Image cache limit (default 50 MB; 0 = memory only). When it is reached, the least recently used thumbnails are deleted. Large backdrops are kept in memory only.
4. **Watch history** and **followed channels** are small lists in local storage, capped at 100 videos and 200 channels.

## Install

### From the Homebrew Channel

On a TV with the [webOS Homebrew Channel](https://github.com/webosbrew/webos-homebrew-channel), add this repository in **Settings → Add repository**:

```
https://pustal.github.io/webos-repo/api/apps.json
```

and install **PeerTube** from the list.

### From a release

Download the `.ipk` from the [releases](https://github.com/pustal/Peertube-for-WebOS/releases) and install it with [webOS Dev Manager](https://github.com/webosbrew/dev-manager-desktop), or with the CLI:

```sh
npx ares-install -d tv io.github.pustal.peertube_1.7.0_all.ipk
```

The app needs webOS 4 (2018) or newer.

## Build

Requires Node.js 20 or newer (see `.nvmrc`).

```sh
npm install
npm run check        # type-check (TypeScript, strict) and build into dist/
npm run package      # check, build out/<id>_<version>_all.ipk and its Homebrew manifest
```

During development:

```sh
npm run watch        # rebuild dist/ on every change
npm run serve        # serve dist/ on http://localhost:8080 (arrows, Enter, Escape = Back)
```


On a TV in developer mode (registered as `tv` with `npx ares-setup-device`):

```sh
npm run tv:deploy    # package, install and launch
npm run tv:inspect   # Chrome DevTools for the running app
```

The icons are drawn by `npm run icons` (needs Python and Pillow).

## Android

The Android app (`android/`) is a small wrapper: one full-screen WebView showing the same web app, so every feature above comes along. It shows up in the Android TV and Google TV launchers (with a banner) and among a phone's apps, and needs Android 6.0 or newer.

- **Remote**: the TV layout and the D-pad and OK work as on webOS (on Android TV the app always uses the TV layout, whatever screen size the TV reports). Back, the media keys (play, pause, fast-forward, rewind, previous and next in a playlist), Channel Up/Down and the colour keys, where a remote has them, are passed to the app as their webOS equivalents.
- **Phones and tablets**: a phone layout, in portrait and landscape: a tab bar along the bottom, readable text, two or three cards per row, and pages that scroll. The screen turns with the device (unless rotation is locked). Tap to open, swipe up and down to scroll, and swipe rows of cards sideways. The Back gesture or button goes back a screen. Saved instances are switched in Settings.
- **Player on a touch screen**: tap to show or hide the controls, double-tap the left or right side to skip back or forward (more taps skip more, as the bubble shows), and tap or drag along the seek bar to jump. In playlist editing, tap a video, then its arrows, and tap it again to put it down.
- **Picture-in-picture**: **Small window** in the player (or going Home while a video plays) shrinks it to a window over other apps, with a play/pause button. Needs Android 8 or newer.
- **Media controls**: while a video is open, a notification (and the lock screen) shows it with back, play/pause, forward, previous and next in a playlist, and a seek bar on Android 13 and newer. Headset and Bluetooth buttons work too. With Settings → **Keep playing in the background** on, the sound goes on when you leave the app or lock the screen; otherwise leaving pauses the video, as before.
- **Opening PeerTube links**: "Open in the app" on a PeerTube site opens the video, channel or instance here (the same links as PeerTube's official app). Links to PeerTube videos, channels and playlists can be shared to PeerTube from other apps, or opened with it (Android lists it under "Open with"; to open them directly, add them under the app's "Open by default" settings). A link to an instance switches to it.
- **Share** on video, channel and playlist pages opens Android's share sheet with the link. On TVs (webOS and Android TV) it shows the link as a QR code to scan with a phone.
- **Updates**: Settings → Updates → **Check for updates** looks for a newer release on GitHub and installs it when you agree (Android asks to confirm, and the first time to allow PeerTube to install apps). With **Check when the app starts** on, this happens by itself once a day; only a new version is shown.
- The screen stays on while a video plays, and links (GitHub, Ko-fi) open in the device's browser when it has one.

### Install on Android

Download `io.github.pustal.peertube_<version>.apk` from the [releases](https://github.com/pustal/Peertube-for-WebOS/releases).

- **Phone or tablet**: open the file and allow installing apps from your browser or file manager when asked.
- **Android TV / Google TV**: install it with an app such as Downloader or a file manager, or from a computer with `adb install io.github.pustal.peertube_1.7.0.apk` (Developer options → USB or network debugging).

### Build for Android

Needs a JDK 17 or newer and the Android SDK (Android Studio installs both; point Gradle at the SDK with `ANDROID_HOME` or `android/local.properties`: `sdk.dir=/path/to/sdk`).

```sh
npm run android      # check and build the web app, then out/io.github.pustal.peertube_<version>.apk
```

Or open `android/` in Android Studio (run `npm run build` first: the APK packs `dist/`).

Release builds are signed with the key named in `android/keystore.properties` (`storeFile`, `storePassword`, `keyAlias`, `keyPassword`). That file and the keystore stay out of git; keep a backup, because Android only installs updates signed with the same key. Without it, the APK is signed with Android's debug key: fine to try, but it can't update an install signed with the real key.

The version comes from `package.json`, so the `.ipk` and the `.apk` always match.

For the in-app updates to find a release, tag it with its version (`v1.3.0` or `1.3.0`), attach the `.apk`, and don't mark it as a pre-release. The app only installs a build of itself with a higher version, and Android only one signed with the same key.

## Code layout

```
src/
  main.ts            start-up, keys, screen wiring
  host.ts            talking to the Android wrapper (keys, closing, keeping the screen on)
  updates.ts         Android: finding a newer release on GitHub
  links.ts           Android: opening PeerTube links (peertube:// and web pages)
  api/               PeerTube REST API (types, client, endpoints, sign-in and account, notifications, comments, Sepia Search, following feed, instance directory, image URLs)
  cache/             bounded thumbnail cache
  nav/               spatial navigation for the remote, swiping on touch screens
  player/            choosing what to play (hls.js, the TV's HLS or files), audio tracks, seek previews
  screens/           setup, home, search, following, notifications, browse, video, channel, playlist (and editing it), player, settings
  ui/                router, sidebar, cards, rows, grids, dialogs
  util/              DOM helpers, keys, formatting
  following.ts       followed channels (on the TV)
  instances.ts       saved instances (the sidebar's tabs)
  history.ts         watch progress (on the TV)
  unread.ts          the unread notifications count (the sidebar's badge)
  session.ts         the chosen instance
  settings.ts        user settings
android/             the Android wrapper (Kotlin, Gradle): MainActivity.kt, HostBridge.kt, Updater.kt,
                     PipController.kt, MediaNotifier.kt and PlaybackService.kt (media notification)
```

The app is TypeScript in strict mode, without a UI framework (TVs have slow CPUs and little RAM). esbuild bundles it down to Chromium 53.

## Licence

[GPL-3.0-or-later](LICENSE). Third-party components and their licences are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

PeerTube for webOS is an unofficial client, not affiliated with or endorsed by Framasoft or the PeerTube project. Videos belong to their authors and are served by the instances that host them.
