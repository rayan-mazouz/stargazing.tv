# The desktop app

Electron around the app's static build, for Windows, macOS and Linux. The code is in `desktop/`
([README](../../desktop/README.md)); its contract with the app is `packages/bridge/`. The rules
it follows are in `AGENTS.md` (Desktop, Streams, Security, Distribution).

```
main process                                          renderer (sandboxed)
 ├─ app:// handler ── app files (ASAR) ─────────────▶ the app, at app://stargazing/
 │    └─ /stream ── stream proxy ── net.request ────▶ stream hosts
 ├─ navigation, permissions, request filter           preload ── contextBridge
 ├─ deep links (argv, open-url) ── IPC ─────────────▶   window.stargazingDesktop
 └─ downloads' files (save dialog, writes) ◀── IPC ──   (downloads.md)
```

## The app's origin

`app` is registered before start as a privileged, standard, secure scheme and handled with
`protocol.handle` (`app-protocol.ts`): a stable origin of its own for IndexedDB and the content
security policy's `'self'`. A path names a file under the app's folder or nothing (decoded once,
NUL and backslashes refused, resolved inside the folder: `static-files.ts`); a path with no file
gets `index.html` if it is a route (no extension), a 404 otherwise.

Every response carries `X-Content-Type-Options: nosniff` and the policy SvelteKit wrote into the
built `index.html`, read back at start (`content-security-policy.ts`) plus
`frame-ancestors 'none'`: the header can't drift from the page, and also covers worker scripts.
A build without exactly one policy refuses to start.

## The stream proxy

Stream hosts serve files only to requests carrying telescope's playback headers
(`PLAYBACK_HEADERS`, an `Origin` and `Referer`), which a page can't set. The player asks
`app://stargazing/stream?url=<encodeURIComponent(https URL)>`, same-origin as on Android
(`https://localhost/stream?url=…`), so the policy names no stream host, and the main process
fetches the file (`stream-proxy.ts`). Its rules come from `@stargazing/stream-proxy`, which
Android's proxy is held to as well, and its unit tests run every shared conformance case against
it (`stream-proxy-conformance.test.ts`); see [the stream proxy's rules](stream-proxy.md).

- `GET` only (405), but for the one `POST` the rules allow, Moviez's stream request: exactly its
  URL and header set, and a body holding one token (400 otherwise), sent with the set's headers
  and `Content-Type: application/json`, never redirected, its answer read whole up to 64 KiB
  with only its status and `Content-Type` passed back (see
  [the stream proxy's rules](stream-proxy.md#the-one-post)). The query holds `url` alone, once
  (400 otherwise): the page never chooses a header. `url` is `https:`, at most 8 KiB, written with URL characters only (no space, line
  break, non-ASCII character or broken escape: a malformed URL is refused, never repaired), without
  credentials or a fragment, on a public domain name (dotted labels of letters, digits and inner
  hyphens, the last starting with a letter: no IP address in any notation, no `localhost`) and
  an optional port from 1 to 65535.
- Sent: telescope's playback headers, imported from `@stargazing/telescope` (so they can't
  drift), and `Range` if the page sent one single byte range, in order (`bytes=a-b` with
  `a ≤ b`, `a-`, `-n`, at most 15 digits each), and `Accept-Encoding: identity` (Chromium adds
  its own only when the request has none), so the body comes as stored and its length stays
  true; nothing else. Fetched with `net.request` on an in-memory session (no cookies, cache or storage),
  `credentials: 'omit'` (`stream-host.ts`). Not `session.fetch`: it makes CORS-mode requests, so
  with telescope's `Origin` a host that sends no CORS headers fails, and its `redirect: 'manual'`
  rejects instead of returning the redirect. `net.request` makes a no-CORS request with exactly
  these headers and reports each redirect unfollowed.
- Redirects are followed by the proxy (at most 5): each target (the `Location` header as the host
  wrote it, from the headers of `net.request`'s `redirect` event, never the URL Chromium resolved
  from it, which repairs what the rules refuse; a reference with a scheme as it is, any other
  resolved against the file it came from) is checked by the same URL rule,
  then asked as a new request with the same headers (Chromium's own redirect would send
  `Origin: null` to another origin). A refused one is a 502, as is a host that can't be reached,
  and an answer the page can't use: a status outside 200–299 and 400–599 (a `3xx` Chromium didn't
  follow), or the whole file (`200`) in answer to a range, which the page would take for the
  range.
- Releasing requests: Electron never aborts the `request.signal` `protocol.handle` gives, so a
  page giving up reaches the host's request only through the body (Electron cancels the response
  stream, which aborts the request). Timeouts release the rest: a host that sends neither a status
  nor a redirect within 15 s, for each request, is a 504; a body that receives nothing for 30 s
  while the page reads it fails, and its request is aborted. Without them a stalled host would
  hold the session's six connections to it for good.
- The smoke test checks it end to end against a local HTTPS host that sends no CORS headers,
  through a redirect to another origin.
- Answered: the host's status, `Content-Type` (its media type and charset), `Content-Length`,
  `Content-Range` and `Accept-Ranges`, each only when its value is valid; a body compressed
  anyway is a 502; the body streamed, never
  buffered.
- **Never a document.** A proxied file shown as a page would run on the app's origin: a
  navigation to `/stream` is refused (`navigation.ts`), and the request filter cancels any
  `mainFrame` or `subFrame` request to it.
- **Other sites' frames.** The trailer player (YouTube's origin) is the one foreign frame the app
  will hold. `request-filter.ts` cancels every `app` request the network stack attributes to a
  frame of another origin, so it can't reach the proxy; workers carry no frame, so the app's own
  pass.

What remains: a domain name can still resolve to a private address (DNS rebinding); the proxy
would have to resolve names itself to refuse that, and only code already running in the app can
ask it.

In `just dev`, the page comes from Vite's dev server (its hot reload needs its own origin), where
the `app` scheme doesn't exist. So that the player still plays real streams there, the unpackaged
shell intercepts the window's `http:` requests (`development-stream-proxy.ts`): `/stream` on the
dev server's origin goes to the same `proxyStream`, with the same session and the same request
filter, and every other request goes on to the network (`net.fetch`, bypassing the handler).
Chromium adds a request's `Origin` header past this interception, so a request leaving the dev
server's origin gets the page's there, which the backend requires. The page asks the same same-origin `/stream?url=…` as in a build. A packaged app never
has a dev server origin (`development.ts`), so none of this exists in a release.

## The trailer player

The title page's trailer is YouTube's embedded player, from `www.youtube-nocookie.com`, in a
sandboxed frame (AGENTS.md, Trailers). `trailers.ts`:

- **Referrer.** YouTube refuses to play without a web origin in the referrer, which a page on
  `app://stargazing` doesn't have: the session's `webRequest.onBeforeSendHeaders` replaces the
  `Referer` of every request to `https://www.youtube-nocookie.com/*`, and only those, with
  `https://stargazing.tv/`.
- **No cookies from responses.** The session's `webRequest.onHeadersReceived` (its only
  listener: Electron keeps one per session) drops `Set-Cookie` from every response; the app sets
  no cookie of its own.
- **Clean-up.** When the trailer dialog opens, and again once it closes, the app calls the
  bridge's `clearTrailerData`; the preload asks `trailers:clear`
  (`{ type: 'clearTrailerData', version: 0 }`, `ipcRenderer.invoke`), checked like every message,
  and the main process answers once it has cleared every cookie of the page's session (the
  player can still set some from script) and the storage of YouTube's and Google's origins in
  every context (`session.clearData` with `originMatchingMode: 'origin-in-all-contexts'`, so
  their storage as a frame of the app goes too). The dialog renders the frame only after the clearing
  on open settled, which also catches what a closing player's last requests wrote after the
  clearing on close. The shell does the same at start, in case the app quit with the dialog
  open. The app's own origin is never in the list, so the library is never touched.
- The request filter above doesn't apply to the frame's own requests: it cancels only requests
  to the `app` scheme.
- The trailer test (AGENTS.md, Privacy: nothing left once the dialog closes),
  `desktop/tests/trailers.e2e.ts`: a fake player stores a cookie and a value; once the dialog
  closes, the session holds no cookie, and the player opened again finds neither.

## The window and its security

- `contextIsolation`, `sandbox` and `webSecurity` on; `nodeIntegration` (and in subframes),
  `webviewTag` and insecure content off; DevTools only unpackaged.
  `autoplayPolicy: 'no-user-gesture-required'`: a room plays once the user pressed Join.
- **Navigation** (`navigation.ts`): the main frame stays on the page's origin. An `https:` link
  without credentials opens in the system browser (`shell.openExternal`), whether followed or
  opened as a new window; anything else is refused. No window ever opens, redirects of the main
  frame away are cancelled, `<webview>` can't attach.
- **Permissions** (`permissions.ts`): only `fullscreen` and `screen-wake-lock` are granted, to
  requests and checks; picture-in-picture needs no permission in Electron. Device pickers never
  open, and downloads the page starts are cancelled: the app's own downloads are written through
  the bridge ([Downloads](downloads.md)).
- **IPC** (`page-messages.ts`): every message is validated by its schema, and its sender must be
  the main frame of our window, on our page's origin.
- **Menu**: macOS gets its standard menus (its copy and paste shortcuts need them); Windows and
  Linux none, so no reload or DevTools shortcut.
- **Spellchecker** (`spellchecker.ts`): off in every page, and with no language in every
  session (the page's, the stream proxy's, electron-updater's). On Windows and Linux, Chromium
  downloads its dictionaries from Google's servers (`redirector.gvt1.com`) soon after a session
  is first used, whatever the pages' `spellcheck`; an empty language list, set as Electron
  announces the session (`session-created`, in the same task as its creation, while the download
  starts in a later one), leaves nothing to download. The packaged app's smoke test checks the
  app asks for no host outside its services.
- **Debugging switches** (`refuse-debugging.ts`, `debugging-switches.ts`): a packaged app started
  with `--remote-debugging-port` or `--remote-debugging-pipe` (in any spelling Chromium accepts,
  which `app.commandLine.hasSwitch` sees) writes its refusal to standard error and exits with
  code 2. The check is the main script's first import, so it runs before any other module of the
  shell, before any scheme, session or window. Chromium reads these switches only once Electron has run
  the main script's first pass (an ES module's whole evaluation included; checked by removing the
  switch there, which keeps the port closed), so exiting there means the port or pipe never opens:
  no `DevToolsActivePort` file is written. What remains: Node's inspector switches are refused by
  the fuses instead; Chromium switches that change how the app runs without opening a channel into
  it (a proxy, `--ignore-certificate-errors`, `--no-sandbox`) still work, as they do for any
  Chromium program. A program able to start the app with chosen switches runs as the user and can
  read the user's files anyway; the refusal keeps it from driving the running app. The unpackaged
  app (`just dev`, the desktop suite) keeps the switches, which Playwright needs.
- **Fuses**, flipped in every package (`electron-builder.config.ts`): `runAsNode`,
  `NODE_OPTIONS` and the inspector arguments off; ASAR integrity validation and loading the app
  only from the ASAR on; cookie encryption on; no `file://` privileges. With the inspector and
  the debugging switches refused, Playwright can't drive a package: the end-to-end suite launches
  the shell unpackaged (`dist-e2e/`, with the app's end-to-end build; see
  [Tooling](tooling.md#end-to-end-tests)), and the packaged app's smoke test watches a package
  from outside (`tests/packaged/`).
- **Window state** (`window-state.ts`): size, position and maximized state in
  `window-state.json` (format `stargazing-window-state`, version 0), validated on reading, written
  atomically on close; kept only if the title bar is on a current display.

## Deep links and the bridge

`stargazing://together/{code}` opens a room (the website's invite page links it). A second launch
hands its arguments to the running instance (`requestSingleInstanceLock`), which comes to the
front; on macOS links arrive through `open-url`. `deep-links.ts` reads only an argument that is
exactly such a link (no user, port, query or fragment), its code through `parseRoomCode` of
`@stargazing/room-protocol`. Windows registers the scheme at start, with `--` before the link so
it can't pass for a Chromium switch; macOS and Linux's `.deb` and `.rpm` get it from the package.
An AppImage registers nothing: its desktop entry declares the scheme, which the system knows only
once a tool such as AppImageLauncher adds the AppImage to its menu; otherwise the user types the
invite page's code in the app.

The main process holds the newest link until the page says it is ready, and the preload holds it
until the app listens. The bridge (`window.stargazingDesktop`: its version, `listenToDeepLinks`,
`clearTrailerData`, the download writer's functions, `backups`, `listenToAppClosing`, the
updater's functions and `setWindowBackground`, which paints the window in the page background of
the colour theme in effect, a `#rrggbb` the main process checks, see
[Colour themes](shell.md#colour-themes)) is validated by the app as any input, and every link and every answer again
(`app/src/lib/platform/desktop-bridge.ts`); a missing or invalid bridge means the app isn't in the
desktop shell. The app opens `/together/{code}` exactly as for Android's invite links
(`open-room-page.ts`), where Join joins the room.

## Downloads

The app's download engine makes each file; the main process only writes it
(`download-files.ts`, [Downloads](downloads.md)). The page asks, on `downloads:choose`, where to
save a name it built (checked again against `@stargazing/bridge/download-names`): the save dialog
opens in the Downloads folder, and the folder and name the user chose are kept under a random
target id in `download-targets.json` (format `stargazing-download-targets`, version 0), validated on
reading. Every other message (`downloads:open`, `:write`, `:finish`, `:discard`) names the target,
never a path, and the main process writes only a partial file of the target's own (the first
`<name>.<extension>.partial` no file has, created exclusively, so two downloads saved under one
name write apart) and, once whole, the first free `<name>.<extension>` and
`<name>.<language>.srt` in that folder: never another file, never over an existing one. A name
is taken with a hard link, which fails when the name exists, so a file appearing at that moment
is never replaced either; on a drive without hard links (FAT, exFAT), the name is checked, then
the file renamed. File system failures come back as `missing`, `shorter`, `full`,
`denied` or `failed`. A finished target keeps the name its file took, so `downloads:check` can
answer whether that file is still there (`downloadChecked`, `exists`): it only looks (`lstat`),
for a target it gave and finished, the name a plain file name of its own record; a folder gone
or unreadable (a drive unplugged looks the same) can't tell, and fails. `downloads:discard`
forgets a finished target without touching its file.

## The backup folder and closing

The main process keeps the backup folder the user picked (`dialog.showOpenDialog`) and does every
operation on it by file name, only backups' names (`backup-folder.ts`); the page validates every
answer (`app/src/lib/platform/desktop-backup-folder.ts`). Closing the window is held until the
page has written a backup that is due, at most 10 s (`close-hold.ts`). Details in
[Backups](backups.md).

## Building and packaging

`scripts/bundle.ts` bundles the main process (ES module) and the preload (CommonJS, the only
format a sandboxed preload loads) with Vite, `electron` left external; `scripts/build.ts` adds
`app/build` in `dist/app/`, which electron-builder packages as the app, so no `node_modules` is
packaged. `scripts/package.ts` makes the packages of `AGENTS.md`, Distribution: one NSIS
installer per user holding x64 and arm64, and per architecture the macOS `.dmg` and `.zip` and
the Linux `.deb`, `.rpm` and AppImage. On Linux it runs in electron-builder's Docker image
(`electronuserland/builder:wine`, pinned by digest) as the current user, whose home
(`~/.cache/stargazing-packaging`) keeps Electron's downloads and Wine's prefix between runs.
`just full` runs it; CI builds packages from M11.

Each Linux package is made in an electron-builder build of its own: the `.deb` and `.rpm` targets
write `package-type` (which tells electron-updater the kind to install) into the build folder the
targets of one build share, so packages made together could carry another's, and the AppImage
must carry none. The AppImage uses electron-builder's static runtime (`toolsets.appimage`), which
mounts it with the system's FUSE 3 (`fusermount3`, installed on current distributions) rather
than the `libfuse2` most no longer ship, and leaves Chromium's sandbox as it is: its launcher adds
`--no-sandbox` only where the system refuses the unprivileged user namespaces the sandbox needs (a
setuid `chrome-sandbox` can't work from an AppImage's mount). The owner's decision: the AppImage
runs everywhere, without Chromium's OS sandbox on such systems; the `.deb` and `.rpm` always keep
it (they install the setuid helper and an AppArmor profile). Its file name has no version
(`stargazing-linux-x86_64.AppImage`), so its updates replace it under the same name
([Releases and updates](releases.md#updates-in-the-apps)).

## Decisions

- **A custom scheme, not `file://`**: a real origin for storage and the policy, and the fuse
  turns `file://` privileges off.
- **The policy read from the build**: one source of truth for the page and the header.
- **The playback headers in the shell, not the URL**: the page can't choose what the proxy
  sends, as on Android.
- **Vite for the main process and preload**: already validated, and it bundles the workspace's
  TypeScript packages.
- **Quit when the window closes, on every platform**: one window, no background work.
