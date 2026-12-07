# The Android app

One Android package, `tv.stargazing.app`, for phones, tablets and Android TV, Android 8.0
(API 26) and later. It is a [Capacitor](https://capacitorjs.com) shell around the app's static
build, plus a little Kotlin of our own: for now, the WebView version check. The rules it follows are in `AGENTS.md` (Android, Streams, Security).

```
app/
  capacitor.config.ts           package name, app name, web build folder, https://localhost
  android/                      the native project (Gradle)
    app/src/main/
      AndroidManifest.xml       launchers, TV banner, features, App Links, one permission
      kotlin/tv/stargazing/app/
        MainActivity.kt         Capacitor's activity, and the WebView check
        webview/                the WebView version check
      res/                      artwork and colours (generated), strings, themes, XML configs
    app/src/test/               JVM unit tests
  scripts/android-artwork.ts    launcher icon, TV banner and colours, from horizon-design
```

## Building and running

| Command                              | What it does                                                                     |
| ------------------------------------ | -------------------------------------------------------------------------------- |
| `just android`                       | Builds the app and a debug APK, installs and starts it on the device or emulator |
| `just lint`                          | Includes Android lint, debug and release, warnings as errors (`app/lint.xml`)    |
| `just test`                          | Includes the JVM unit tests of the Kotlin code                                   |
| `just full`                          | Includes the release APK (unsigned until M9), one file for every processor       |
| `just android-device-test` (private) | The instrumented tests, on the connected device or emulator                      |

The recipes find the Android SDK through `$ANDROID_HOME`, or `~/Android/Sdk` (Android Studio's
default on Linux). Without an SDK, `just lint` and `just test` skip the Android steps and say so;
in CI (`$CI` set) a missing SDK is an error, so nothing skips there. The Android Gradle plugin
needs JDK 21. Before Gradle runs, the recipes run `cap update` (Capacitor's generated Gradle
files: `capacitor.settings.gradle`, `app/capacitor.build.gradle`, the Cordova module) or
`cap sync` (those, and the web build copied into `assets/public`). All of these are generated
and ignored by git.

CI (`.github/workflows/ci.yml`) runs `just full` on Linux with the runner's Android SDK and
JDK 21 (`actions/setup-java`, Gradle's caches kept), and keeps the unsigned APK as the run's
artifact.

To run the instrumented tests or try the app on an emulator, create one with the SDK's
`avdmanager` (for example `system-images;android-36;google_apis;x86_64` for a phone and
`system-images;android-36;android-tv;x86_64` for a TV) and start it, headless if needed, with
`emulator -avd <name> -no-window`.

## The shell

- **Loading.** Capacitor serves the bundled build from `https://localhost` (`server.androidScheme`
  and `hostname`, written out in `capacitor.config.ts`). There is no `server.url`, no
  `cleartext` and no `allowNavigation`, in any build: the app never loads code from the network.
  Unknown paths get `index.html`, so SvelteKit's routing works on reload.
- **WebView debugging** follows the build: on in debug builds, off in release builds (Capacitor's
  default for `android.webContentsDebuggingEnabled`, derived from the APK's `debuggable` flag).
  Emulator images built as `userdebug` (`ro.debuggable=1`, such as the `google_apis` ones) make
  every app's WebView debuggable regardless, so check this on a user build or a real device.
- **Network security.** `res/xml/network_security_config.xml` forbids cleartext and trusts only
  the system's certificate authorities; the manifest also sets `usesCleartextTraffic="false"`.
- **No Android backup.** `allowBackup="false"` and `data_extraction_rules.xml` keep the app's
  data (IndexedDB included) out of Google's cloud backup and device-to-device transfer: the
  library leaves the device only in the backups the user makes.
- **Manifest.** `LAUNCHER` and `LEANBACK_LAUNCHER` entries, the TV banner, `touchscreen` and
  `leanback` both `required="false"` (one APK for every device), `supportsPictureInPicture`, no
  locked orientation, `singleTask` so links reach the running app. The only permission is
  `INTERNET`; the others arrive with their features (M7 downloads, M8 backups, M9 updates).
  AndroidX adds its own signature-level `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`, which no
  other app can hold and the user never sees.
- **App Links.** An `autoVerify` intent filter for `https://stargazing.tv/together/*`. Android
  verifies it against the website's `/.well-known/assetlinks.json`, which lists the release
  key's fingerprint and so comes with signing (M9); until then Android shows the usual chooser.

## The WebView check

The build targets Chromium 111 (see [Performance](performance.md)). Before Capacitor starts,
`MainActivity.load` reads the installed WebView package (`WebViewCompat.getCurrentWebViewPackage`)
and compares the leading number of its version, Chromium's major version, with 111
(`webview/WebViewRequirement.kt`). Older, or no WebView: the activity shows a native page
(`res/layout/webview_update.xml`, text in `res/values/strings.xml`) asking to update Android
System WebView, with the version found, and the app never loads. Huawei's WebView numbers its own
releases, and some builds have no numeric version: the app can't tell those, and lets them
through. The page's user agent is never read.

## Artwork and colours

`app/scripts/android-artwork.ts`, called by `just artwork`, renders with Chromium from
horizon-design's tokens and font (see [The app shell](shell.md), Brand):

- the adaptive launcher icon (`mipmap-anydpi/ic_launcher.xml`): the galaxy as the background
  layer, "tv" in white as the foreground and monochrome (themed icon) layers, at every density;
  the letters fit the 66 dp circle every launcher mask keeps;
- the TV banner, 160 × 90 dp (320 × 180 pixels at `xhdpi`), at every density: the wordmark on the
  dark theme's background;
- `values/colors.xml` and `values-night/colors.xml`: the theme's background, text and muted
  text, for the window (shown until the WebView paints, and behind Android 12's splash screen)
  and the WebView update page.

Since the minimum is Android 8.0, which has adaptive icons, there are no legacy icon bitmaps.

## Decisions

- **Capacitor 9** with its App plugin: the validated shell. Its CLI depends on `tar` 7, which
  every 2026 `tar` advisory affects; a pnpm override moves it to `tar` 8 (same `extract` API)
  until the CLI updates (see `pnpm-workspace.yaml`).
- **Kotlin through the Android Gradle plugin's built-in support** (AGP 9): no Kotlin Gradle plugin
  to add. The template's Firebase (`google-services`) classpath and `core-splashscreen` are
  removed: the app uses neither.

- **Generated Capacitor files are not committed:** the recipes regenerate them, so they always
  match the installed packages' paths.
- **Version 0.0.0, code 1:** releases set them from M9.
