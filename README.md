<p align="center"><img src="assets/icons/largeIcon.png" width="128" alt="PeerTube for webOS icon"></p>

# PeerTube for webOS

An unofficial [PeerTube](https://joinpeertube.org) client for LG webOS TVs, made for the remote and careful with the TV's small storage.

PeerTube is a network of independent video sites ("instances"). Pick one, and the app shows its videos and those of the instances it follows. No account is needed.

It was inspired by the Android clients [PeerIcheTV](https://github.com/alex-rek/PeerIcheTV), [Thorium](https://github.com/sschueller/peertube-android) and [YaShlang](https://github.com/sadr0b0t/yashlang); no code is shared with them.

If you enjoy it, please consider [buying me a Ko-fi](https://ko-fi.com/pustal).

> **Status: 0.1, the first, minimal version.** See [Roadmap](#roadmap) for what comes next.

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

- **Choose an instance**: type its address, or pick one of the largest instances from the public directory at [instances.joinpeertube.org](https://instances.joinpeertube.org) (instances that declare themselves adult-only are left out). Change it any time in Settings.
- **Home**: Continue watching, Live now, Trending, Recently added, the instance's own videos and Most liked. The large banner at the top describes whatever card is highlighted.
- **Videos** and **Live**: every video (or live stream) the instance knows, sorted by trending, date, likes or views, from all instances or only this one. Pages load as you scroll.
- **Search** for videos and channels.
- **Video page**: title, channel, views, date, likes, description (with a scrollable "Full description" for long ones), category, language, licence and tags, and more videos from the same channel.
- **Channel page**: banner, avatar, followers, description and every video, sorted by date, views or likes.
- **Player**:
  - Plays PeerTube's adaptive HLS stream with the TV's own player, or a fixed-resolution MP4 (Settings → Quality). If a stream doesn't play, it moves on to the next one by itself, keeping the position.
  - **Quality** and **Speed** menus, and **Subtitles** (turned on by themselves in your language, if set).
  - Left/Right seek (presses add up, then jump once), Channel Up/Down a minute, the media keys, Red to start over, Yellow to play/pause.
  - Live streams, with no timeline.
- **Resume**: where you stopped is kept on the TV (not on the instance) for Resume and "Continue watching". It can be turned off or cleared in Settings.
- **Sensitive videos** are hidden by default (Settings → Sensitive videos).
- **Magic Remote**: point and click works alongside the D-pad.
- **About** (Settings): the version, and links to the project on GitHub and to Ko-fi, as QR codes (or opened in the TV's browser).

## Storage

LG TVs have little space for apps, and PeerTube serves thumbnails as large PNGs. The app keeps that in check (see [`src/cache/imageCache.ts`](src/cache/imageCache.ts)):

1. **No browser disk cache.** Images are fetched with `cache: 'no-store'`, so Chromium never writes them to its HTTP cache.
2. **Shrunk before storing.** Each thumbnail is scaled on a canvas to the size it is shown at and saved as a small JPEG (a ~1 MB preview becomes ~20 KB).
3. **A hard size limit.** Settings → Storage → Image cache limit (default 50 MB; 0 = memory only). When it is reached, the least recently used thumbnails are deleted. Large backdrops are kept in memory only.
4. **Watch history** is a small list in local storage, capped at 100 videos.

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
npx ares-install -d tv io.github.pustal.peertube_0.1.0_all.ipk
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

Desktop Chrome may not play HLS; the player then uses the MP4 files, as it would on a TV that can't.

On a TV in developer mode (registered as `tv` with `npx ares-setup-device`):

```sh
npm run tv:deploy    # package, install and launch
npm run tv:inspect   # Chrome DevTools for the running app
```

The icons are drawn by `npm run icons` (needs Python and Pillow).

### Code layout

```
src/
  main.ts            start-up, keys, screen wiring
  api/               PeerTube REST API (types, client, endpoints, instance directory, image URLs)
  cache/             bounded thumbnail cache
  nav/               spatial navigation for the remote
  player/            choosing what to play (HLS or files)
  screens/           setup, home, browse, search, video, channel, player, settings
  ui/                router, sidebar, cards, rows, grids, dialogs
  util/              DOM helpers, keys, formatting
  history.ts         watch progress (on the TV)
  session.ts         the chosen instance
  settings.ts        user settings
```

The app is TypeScript in strict mode, without a UI framework (TVs have slow CPUs and little RAM). esbuild bundles it down to Chromium 53.

## Roadmap

- Search across all of PeerTube with [Sepia Search](https://sepiasearch.org)
- Signing in to an account: subscriptions, history and likes from the instance
- Followed channels kept on the TV, without an account
- Playlists
- Seek thumbnails (storyboards) in the player
- hls.js for TVs whose own player has trouble with HLS

## Licence

[GPL-3.0-or-later](LICENSE). Third-party components and their licences are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

PeerTube for webOS is an unofficial client, not affiliated with or endorsed by Framasoft or the PeerTube project. Videos belong to their authors and are served by the instances that host them.
