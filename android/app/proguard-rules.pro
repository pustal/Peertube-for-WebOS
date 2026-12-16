# The methods the web app calls through window.AndroidHost must keep their
# names, or JavaScript can't find them.
-keepclassmembers class io.github.pustal.peertube.HostBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keepattributes JavascriptInterface
