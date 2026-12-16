<p align="center"><img src="assets/icons/largeIcon.png" width="128" alt="PeerTube for webOS icon"></p>

# PeerTube for webOS

An unofficial [PeerTube](https://joinpeertube.org) client for LG webOS TVs, made for the remote and careful with the TV's small storage.

PeerTube is a network of independent video sites ("instances"). Pick one, and the app shows its videos and those of the instances it follows. No account is needed, but you can sign in to use yours.

It was inspired by the Android clients [PeerIcheTV](https://github.com/alex-rek/PeerIcheTV), [Thorium](https://github.com/sschueller/peertube-android) and [YaShlang](https://github.com/sadr0b0t/yashlang); no code is shared with them.

If you enjoy it, please consider [buying me a Ko-fi](https://ko-fi.com/pustal).

> **Status: 0.4.** See [Roadmap](#roadmap) for what comes next.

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
- **Home**: Continue watching, From channels you follow, Live now, Trending, Recently added, the instance's own videos and Most liked. The large banner at the top describes whatever card is highlighted.
- **Videos** and **Live**: every video (or live stream) the instance knows, sorted by trending, date, likes or views, from all instances or only this one. Pages load as you scroll.
- **Search** for videos and channels on the instance, or on **all of PeerTube** with [Sepia Search](https://sepiasearch.org) (the choice is remembered). Videos and channels found elsewhere open from their own instance.
- **Following**: follow channels from any instance with the **Follow** button on their page. Their newest videos are merged into one feed under **Following** and on Home. Followed channels are kept on the TV (up to 200), so no account is needed, and they stay when you change instance.
- **Video page**: title, channel, views, date, likes, description (with a scrollable "Full description" for long ones), category, language, licence and tags, and more videos from the same channel.
- **Channel page**: banner, avatar, followers, description, Follow, its playlists, and every video, sorted by date, views or likes.
- **Playlists**: on Home, in Search and on channel pages. A playlist's page lists its videos, with **Play all** and **Shuffle** (up to 200 videos queued).
- **Player**:
  - Plays PeerTube's adaptive HLS stream with [hls.js](https://github.com/video-dev/hls.js), which loads only the part of the video around the playback position: jumping into the middle of a long video, or resuming one, takes a couple of seconds. The TV's own HLS player (Settings → Streaming player) and the MP4 files are fallbacks; if a stream doesn't play, or a jump doesn't land, the player moves on to the next one by itself, keeping the position.
  - **Quality** (automatic, a cap such as 720p, the TV's own player, or an MP4 file) and **Speed** menus, and **Subtitles** (turned on by themselves in your language, if set).
  - **Seek previews**: frames above the timeline while seeking, from the instance's storyboards (PeerTube 6 and newer), kept in memory only.
  - Left/Right seek (presses add up, then jump once), Channel Up/Down a minute, the media keys, Red to start over, Yellow to play/pause.
  - When playing a playlist, **Previous** and **Next** (or Green and Blue), the position in the list at the top, and the next video starts by itself a few seconds after one ends.
  - Live streams, with no timeline.
- **Resume**: where you stopped is kept on the TV (not on the instance) for Resume and "Continue watching". It can be turned off or cleared in Settings.
- **Sensitive videos** are hidden by default (Settings → Sensitive videos).
- **Account** (optional, Settings → Account → Sign in): sign in to the instance with your username and password (and two-factor code, if your account uses one). Then:
  - **Subscribe** on channel pages instead of Follow; **Following** shows your subscriptions, your playlists (with Watch later) and the newest videos of your subscriptions, and Home's "From channels you follow" includes them. Channels followed on the TV before signing in can be moved to your account with one button.
  - **Like**, **Dislike** and **Watch later** on video pages.
  - What you watch goes into your account's watch history (if it is on), so the website can resume there too.

  Only the access tokens the instance hands back are kept on the TV, never the password; Sign out revokes them. A session belongs to one instance: changing instance signs you out.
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
npx ares-install -d tv io.github.pustal.peertube_0.4.0_all.ipk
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

### Code layout

```
src/
  main.ts            start-up, keys, screen wiring
  api/               PeerTube REST API (types, client, endpoints, sign-in and account, Sepia Search, following feed, instance directory, image URLs)
  cache/             bounded thumbnail cache
  nav/               spatial navigation for the remote
  player/            choosing what to play (hls.js, the TV's HLS or files), seek previews
  screens/           setup, home, search, following, browse, video, channel, playlist, player, settings
  ui/                router, sidebar, cards, rows, grids, dialogs
  util/              DOM helpers, keys, formatting
  following.ts       followed channels (on the TV)
  history.ts         watch progress (on the TV)
  session.ts         the chosen instance
  settings.ts        user settings
```

The app is TypeScript in strict mode, without a UI framework (TVs have slow CPUs and little RAM). esbuild bundles it down to Chromium 53.

## Roadmap

- Comments (reading them on the video page)
- Adding videos to your own playlists (beyond Watch later)
- Server-side resume: continuing where you stopped on another device

## Licence

[GPL-3.0-or-later](LICENSE). Third-party components and their licences are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

PeerTube for webOS is an unofficial client, not affiliated with or endorsed by Framasoft or the PeerTube project. Videos belong to their authors and are served by the instances that host them.
