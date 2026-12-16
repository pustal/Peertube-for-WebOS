# Third-party notices

PeerTube for webOS is licensed under the GNU General Public License v3.0 or
later (`LICENSE`). It ships the following third-party components; their full
licence texts are in `licenses/` (also installed with the app, next to this
file).

| Component | Use | Licence |
|---|---|---|
| [hls.js](https://github.com/video-dev/hls.js) by Dailymotion and the hls.js contributors | Plays HLS streams (bundled into `app.js`) | Apache License 2.0 (`licenses/hls.js-LICENSE.txt`) |
| [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) by Kazuhiko Arase | QR codes in the link dialog (Settings → About), bundled into `app.js` | MIT (`licenses/qrcode-generator.txt`) |
| [Figtree](https://github.com/erikdkennedy/figtree) by The Figtree Project Authors, via [Fontsource](https://fontsource.org) | Body text font (`fonts/`) | SIL OFL 1.1 (`licenses/Figtree-OFL.txt`) |
| [Bricolage Grotesque](https://github.com/ateliertriay/bricolage) by The Bricolage Grotesque Project Authors, via [Fontsource](https://fontsource.org) | Heading font (`fonts/`) | SIL OFL 1.1 (`licenses/BricolageGrotesque-OFL.txt`) |

The build tools (esbuild, TypeScript, @webos-tools/cli) are used to build the
app and are not part of it.

The app icon is an original drawing (`scripts/make-icons.py`); it is not the
PeerTube logo. PeerTube for webOS is an unofficial client, not affiliated
with or endorsed by Framasoft or the PeerTube project. "PeerTube" is the name
of the software this app connects to. "QR Code" is a registered trademark of
DENSO WAVE INCORPORATED.
