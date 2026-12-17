# The Android app

One Android package, `tv.stargazing.app`, for phones, tablets and Android TV, Android 8.0
(API 26) and later. It is a [Capacitor](https://capacitorjs.com) shell around the app's static
build, plus a little Kotlin of our own: the stream proxy, the navigation rules, the WebView
version check, the writing of downloads and the picture-in-picture window. The rules it follows are in `AGENTS.md` (Android, Streams, Security).

```
app/
  capacitor.config.ts           package name, app name, web build folder, https://localhost
  android/                      the native project (Gradle)
    app/src/main/
      AndroidManifest.xml       launchers, TV banner, features, App Links, permissions
      kotlin/tv/stargazing/app/
        MainActivity.kt         Capacitor's activity, the WebView check, our WebView client
        ShellPlugin.kt          our plugin, `Shell`: the trailer player's data, downloads,
                                backups, updates, picture-in-picture, the system's bars, the
                                screen's orientation
        downloads/              download names and ids, the MediaStore and folder writers
        pictureinpicture/       the activity's picture-in-picture window and what the app says
                                of its video
        screenorientation/      the screen held sideways on the player's page (a phone's
                                fullscreen)
        systembars/             the system's bars hidden while the player covers the window
        json/                   org.json values as plain Kotlin values, for the readers' tests
        streams/                the stream proxy: request rules, host rules, fetching
        trailers/               the trailer player's requests and data
        webview/                WebView client, navigation rules, range adapter, version check,
                                the page's scale, the locked WebView plugin
        backups/                the backup folder: picked tree, Documents through MediaStore or
                                files, the name guard
      res/                      artwork, icons and colours (generated), strings, themes, XML configs
    app/src/test/               JVM unit tests (every rule of the proxy, the shared cases, the
                                navigation, download names, ids and the folder writer)
    app/src/androidTest/        instrumented tests (the proxy inside a real WebView, the backup folder)
  src/lib/platform/
    android-shell.ts            Back button and invite links, on the app's side
    android-navigation.ts       their rules, pure and unit-tested
    android-plugin.ts           our plugin, as the app calls it
    android-download-files.ts   downloads through it
    android-picture-in-picture.ts   the picture-in-picture window through it
  scripts/android-artwork.ts    launcher icon, TV banner and colours, from horizon-design
  scripts/android-icons.ts      the picture-in-picture window's buttons, from Mingcute
```

## Building and running

| Command                              | What it does                                                                     |
| ------------------------------------ | -------------------------------------------------------------------------------- |
| `just android`                       | Builds the app and a debug APK, installs and starts it on the device or emulator |
| `just lint`                          | Includes Android lint, debug and release, warnings as errors (`app/lint.xml`)    |
| `just test`                          | Includes the JVM unit tests of the Kotlin code                                   |
| `just full`                          | Includes the release APK (unsigned), one file for every processor                |
| `just android-device-test` (private) | The instrumented tests, on the connected device or emulator                      |

The recipes find the Android SDK through `$ANDROID_HOME`, or `~/Android/Sdk` (Android Studio's
default on Linux). Without an SDK, `just lint` and `just test` skip the Android steps and say so;
in CI (`$CI` set) a missing SDK is an error, so nothing skips there. The Android Gradle plugin
needs JDK 21. Before Gradle runs, the recipes run `cap update` (Capacitor's generated Gradle
files: `capacitor.settings.gradle`, `app/capacitor.build.gradle`, the Cordova module) or
`cap sync` (those, and the web build copied into `assets/public`). All of these are generated
and ignored by git.

CI (`.github/workflows/ci.yml`) and Daily maintenance's releases run `just full`, Android lint,
the unit tests and the release APK included (maintenance's other jobs run `just test`, the unit
tests included), on Linux with the runner's Android SDK and JDK 21
(`actions/setup-java`, Gradle's caches kept). Kotlin compiles inside Gradle's daemon
(`gradle.properties`), and in CI each build's daemon stops with it (`--no-daemon`): a daemon
left running would hold its memory through the rest of `just full` ([Tooling](tooling.md#the-runner)).

To run the instrumented tests or try the app on an emulator, create one with the SDK's
`avdmanager` (for example `system-images;android-36;google_apis;x86_64` for a phone and
`system-images;android-36;android-tv;x86_64` for a TV) and start it, headless if needed, with
`emulator -avd <name> -no-window`.

## The shell

- **Loading.** Capacitor serves the bundled build from `https://localhost` (`server.androidScheme`
  and `hostname`, written out in `capacitor.config.ts`). There is no `server.url`, no
  `cleartext` and no `allowNavigation`, in any build: the app never loads code from the network.
  Unknown paths get `index.html`, so SvelteKit's routing works on reload.
- **Content security policy.** The page's policy is a `<meta>` tag, which covers the page alone:
  worker scripts (hls.js's, the downloads worker) take theirs from their own response, and
  Capacitor sends none. So every bundled file but the pages carries the same policy as a
  `Content-Security-Policy` header (`webview/ContentSecurityPolicy.kt`), read back from the
  bundled `index.html` at start, as the desktop shell does: the header and the page can't drift,
  and an APK whose page lost its policy doesn't start. Pages keep the tag alone: where the WebView
  can't add scripts at document start, Capacitor writes its bridge into the page, inline, before
  the tag, which the header would refuse.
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
  locked orientation, `singleTask` so links reach the running app. Permissions: `INTERNET`;
  `WRITE_EXTERNAL_STORAGE` up to Android 9 (`maxSdkVersion="28"`), for downloads (see Downloads)
  and for backups on devices without a folder picker; and `MANAGE_EXTERNAL_STORAGE` on those
  devices; each asked only when its feature is used ([Backups](backups.md)); and for updates
  `REQUEST_INSTALL_PACKAGES` and `UPDATE_PACKAGES_WITHOUT_USER_ACTION` (see
  [Releases and updates](releases.md#updates-in-the-apps)). `<queries>` let the app see whether
  the system has a folder picker and an "All files access" screen.
  AndroidX adds its own signature-level `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`, which no
  other app can hold and the user never sees.
- **App Links.** An `autoVerify` intent filter for `https://stargazing.tv/together/*`. Android
  verifies it against the website's `/.well-known/assetlinks.json`
  (`website/static/.well-known/`), which names the package and the release key's SHA-256
  fingerprint: only an app signed with that key opens the links. A debug build isn't, so Android
  shows it the usual chooser.
- **The screen's orientation.** The WebView has no Fullscreen API, so a phone's fullscreen is the
  screen held sideways: while the player's page shows, the app holds the screen sideways
  (`Shell.setOrientation`, `screenorientation/ScreenOrientation.kt`), the activity's requested
  orientation, and the layout follows the viewport as it does for a phone turned by hand; leaving
  the player's page asks for `unspecified`, and the screen follows how the phone is held again. The
  activity handles the change itself (`configChanges`), so the app isn't recreated and the video
  plays on. The player's fullscreen control exists nowhere here: the app marks the document's
  fullscreen unavailable once the shell answers.
- **The system's bars.** The app is fullscreen: the status bar never shows
  (`MainActivity.hideStatusBar`), transient on a swipe from the screen's top edge. While the
  player covers the app's window (its page; see
  [the player](player.md)), the navigation bar hides too (`Shell.setImmersive`,
  `systembars/SystemBars.kt`), transient on a swipe from an edge, and is shown again when the
  player no longer covers the window, the status bar staying transient (the window's bars share
  one behaviour). The WebView draws edge to edge all the same, and the app's frame keeps its
  content clear of the bars with the safe-area insets, so no other behaviour changes.
- **Insets and the camera hole.** The window draws behind the camera hole on the short edges
  (`MainActivity`; Android 15 does by itself for an app drawing edge to edge). The shell, not
  Capacitor's SystemBars plugin (`insetsHandling: 'disable'`), decides what the page keeps clear
  of (`systembars/PageInsets.kt`, on the decor view): the bars on screen (the navigation bar;
  the status bar and a window's caption only where the system keeps them shown) and the
  keyboard, not the camera hole. Capacitor's handling also kept clear of the hole, merged into
  every bar's insets, which left a band of the background along the hole's edge, held sideways
  above all. Capacitor's plugin still shows every bar as it loads; the activity hides the status
  bar again right after. The hole is small and in the middle of an edge: over the header's empty middle in
  portrait, in the page's side margin held sideways. From Chromium 140 the WebView turns the
  insets into the page's safe-area insets, which the frame pads with; before, the decor view is
  padded instead, as Capacitor does.

## The stream proxy

Stream hosts serve files only to requests carrying the `Origin` and `Referer` telescope declares
(`PLAYBACK_HEADERS`), which a page can't set. The proxy fetches them natively, on the app's own
origin, with those headers, so the content security policy names no stream host. Its rules are
the desktop proxy's: the JVM tests hold every constant to `packages/stream-proxy/rules.json` and
run every shared conformance case against it; see [the stream proxy's rules](stream-proxy.md).

```
page (hls.js)  GET https://localhost/stream?url=<https URL>  [Range]
     │
     ▼
AppWebViewClient.shouldInterceptRequest   (any other path → Capacitor's local server)
     │  main-frame request → 403
     ▼
parseStreamProxyRequest   GET only (405), every rule below (400)
     │
     ▼
StreamProxy.fetch   HttpURLConnection, redirects followed by hand, each target re-checked
     │
     ▼
host's status + Content-Type, Content-Length, Content-Range, Accept-Ranges, body streamed
```

**The request** (`streams/StreamProxyRequest.kt`, `streams/PublicHost.kt`):

- `GET` only. The query holds `url` alone, once, encoded with `encodeURIComponent`; any other
  parameter is refused.
- `url` is an absolute `https:` URL, at most 8 KiB, written with URL characters only (no space,
  line break, non-ASCII character or broken escape, so it can't inject a header), without
  credentials or a fragment, on a _public domain name_: at least two labels of letters, digits
  and inner hyphens, the last starting with a letter (so no IPv4 address in any notation), not
  `localhost` or under it, no IPv6 literal; with an optional port from 1 to 65535.
- The only headers sent are telescope's playback headers (`streams/PlaybackHeaders.kt`, a copy
  that `PlaybackHeadersTest` keeps equal to telescope's `playback-headers.json` and checks
  against the URL rules) and `Range`, if the page sent a single byte range, in order
  (`bytes=a-b` with `a ≤ b`, `bytes=a-`, `bytes=-n`, at most 15 digits each). Everything else
  the WebView sends (cookies, the user agent, `X-Requested-With`) is dropped. The connection asks
  for `Accept-Encoding: identity`, so the body comes as stored and `Content-Length` stays true.

**The answer** (`streams/StreamProxy.kt`):

- Redirects (`301`, `302`, `303`, `307`, `308`) are followed by the proxy (at most 5), and each
  target (a reference with a scheme as it is, any other resolved against the file it came from
  as RFC 3986 does, which `URI.resolve` doesn't for a query alone) must pass the same URL rules;
  `Origin`, `Referer` and `Range` go along.
- The status is relayed when the WebView accepts it (200–299, 400–599), with the proxy's own
  reason phrase (HTTP/2 has none, and the host's is text from outside). Only `Content-Type`
  (media type and charset, validated), `Content-Length`, `Content-Range` and `Accept-Ranges`
  (validated) pass through.
- `502` when the host can't be reached, redirects too often or somewhere refused, answers another
  `3xx`, a compressed body, or the whole file (`200`) in answer to a range, which the page would
  take for the range.
- `504` when a host's status doesn't arrive within 15 s of asking, for each request (a redirect's
  target gets 15 s of its own): a deadline on one shared daemon thread disconnects the connection, since a
  connection's own timeouts bound the connection and each read, never the whole wait.
- The body is streamed: the WebView reads the connection's own stream, and closing it (done or
  cancelled) closes the connection. A body that receives nothing for 30 s fails, and the WebView
  fails the request.

**The one POST** (`streams/StreamPost.kt`; [the rules](stream-proxy.md#the-one-post)). Moviez's
stream request is a `POST`, and `shouldInterceptRequest` never sees a request's body, so the
WebView's own `POST` to `/stream` is refused (405) like any other method. The page asks our
plugin instead (`Shell.postStream`, `{ url, headerSet, body }`, on a pool of two threads of its
own, so a slow host never holds up the plugin's other methods): `parseStreamPostRequest` checks
the rule (exactly its URL and set, the body's form and size, else 400), and `StreamProxy.post`
sends it once with the set's headers, `Accept-Encoding: identity` and `Content-Type`, never
following a redirect (502), with the same timeouts, statuses and cookie refusal as a `GET`. The
answer is read whole up to 64 KiB (502 past it) and resolves as `{ status, contentType?, body }`,
the body in base64; the call never rejects.

**No cookies.** Capacitor's cookie plugin would install a process-wide `CookieHandler` when it
loads, and Android's `HttpURLConnection` sends that handler's cookies (the WebView's). The plugin
is disabled in `capacitor.config.ts` (`CapacitorCookies.disabled`), so it never loads, and the
proxy refuses to connect (`500`) while any default handler is installed, so a change in Capacitor
can't silently start sending cookies.

**Ranges and the WebView.** For an intercepted request with a `Range` header, the WebView assumes
the body is the whole file: it sizes it with `available()`, refuses a range beyond that size,
and skips the range's first bytes itself (Chromium's `InputStreamReader`; Capacitor's local
server relies on this). The proxy forwards the range to the host instead, so seeking never
downloads a file from its start. `webview/RangedBody.kt` adapts the body: the WebView's skip
over the range start consumes nothing, and `available()` reports no size. A ranged answer then
reaches the page unchanged (an instrumented test checks it in a real WebView). A range the
WebView's own parser refuses (`bytes=9-1`) fails as a network error before the proxy sees it.

**Not a page.** A proxied file is never shown as a document (it would run on the app's origin):
main-frame requests to `/stream` are refused, and navigating to it is refused too. Frames can't
load it either: the content security policy's `frame-src` allows only YouTube's player.

**What remains.** The proxy can't stop a domain name from resolving to a private address (DNS
rebinding): it would have to resolve the name itself, and the connection resolves it again. And
a frame in the app (YouTube's player) could make the device request a `/stream` URL, without
reading the answer. Both need code already running in the app; neither exposes the user's data.

## Navigation

`webview/Navigation.kt`, applied by `AppWebViewClient.shouldOverrideUrlLoading`:

| Target                                        | What happens                                              |
| --------------------------------------------- | --------------------------------------------------------- |
| `https://localhost/…` (but `/stream`)         | Loads in the WebView (Capacitor's own checks still apply) |
| `https:` URL on a public domain, main frame   | Opens in the system browser, only on a tap, click or key  |
| `https:` URL inside a frame                   | Stays in the frame; `frame-src` decides                   |
| Anything else (`http:`, `intent:`, `tel:`, …) | Refused                                                   |

Capacitor's own rule would hand any other scheme to Android as an intent; ours never does.

The app's external links (a person's profiles) are `target="_blank"` links. The WebView
supports a single window (`MainActivity` sets it, rather than rely on Capacitor's default), so
such a link navigates the WebView itself and takes the main-frame row above: the system browser
opens it, and the app stays where it is. A TV with no browser opens nothing.

## The trailer player

The title page's trailer is YouTube's embedded player, from `www.youtube-nocookie.com`, in a
sandboxed frame (AGENTS.md, Trailers). YouTube refuses to play without a web origin in the
referrer, so `AppWebViewClient` makes the frame's `GET` requests to that host itself
(`trailers/TrailerPlayerRequests.kt`), with `Referer: https://stargazing.tv/`:

- Sent along: the WebView's `Accept`, `Accept-Language` and `User-Agent` (read once from the
  WebView's settings when the request carries none), `Accept-Encoding: identity` (the body is
  relayed as it arrives), and never a cookie: with a default `CookieHandler` installed, every
  request is left to the WebView.
- Relayed: the status, the type, and the headers that shape how the frame treats the answer
  (`Cache-Control`, the content security and cross-origin policies, `X-Content-Type-Options`,
  `Access-Control-Allow-*`), never `Set-Cookie`. A redirect is followed only within the player's
  origin.
- Left to the WebView, which then requests it itself with its own referrer: `POST` requests (an
  intercepted request's body can't be read), a redirect elsewhere, a status the WebView can't
  relay, a compressed body, a network failure.

Third-party cookies are off (Android's default for the WebView, which `MainActivity` sets again),
so the frame keeps no cookie. When the dialog opens, and again once it closes, the app calls our
plugin (`ShellPlugin.kt`, `Shell.clearTrailerData`, from `app/src/lib/platform/trailer-player.ts`),
which removes every cookie (the app sets none of its own) and all the browsing data of
`youtube-nocookie.com`, `youtube.com`, `google.com` and `doubleclick.net`, their subdomains
included (`trailers/TrailerData.kt`): `WebStorageCompat.deleteBrowsingDataForSite` (DOM storage,
Cache Storage and service workers too) where the WebView supports `DELETE_BROWSING_DATA`, and
otherwise `WebStorage.deleteOrigin` for their known origins, which clears only quota-managed
storage. The dialog renders the frame only after the clearing on open settled. The activity
clears at start too, in case the app quit with the dialog open. The trailer test (AGENTS.md,
Privacy: nothing left once the dialog closes) comes with the end-to-end suites, in M11.

## Downloads

The app's download engine makes the file (AGENTS.md, Downloads); the shell only writes it, into
`Download/stargazing.tv/` and nowhere else, through four methods of our plugin (`ShellPlugin.kt`),
called by `app/src/lib/platform/android-download-files.ts`, and a fifth that only looks:

| Method            | Arguments                                          | Answer       |
| ----------------- | -------------------------------------------------- | ------------ |
| `openDownload`    | `name` (a base name), `extension`, `file?`         | `{ file }`   |
| `writeDownload`   | `file`, `offset`, `data` (base64)                  | `{}`         |
| `finishDownload`  | `file`, `subtitles?` (`language`, `text`)          | `{ name }`   |
| `discardDownload` | `file`                                             | `{}`         |
| `checkDownload`   | `file`, `name` (the one `finishDownload` answered) | `{ exists }` |

A failure rejects with one `code` the app reads (`DOWNLOAD_FILE_ERRORS`: `missing`, `shorter`,
`full`, `denied`, `failed`, from `downloads/DownloadFileError.kt`), never with what the system
said; an invalid argument is `failed`. Every argument is checked again: the base name by the same
rules as the app's and the desktop's (`downloads/DownloadNames.kt`, held to the cases of
`download-names.test.ts`), the extension `mp4` or `ts`, the offset a non-negative safe integer,
the chunk standard padded base64 of at most 2 MiB (its size checked before decoding), the
subtitles' language `^[a-z]{2,3}$` and their text at most 8 Mi characters.

- **Android 10 and later** (`downloads/MediaStoreDownloadWriter.kt`): a `MediaStore.Downloads`
  item with `RELATIVE_PATH` `Download/stargazing.tv/`, `IS_PENDING` 1 while it is written (other
  apps don't see it, and its file isn't under its final name), 0 once whole; no permission. The
  app's `file` is the row id. An id counts only when it is a plain decimal whose row we can see
  (our own items, pending included), still pending, in that folder: anything else is `missing`
  and never touched. MediaStore numbers a name that is taken; `finishDownload` answers the name
  the item has once published, and names the subtitles after it (`<stem>.<language>.srt`, an item
  of their own, published first).
- **Android 9 and earlier** (`downloads/FolderDownloadWriter.kt`): plain files, with the storage
  permission, asked for by `openDownload` only when it isn't granted (a refusal is `denied`; two
  calls waiting share one request). A download is written to `<stem>.<extension>.partial`,
  created new (numbered "Name (2)" when a partial file of that name exists, so two downloads never
  share one); that name is the app's `file`, and it must parse back to a valid name and resolve
  directly inside the folder, not through a link (`downloads/DownloadFileIds.kt`). Once whole, it
  takes the first free name among "Name", "Name (2)", … "Name (99)" for the video and its
  subtitles together, never replacing a file; the subtitles go through their own `.partial` file;
  the media scanner is told of both, so they show in other apps.
- **Writing a chunk** cuts the file at its offset first (a file shorter than the offset is
  `shorter`: the download starts over), so a resumed download never keeps bytes the app doesn't
  count. `openDownload` keeps the `file` it is given when it is ours and of the same extension (a
  download resuming), and otherwise deletes it if it is ours and starts a new one.
- **Subtitles** that can't be written leave the video without them; they never fail the download.
- **Base64 over the plugin call**: Capacitor's plugin calls carry JSON, with no binary path, so
  the app sends about 1 MiB of bytes per call as base64, encoded in its downloads worker.
  Capacitor runs plugin methods on its own thread, never the main one, so writes never hold up
  the interface.
- MediaStore deletes a pending item about a week after it was marked pending, so
  `openDownload` marks a resumed item pending again; one that was deleted anyway is `missing`, and
  the download starts over.
- **Checking a finished download** (`checkDownload`, `DownloadWriter.exists`), so the Downloads
  page drops one the user deleted in another app: it reads, never writes, and never asks for a
  permission. On Android 10 and later, the item is there while its row is, published, in the
  folder; a row gone means the file is gone, unless a published item of ours in the folder has
  its name (MediaStore may number its rows anew); a row moved elsewhere or pending can't be
  judged. On Android 9 and earlier, the name must be a published download's
  (`<stem>.<mp4|ts>`) directly inside the folder, not a link (`resolveDownloadFile`); only "no
  such file" means gone. Without the storage permission, or with the shared storage unmounted, the
  check fails (`denied`, `failed`), and the app keeps the download.

## Picture-in-picture

The activity goes into Android's picture-in-picture window (AGENTS.md, Player), where the device
has the feature (`FEATURE_PICTURE_IN_PICTURE`; never a device check). The whole activity shrinks
into the window, the page with it: the page then shows the picture alone, filling the window
(the player's `appInPictureInPicture`; see [the player](player.md)). Android System WebView has
neither the Picture-in-Picture API nor a Media Session of the system's (no `navigator.mediaSession`,
nothing in `dumpsys media_session`), so the window and its buttons are ours, through four methods
of the plugin, called by `app/src/lib/platform/android-picture-in-picture.ts`:

| Method                     | Arguments                                               | Answer          |
| -------------------------- | ------------------------------------------------------- | --------------- |
| `describePictureInPicture` |                                                         | `{ supported }` |
| `setPictureInPicture`      | `playing`, `width?`, `height?`, `picture?`, `controls?` | `{}`            |
| `enterPictureInPicture`    |                                                         | `{ entered }`   |
| `leavePictureInPicture`    |                                                         | `{}`            |

- **What the window follows** (`pictureinpicture/WindowPlayback.kt`, checked like any argument):
  whether the video plays, the picture's size (the window's aspect ratio, narrowed to Android's
  2.39:1 either way), where the picture shows in the page (its bounds in the window, for the
  entering animation, the whole page when the ratio was narrowed), and the buttons with their names
  (from the app's message catalog) and the seek step. The app sends it again only when it
  changes, and when the page is resized or scrolled (once the scroll has stopped for 100 ms: each
  message is a call on Android's main thread, and `scrollend` only comes with Chromium 114). The
  plugin asks Android again only when what a call carries changes
  (`pictureinpicture/WindowParameters.kt`; a scroll of the picture partly off the page, or by less
  than a pixel, changes nothing), and makes the buttons again only when they, their names or the
  playing state change. Android keeps what a
  call leaves unset, so a size not known yet (a switch to another movie or episode) keeps the
  window's shape. It keeps the animation's bounds too, even past a call giving none or empty
  ones (`PictureInPictureParams.copyOnlySet`), so without a picture to start from the plugin gives
  the whole page: where Android's animation without bounds starts anyway (Android 12 and later
  ignore it unless its shape is the window's).
- **Refusals** (`pictureinpicture/WindowRequest.kt`). Android refuses an aspect ratio outside the
  device's limits, or a new one asked too often; it drops the buttons beyond what the device
  shows from the end of the list, so the plugin picks which ones show. A refused request is asked
  again without its aspect ratio (the window keeps its last), then without its buttons, so the
  window always follows whether the video plays.
- **Entering.** The player's button, or `P`. Leaving the app (Home, Recents, another app) enters
  the window only while the video plays: on Android 12 and later by itself
  (`setAutoEnterEnabled`, set as the video plays or pauses), before that from the activity's leave
  hint (`addOnUserLeaveHintListener`). Android refuses it when the user only moved to another
  activity of the app's task (the file picker of "Load a file…").
- **The buttons** (`RemoteAction`s): back by the seek step, play or pause, forward by the seek step,
  and the next episode while the player offers one, in forward's place where the window has room
  for three only (play or pause alone where it has room for fewer, none where it has none: never
  more than `getMaxNumPictureInPictureActions()`). Their presses come back as
  a broadcast to a receiver registered with `RECEIVER_NOT_EXPORTED`, from immutable
  `PendingIntent`s naming our package, and reach the app as `pictureInPictureControl`; the player
  state class runs them as the user's commands (a room's requests in a room; the next episode as
  the player's next-episode button does, for the room in a room). Their icons are
  Mingcute's, as vector drawables (see Artwork and colours).
- **Events.** `pictureInPictureChanged` (`{ active }`, from `addOnPictureInPictureModeChangedListener`),
  `pictureInPictureStopped` (the activity stopping while in the window: the user closed it, or the
  screen went off), and `pictureInPictureControl` (`{ control }`). Every one is validated by the app.
  Closing the window stops the activity before it leaves picture-in-picture, so the player pauses
  on `pictureInPictureStopped`, as the system would (a pause it didn't command: in a room, the
  participant's own). Expanding the window brings the activity back, on the player's page.
- **Leaving on request.** `leavePictureInPicture` (the room going away mid-switch) closes the
  window as the user's dismissing it does: `moveTaskToBack`, which takes a task out of
  picture-in-picture into the background, stopped.
- Capacitor never pauses the WebView with the activity, so the page goes on playing, and hearing
  the plugin's events, while the activity is in the window or stopped. The page keeps its wake
  lock while it shows in the window.
- **The page's scale.** Resizing the WebView into and out of the window leaves it zoomed (about
  1.57 on a phone, for every page and reload after it: Chromium anchors the page across the
  resize). The app can't be zoomed otherwise (the WebView's zoom gestures are off, as by
  default), so the WebView client undoes any scale the WebView takes on its own
  (`onScaleChanged`, `webview/PageScale.kt`).

## Back and invite links

Capacitor's App plugin turns the system's Back (the gesture, the button, a remote's Back key, and
a controller's B, which Android also sends as Back) into a `backButton` event once the app listens
to it. `app/src/lib/platform/android-shell.ts`, attached by the root layout, hands it to the input
module as a `back` press (`InputController.systemBack`), so it does what Back does everywhere
([input](input.md)), and a controller's B, which also reaches the app through the Gamepad API,
counts once:

1. An open dialog, menu or list closes, then a title's preview or the screen-border setup.
2. When nothing in the app took it, `backAction` (`android-navigation.ts`) decides, in place of
   going back in history (`InputController.goBackWith`): on the home page, the app exits
   (`App.exitApp`), as TV and phone apps do; elsewhere, back to the latest page of the history
   that is neither the page shown nor a player's page (`history-back.ts`), or to the home page
   when there is none (a page opened from an invite link).

The player and a room add their own steps, as handlers of the `back` action: in a room, the Back
that would leave the player's page, or exit the app from the home page, asks first
(`RoomBackGuard`, which reads `InputController.backLeavesApp`).

Invite links reach the app as `appUrlOpen` (Capacitor keeps the one that launched the app until
the listener exists, so cold starts arrive too). `inviteLinkCode` accepts only
`<PUBLIC_WEBSITE_ORIGIN>/together/{code}` with a valid room code (`parseRoomCode`), and
`openRoomPage` opens `/together/{code}` with the canonical code, as for the desktop app's links,
where Join joins the room; anything else is ignored.

Capacitor (about 7 KiB compressed) is loaded on demand, outside the first screen's JavaScript;
outside the Android app it finds no Android bridge and the attachment does nothing.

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

`app/scripts/android-icons.ts`, called by the same recipe, writes the picture-in-picture window's
buttons (`drawable/picture_in_picture_*.xml`) as vector drawables of Mingcute's icons, the player's
own (play, pause, back and forward by each seek step, and the next episode), in the dark theme's
foreground colour.

Since the minimum is Android 8.0, which has adaptive icons, there are no legacy icon bitmaps.

## Decisions

- **Capacitor 9** with its App plugin: the validated shell. Its CLI depends on `tar` 7, which
  every 2026 `tar` advisory affects; a pnpm override moves it to `tar` 8 (same `extract` API)
  until the CLI updates (see `pnpm-workspace.yaml`).
- **Capacitor's HTTP and cookie plugins disabled** (`disabled: true` in `capacitor.config.ts`, not
  only their `enabled` patches): loaded, `CapacitorHttp.request` would let the page send any
  request past the content security policy and the proxy's rules. The WebView draws edge to edge
  (enforced from Android 15); the app's frame keeps its content clear of the system bars with the
  safe-area insets, so no native plugin handles them.
- **Capacitor's `WebView` plugin replaced** (`webview/LockedWebViewPlugin.kt`): Capacitor always
  registers it, and no setting turns it off. Its methods let the page serve the app from any
  folder on the device and keep that folder across launches, so a script running in the page
  could make itself permanent. `MainActivity` registers a plugin of ours under the same name, with
  none of its methods (only the listener and permission methods every plugin inherits); Capacitor registers its own plugins first, so ours replaces it (an instrumented test
  checks it, so a change in Capacitor's order can't go unnoticed).
- **Kotlin through the Android Gradle plugin's built-in support** (AGP 9): no Kotlin Gradle plugin
  to add. The template's Firebase (`google-services`) classpath and `core-splashscreen` are
  removed: the app uses neither.
- **The proxy in a `WebViewClient`, not a plugin method:** the WebView must see the stream on the
  app's own origin, which only request interception gives. Our Capacitor plugin (`Shell`) holds
  the methods the page calls: clearing the trailer player's data, writing downloads, and the
  backup folder (`backups/`, see [Backups](backups.md)), whose methods always answer
  `{ ok, value | error }`.
- **The trailer's referrer by request interception:** a WebView can't change the headers of a
  frame's requests, so the app makes the player's requests itself, as narrowly as the proxy.
- **The playback headers in the shell, not in the URL:** the page can't choose what the proxy
  sends; the Kotlin copy of telescope's headers is checked against telescope's by a unit test.
- **Redirects by hand, `identity` encoding, no cookie handler:** the rules hold for every hop, the
  length the page sees is the body's, and nothing of the WebView's leaks to stream hosts.
- **Generated Capacitor files are not committed:** the recipes regenerate them, so they always
  match the installed packages' paths.
- **The version from `app/package.json`:** `0.0.0` (code 1) outside releases; a release stamps
  its version, and the code is derived from it ([Releases and updates](releases.md#versions)).
