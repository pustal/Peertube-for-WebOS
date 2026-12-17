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

    /** Keeps the screen on while a video plays, and lets it sleep after. */
    @JavascriptInterface
    fun keepScreenOn(on: Boolean) {
        activity.runOnUiThread { activity.setKeepScreenOn(on) }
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
