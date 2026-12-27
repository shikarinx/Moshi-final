# Keep JavaScript bridge interface exposed to the origin-locked WebView.
-keepattributes *Annotation*
-keepclassmembers class com.moshi.app.bridge.MoshiNativeBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.moshi.app.bridge.MoshiNativeBridge {
    @android.webkit.JavascriptInterface *;
}

# Preserve WebViewAssetLoader and AccessibilityService entry points instantiated by Android.
-keep public class com.moshi.app.MainActivity
-keep public class com.moshi.app.accessibility.MoshiAccessibilityService
-keep public class com.moshi.app.voice.LiveVoiceService

# Suppress harmless optional desktop/JDK warnings pulled in by OkHttp.
-dontwarn okhttp3.internal.platform.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**
