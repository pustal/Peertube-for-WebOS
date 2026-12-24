package io.github.pustal.peertube

import android.webkit.JavascriptInterface

/**
 * `window.AndroidHost` in the page (see src/host.ts): what the web app asks
 * of the Android app. JavaScript calls arrive on a WebView thread, so each
 * one is handed to the UI thread.
 */
class HostBridge(private val activity: MainActivity) {

    /** Closes the app (Close on the page's "Close PeerTube?" question). */
    @JavascriptInterface
    fun exit() {
        activity.runOnUiThread { activity.finish() }
    }

    /**
     * Whether a video plays, and its size: keeps the screen on while it does,
     * and shapes the picture-in-picture window (see PipController.kt).
     */
    @JavascriptInterface
    fun setPlayback(playing: Boolean, width: Int, height: Int) {
        activity.runOnUiThread { activity.setPlayback(playing, width, height) }
    }

    /** A video opened in the player: the media notification (JSON, see MediaInfo in src/host.ts). */
    @JavascriptInterface
    fun mediaStart(info: String) {
        activity.runOnUiThread { activity.media.start(info) }
    }

    /** Playing or not, and where (seconds): the notification's button and seek bar. */
    @JavascriptInterface
    fun mediaState(playing: Boolean, position: Double, duration: Double, rate: Double) {
        activity.runOnUiThread { activity.media.state(playing, position, duration, rate) }
    }

    /** The player closed. */
    @JavascriptInterface
    fun mediaStop() {
        activity.runOnUiThread { activity.media.stop() }
    }

    /** True on a TV: the page keeps its TV layout whatever the screen size (see src/host.ts). */
    @JavascriptInterface
    fun isTv(): Boolean = activity.isTv()

    /** The link that opened the app (once), or "" (asked by the page at start-up). */
    @JavascriptInterface
    fun pendingLink(): String = activity.takePendingLink()

    /** Whether picture-in-picture is available (asked once by the player). */
    @JavascriptInterface
    fun canPip(): Boolean = activity.pip.supported

    /** The player's "Small window" button. */
    @JavascriptInterface
    fun enterPip() {
        activity.runOnUiThread { activity.pip.enter() }
    }

    /** Whether Android's share sheet can be used (not on TVs, which have none). */
    @JavascriptInterface
    fun canShare(): Boolean = activity.canShare()

    /** Opens Android's share sheet with a link to a video, channel or playlist. */
    @JavascriptInterface
    fun share(title: String, url: String) {
        activity.runOnUiThread { activity.share(title, url) }
    }

    /** Opens a link (GitHub, Ko-fi) in the device's browser. */
    @JavascriptInterface
    fun openUrl(url: String) {
        activity.runOnUiThread { activity.openInBrowser(url) }
    }

    /** Downloads and installs a newer release (see Updater.kt and src/updates.ts). */
    @JavascriptInterface
    fun installUpdate(apkUrl: String, version: String) {
        activity.runOnUiThread { activity.updater.install(apkUrl, version) }
    }
}
