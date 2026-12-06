# Instructions for any AI coding agent working in this repository (Claude Code, Codex, Cursor, Copilot, Gemini, etc.).

## What we are building

**stargazing.tv**: a movie and TV streaming app (series and anime included), free to use, with no account and no sign-in. One SvelteKit code base, built two ways:

- **Web**: a static website at `https://stargazing.tv` that installs as a progressive web app (PWA) on desktop and mobile.
- **Android**: the same build inside a native Android app (package `tv.stargazing.app`), one package for phones, tablets and Android TV, distributed only as a signed APK downloaded from the website (no app store).

The name is written `stargazing.tv` in the interface, and `stargazing` where an identifier needs a plain word (file names, package names).

The app is fully responsive and works with every input on every platform: touch, mouse, keyboard, TV remote (D-pad) and game controller. Nothing is "the TV version": the layout reacts to the screen and the input, never to the device.

Three features shape everything else:

- **Browse and watch**: everything a viewer wants to know about a title, and a player.
- **Library**: watch progress (what was watched, and where each movie or episode stopped), a watchlist and settings, saved on the device only, with **backups** to a folder the user picks, made by hand or automatically, keeping the last few.
- **Watch together**: a room where a few people, each on their own device, watch the same title in sync over WebRTC.

### External services

Everything we run is on Cloudflare. The app talks to exactly these services, and adding any other needs my approval:

| Service | Used for |
|---|---|
| **streamx-api** (`https://github.com/imzyrix/streamx-api`, MIT, keyless), its public instance `https://api.streamx.qzz.io` | All metadata and artwork: catalogs, search, title details, seasons and episodes, scores, cast and crew, people, similar titles, where to watch legally, images |
| **CineSrc** (`https://cinesrc.st/docs`) | The video player, a cross-origin iframe driven through its `postMessage` API. We host, proxy, download and cache no media |
| **Cloudflare Pages** | Hosting the static website at `stargazing.tv` (static files only, no Pages Functions), the Android APK and its update feed |
| **Cloudflare Workers** | **The backend** at `api.stargazing.tv`: one Worker that creates watch-together rooms and routes their sockets |
| **Cloudflare Durable Objects** | One object per watch-together room: admission, signaling over WebSockets, TURN credentials |
| **Cloudflare Realtime TURN** | Relaying watch-together connections, so every room connects and no participant sees another's IP address |

No database of ours, no accounts, no analytics, error tracking, ads, fonts or scripts from a CDN, social embeds.

Everything runs on Cloudflare's **free plan**, and stays there: design every backend feature to fit the free allowances (100,000 Worker requests a day for the whole account, the free Durable Object allowances, 10 ms of CPU per request), and degrade gracefully when they run out for the day. Anything that would need a paid plan is a question for me.

## Working with me

- When I tell you a preference, rule, or fact about the project, ask whether I want it added to this file.
- When a decision is mine to make (a dependency, a new external service, a paid plan, a security or privacy trade-off, a product choice this file doesn't settle), ask me directly and wait. Don't pick for me and mention it later. Open ones are listed under "Decisions waiting on me" at the end.

## Quality bar

- All code must be professional grade. Assume the app serves millions of people on cheap phones and slow TVs: everything must be robust, fast, accessible, private and secure to the highest standard. No shortcuts, no "good enough for now".
- The one exception, until the first public release: backward compatibility. No data matters yet, on any device or in any backup. Breaking changes are fine: no migrations of stored data, no readers of older backups, no legacy code paths, no compatibility shims, no old protocol versions kept alive, unless I ask for one. After the first public release, every change to a stored format or a protocol comes with its migration or its new version (a user restores old backups; installed Android apps update late), and I decide when that starts. This exception covers compatibility only; it never lowers the quality bar.

## Changing code: no leftovers

- When code is replaced, remove the old version completely. No shims, aliases, re-exports under old names, or fix-ups for data an earlier version wrote.
- Don't mention earlier versions in code or comments ("used to", "the old ...", "previously"). Comments describe what the code does now.
- When a change leaves something unused (a function, a type, a component, an i18n string, a config key, a route, a style, a doc), delete it in the same change.
- Changelogs and release notes describe the change from the last release, never from a branch's own earlier commits. They are the one place an earlier version is named.

## Notes

Agent scratch files live in `.agent/` at the repository root. The directory is gitignored and never committed.

- Context compaction can happen at any time, so never keep plans only in your head. Write your plan, todo list, progress, decisions and open questions in `.agent/notes.md` (an agent working on one milestone in parallel keeps `.agent/notes-<milestone id>.md`), update it as you go, and reread it after any compaction or when resuming.
- `.agent/reference/` may hold read-only reference copies (API docs snapshots, sample responses captured from the live services). Never edit them and never import from them; tests use their own fixtures.

## Workflow

1. Write the code first; run checks at the end of a task, not after every edit.
2. Before every commit, run in order:
   - `just lint` (formats with Prettier, then runs ESLint, the Svelte linter, the Android lint and `pnpm audit`)
   - `just check` (`svelte-check` and `tsc` over the app and the backend, tests included)
   - `just test` (unit and component tests of the app, the backend's tests in the Workers runtime)

   `just full` runs those three plus the end-to-end suites (multi-device watch together included), the builds of every target and the performance budgets. It runs before a milestone is merged and in CI, so nothing reaches `main` without it.
3. Review **once per milestone** of the roadmap (outside the roadmap: once per batch of work you're about to push), over everything committed on the milestone's branch, before it is merged into `main`. Every reviewer is fresh and independent: a sub-agent if your tool supports one, otherwise a new session with no prior context. Worth fixing means a bug, a security or privacy problem, a risk of losing the user's data, an accessibility failure, a broken rule of this file, a contradiction between code, docs and roadmap, or a missing test or doc these rules require. Style, wording and taste are nitpicks, and reviewers are told so. The roadmap gives each milestone its level; outside it, choose by the same criteria:
   - **Level 1** (security, privacy, the user's data, and logic the rest relies on: the player iframe and its messages, the content security policy, URL building from external data, anything that opens a link, the Android WebView configuration and native code, stored formats, backups and restore, everything in the backend, signaling, the watch-together protocol and playback sync): a reviewer audits the whole change and you address its findings; each new reviewer then audits only the fix commits of the round before, until one comes back with nothing worth fixing; then one new reviewer audits the whole change a last time, and its findings are handled the same way. If the first audit finds nothing worth fixing, the review ends there.
   - **Level 2** (other changes with real logic: input and focus navigation, data fetching and caching, the service worker, state classes): one reviewer audits the whole change and you address its findings; then new reviewers audit only the fix commits of the round before, stopping at the first that finds nothing worth fixing, at most two such rounds, and further rounds only while the last still found a bug or a security problem.
   - **Level 3** (low risk: static pages, styling, plumbing with no logic of its own, documentation): one reviewer audits the whole change, and you address its findings.

   If 5 reviews in a row still find things worth fixing, launch a new sub-agent to decide whether the change should be kept or redone from scratch, and follow its answer. Each fix is its own focused commit, passing `just lint`, `just check` and `just test`. Once the review has ended, fold each fix commit into the commit it corrects so each commit left is one focused change, rebase on `main`, run `just full`, then merge the milestone's pull request once CI passes, one milestone at a time, and delete the merged branch locally and on the remote. Only commits not yet on `main` are rewritten (with `--force-with-lease` if the branch was pushed); `main` never is. Skip the review only for small documentation-only edits (a typo, a wording fix).
4. Keep documentation up to date in the same change as the code.
5. Delete every branch you no longer need, locally and on the remote.
6. The website, the backend and the Cloudflare configuration are deployed only from the repository, through `just` recipes and CI. Nothing is ever changed by hand in the Cloudflare dashboard, except the dashboard-only settings the docs list, each with its exact steps.

### Commits

- No AI attribution of any kind: no `Co-Authored-By` trailer for an agent or AI tool, no "Generated with …" line, and never set the agent as author or committer (don't pass `--author`, don't touch `user.name`/`user.email`). Commits use the existing git identity of whoever runs the agent.
- Subject line is `TYPE: summary`, with one of these types:

  | Type | Use for |
  |---|---|
  | `FEAT` | A new feature for the user |
  | `FIX` | A bug fix for the user |
  | `DOCS` | Documentation changes only |
  | `STYLE` | Formatting or whitespace (no code change) |
  | `REFACTOR` | Code changes that neither fix a bug nor add a feature |
  | `PERF` | Code changes that improve performance |
  | `TEST` | Adding missing tests or correcting existing tests |
  | `BUILD` | Changes to the build system, the Android project or dependencies |
  | `CI` | Changes to CI configuration files and scripts |
  | `CHORE` | Other changes that don't modify source or test files |

- Keep the subject, prefix included, under 50 characters (hard cap 72).
- Add a body only when the change needs explaining (non-obvious why, breaking change, tricky trade-off). Keep it brief.
- One commit = one focused change. Formatting fixes, dependency bumps and features travel separately.

### Justfile

Every recurring command (dev servers, builds, Android build and install, tests, lint, deploys, releases) is a `just` recipe. Prefer adding a recipe over documenting a raw command.

Running `just` alone lists the recipes in file order. Only the everyday recipes (`list`, `dev`, `lint`, `check`, `test`, `full`, `android`, `deploy`) are listed, each with a one-line doc comment; every other recipe is `[private]`.

## Stack

- TypeScript (strict) everywhere: the app and the backend. pnpm workspaces, pnpm pinned through `packageManager`.
- App: Svelte 5, SvelteKit 3 (configured through its Vite plugin in `vite.config.ts`; the `#lib` import alias; `$app/env` and `$app/env/public`, never the deprecated `$env/*`, `$app/environment` or `$app/stores`), `adapter-static`, Vite, Tailwind 4, `horizon-design` for every interface element, with its icons (Mingcute through `unplugin-icons`) and tokens.
- Backend: one Cloudflare Worker with a Durable Object class, configured in `wrangler.jsonc`.
- WebRTC data channels, from the browser's or WebView's own implementation.
- Backups: the File System Access API on the web, the Storage Access Framework on Android.
- Android: Capacitor, a native shell around the static build, with its App plugin and one small plugin of our own in Kotlin for the backup folder and app updates.
- Spatial navigation: `@bbc/tv-lrud-spatial`. QR codes: `horizon-design`'s `QrCode` component.

## Repository layout

Grouped by responsibility, never by kind (no `components/`, `utils/`, `helpers/`, `types/` directories):

```
app/                    the SvelteKit app (web and Android)
  src/
    lib/
      catalog/          streamx-api client: requests, schemas, mapping to domain types, cache
      player/           CineSrc embed URLs, message protocol (events in, commands out), player state
      input/            keyboard, remote and controller handling turned into actions; focus navigation
      library/          on-device data: watch progress, watchlist, settings; storage, merge rule
        backup/         backup files: format, the backup folder (web and Android), schedule, rotation, restore
      backend/          the typed client of the backend's room routes and socket
      together/         watch together
        signaling/      the room socket: admission and WebRTC negotiation
        connection/     peer connections, ICE servers, reconnection
        protocol/       data channel messages and their schemas
        clock/          clock offset to the host
        playback/       applying the room's playback state to the local player
        room/           room state class, participants, host controls
      title/ person/ search/ home/ settings/
      shell/            app frame, navigation bar, offline and update banners, error pages
      i18n/             message catalog and formatting of dates, runtimes and numbers
    routes/             SvelteKit routes, thin: they compose the modules above
    params/             route parameter matchers
    service-worker/     the service worker (its own TypeScript project)
  static/               web manifest, icons, _headers, .well-known/assetlinks.json
  android/              the native Android project, with our plugin (backup folder, app updates)
  tests/                end-to-end suites, fixtures, the fake player page
backend/                the Cloudflare Worker
  src/
    http/               routing, CORS, body limits, errors
    rooms/              room creation, the Room Durable Object, signaling relay, TURN credentials
    rate-limits/        limits per network
  tests/
  wrangler.jsonc        environments: local, production
packages/room-protocol/ room codes and the socket and data channel message schemas, shared by the app and the backend
docs/                   architecture pages, dependency list
```

## Architecture

```
          ┌──────────── device (web app or Android app) ─────────────┐
          │  app ── iframe: CineSrc player                           │
          │   └── backups ──> a folder the user picked               │
          └──┬──────────────┬─────────────────────┬──────────────────┘
             │              │                     │ WebRTC (relayed)
        streamx-api    backend Worker        Cloudflare TURN ── other participants
                       └─ Durable Object per room (WebSocket signaling)
```

### Static app

- The app is static files on Cloudflare Pages. SvelteKit runs as a single-page app: `ssr = false` in the root layout, `adapter-static` with `fallback: 'index.html'`, which Pages serves for unknown paths. No Pages Functions.
- `load` functions (`+page.ts`, `+layout.ts`) run in the browser only. They fetch public data for the route through the catalog client, with SvelteKit's `fetch` and the `AbortSignal` navigation gives them. No `+page.server.ts`, no `+server.ts`, no form actions.
- Configuration is build-time only: public, static variables declared and validated in `src/env.ts` and read from `$app/env/public`: `PUBLIC_WEBSITE_ORIGIN` (`https://stargazing.tv`; invite links, the Android update feed), `PUBLIC_STREAMX_API_BASE` (`https://api.streamx.qzz.io`) and `PUBLIC_BACKEND_ORIGIN` (`https://api.stargazing.tv`). The player origin `https://cinesrc.st` is a constant in the player module. The content security policy is generated from the same values, so they can't drift.
- Two environments: `local` (the backend in `wrangler dev` with local Durable Objects; what `just dev` and every test use) and `production` (`stargazing.tv` and `api.stargazing.tv`, one Pages project and the Worker's production environment, on the free Cloudflare account). There is no staging environment. Production deploys from CI on every merge to `main`, after `just full` passes. The domain's DNS is on Cloudflare, configured as documented.

### Data: streamx-api

- One module, `app/src/lib/catalog/`, talks to streamx-api. No other code builds its URLs or reads its responses.
- Every response is `unknown` until a schema validates it at the boundary, then it is mapped to our own domain types (`TitleSummary`, `TitleDetails`, `Episode`, `Person`, …). Components never see the API's raw shapes. Fields the API marks as best-effort (enrichment, scores, Wikipedia) are optional in our types, and the interface hides a section whose data is missing instead of showing an empty or broken one.
- **A title without a TMDB id doesn't exist in the app.** CineSrc keys everything by TMDB id, so a title we can't play is never shown: the catalog module drops it from every list (home rows, search, similar titles, filmographies) and a direct link to it shows the not-found page. The id comes from `moviedb_id` on list items and from `externalIds.tmdb` on `/meta`; we never guess it from a title or year. A page of results that loses items to this filter is simply shorter; a page that loses all of them makes the list load the next one, up to a bounded number of attempts.
- Ids are branded types, validated when they enter the app (a route parameter, an API response, a backup file, a room message): `ImdbId` (`tt` followed by digits), `TmdbId` (a positive safe integer), season and episode numbers (non-negative safe integers). A raw `string` or `number` is never passed where an id is expected.
- Anime are series like any other (they come from the same catalogs, with IMDb and TMDB ids). The API's AniList search isn't used, since its ids map to neither.
- Images always come from the API's image routes (`/img/...`), built by the catalog module from the IMDb id and a size from a fixed list, never from an image URL found in a response. Each `<img>` has explicit dimensions or an `aspect-ratio`, `loading="lazy"` below the fold, `decoding="async"`, and a `srcset` across the API's sizes.
- We use streamx-api's public instance, run by its author: it has no SLA, can change or disappear, and its upstreams can fail. When it is down, the app says so clearly and everything that doesn't need it (the library, backups, artwork already cached) keeps working. Every request has a timeout and an `AbortSignal`; an idempotent `GET` that fails on the network or with a `502` is retried once with a short backoff, nothing else is. Identical requests in flight are deduplicated, and responses are kept in a bounded in-memory cache (an entry count limit, oldest evicted first) with the TTLs the API documents. We never add cache-busting parameters.
- Lists are paginated. The API pages with `skip`; the catalog module hides that behind its own opaque cursor, and every list loads page by page (infinite scroll that also works when D-pad focus reaches the end). No screen renders an unbounded list; long grids are virtualized when measurements show they need it.
- Expected failures are values, not exceptions: the catalog client returns `{ ok: true, value } | { ok: false, error }`, where `error` is a discriminated union (`network`, `timeout`, `notFound`, `invalidResponse`, `upstream`). Each kind has its own message for the user and a retry action where retrying makes sense. The backend client and the backup module follow the same pattern.

### Player: CineSrc

- The player is CineSrc's page in an `<iframe>`, the only third-party code that runs in the app. It runs on its own origin and is treated as untrusted.
- Embed URLs are built with `URL` and `URLSearchParams` by one function in `app/src/lib/player/`, from validated ids only, never by string concatenation: `/embed/movie/{tmdbId}` and `/embed/tv/{tmdbId}?s={season}&e={episode}`. The parameters we set: `t` (resume position), `continueprompt`, `autoplay`, `autonext`, `autoskip` and `quality` (from settings, overridden in a room, see Watch together), `lastserver` and `prioritize` (in a room only), `color` (the accent token's value, from the token data `horizon-design` exports, never a literal), and `back=close`, so the player's back button asks us to close it.
- We never pass a `febbox` token or any other credential to the player.
- The iframe:
  - `sandbox="allow-scripts allow-same-origin allow-presentation"`: no `allow-popups`, `allow-top-navigation`, `allow-forms`, `allow-modals` or `allow-downloads`, so the player can't open windows, navigate the app away, or download files. `allow-same-origin` only lets the player keep its own origin; it gives it nothing of ours, since its origin differs from ours.
  - `allow="autoplay; fullscreen; picture-in-picture; encrypted-media"` and `allowfullscreen`, nothing more.
  - `referrerpolicy="strict-origin-when-cross-origin"`.
  - If the player refuses to work under these restrictions, stop and ask me. Never loosen the sandbox or the permissions on your own.
- Incoming messages are accepted only when `event.origin === 'https://cinesrc.st'` **and** `event.source === iframe.contentWindow`. Each is then validated by a schema per event type (`cinesrc:ready`, `play`, `pause`, `ended`, `close`, `timeupdate`, `seeking`, `seeked`, `volumechange`, `ratechange`, `loadedmetadata`, `nextepisode`, `skipintro`, `sourceused`, `error`, `response`; the fields sit next to `type`, not under a `data` key). Anything else is dropped silently. Numbers are checked to be finite and in range before use.
- Commands go out only through one function that posts `{ type: 'cinesrc:command', command, args }` to `iframe.contentWindow` with the exact target origin `https://cinesrc.st`, never `'*'`. `command` is a union of the documented commands, and `args` are typed per command. Commands sent before `cinesrc:ready` are queued, not lost.
- The player state class exposes one interface (current position, paused, duration, events, commands) that both solo playback and watch together drive; neither talks to the iframe directly.
- On `nextepisode` with `internalNavigation: true`, the iframe is **not** replaced (the player already moved on): we update our route with `replaceState` and our state, nothing else. Otherwise we navigate to the next episode ourselves.
- The player listener is attached when the player page mounts and removed when it unmounts (`{@attach}` or `<svelte:window>`), never left behind on another page.

### Library: on-device data

- The library (watch progress, watchlist, settings) is stored in IndexedDB, owned by `app/src/lib/library/`, and exposed to the interface through state classes in `.svelte.ts` modules, provided by context. Components never touch storage directly. Nothing in the library ever leaves the device, except into backups the user asks for.
- **Watch progress** is one entry per movie and one per episode: the position and duration in seconds, whether it is watched, when it changed. It is saved from `timeupdate` at most every 10 seconds, and always on `pause`, `ended`, `close` and when the page is hidden (`visibilitychange`). A movie or episode counts as watched on `ended` or past 90 % of its duration; the user can also mark it watched or unwatched by hand, and remove a title from "continue watching". "Continue watching" shows the most recent unfinished titles, and for a series, the next episode once the last one is watched. The thresholds are named constants with tests.
- Every read and write is wrapped so a missing, blocked or full storage (private browsing, an evicted origin, a quota error) leaves the app usable, with a visible notice that saving is off. Storage failure is never a crash or a blank screen.
- The web app asks for persistent storage (`navigator.storage.persist()`) once the user has something in their library, since browsers may otherwise evict it; until backups are set up, the library page suggests them.
- Library lists are bounded (documented maximum counts of watchlist entries and progress entries, the oldest progress dropped first), so storage and backups can't grow without limit.
- **Merge rule** (used when restoring with "merge"): for each progress entry, the one with the later change time wins; on a tie, the larger position wins. Watchlist entries are the union of both, each keeping its earlier date added; settings come from the backup.

### Backups

A backup is one file holding the whole library (progress, watchlist, settings). The user picks a **backup folder** once; the app then writes backups there by hand ("Back up now") or automatically, and keeps the last few. Since it is an ordinary folder, a user who picks one their own sync tool watches (a cloud drive's folder, Syncthing) gets their backups on their other devices for free; the app does nothing special for it.

**The backup folder**

- Web: the File System Access API (`showDirectoryPicker({ mode: 'readwrite' })`). The folder's handle is kept in IndexedDB. Permission is checked with `queryPermission` before each use; when the browser has dropped it, the app asks again with `requestPermission` on the user's next press (it needs a user gesture), and shows that backups are paused until then. Browsers that offer persistent permission for installed apps keep it across visits.
- Android with a system folder picker: the Storage Access Framework (`ACTION_OPEN_DOCUMENT_TREE`), with the permission kept by `takePersistableUriPermission`. The folder's URI is kept in the app's settings, and a folder that disappeared or lost its permission is reported, never silently replaced.
- Android without a folder picker (many TVs: detected by no activity resolving `ACTION_OPEN_DOCUMENT_TREE`, never by a device check): the backup folder is the fixed `Documents/stargazing.tv/` folder of shared storage, written through `MediaStore` (Android 10 and later need no permission to write it; Android 9 and earlier take the storage permission, declared with `maxSdkVersion="28"`).
  - Since Android 11, an app can't see the files a previous install of itself left there. So that a reinstalled app finds its backups, on these devices only, the app asks for "All files access" (`MANAGE_EXTERNAL_STORAGE`): first a screen of ours explaining why, then the system's settings screen (`ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION`). It uses that access only to read, write and delete inside `Documents/stargazing.tv/`, never anywhere else; a test checks no other path is reachable through the plugin.
  - Refused, or a device without that settings screen: backups still work, and the settings page says a reinstall won't find the earlier ones.
  - On the first launch with an empty library, the app looks in `Documents/stargazing.tv/` (when it can read it) and offers to restore the newest backup found.
- All Android file operations go through our own Kotlin plugin, with instrumented tests: pick and persist a folder, list it, write atomically, read, rename, delete, the `Documents` fallback and its permission flow.
- On the web where the File System Access API isn't available (feature-detected, never guessed from the user agent), there is no backup folder: "Back up now" downloads the backup file, "Restore" opens a file, and automatic backups are shown as unavailable on this device, with the reason.

**Files**

- Name: `stargazing-backup-<UTC time, YYYY-MM-DDTHH-mm-ssZ>-<device id>.json`. The device id is 8 random characters drawn once per installation and kept in settings; it keeps backups of several devices sharing a folder apart. Names sort by time.
- Content: the backup format (see Formats): format name, version, the time it was made, the device id, and the library. Plain JSON, readable by the user: it holds what they watched, and the settings page says so.
- Writing is atomic: on the web through `createWritable()` (written to a swap file and committed on `close()`); on Android to a `.partial` file, then renamed. After writing, the app reads the file back and validates it; a backup that fails is deleted and reported, and never counts toward rotation.
- At most one backup is written at a time; a request while one runs waits for it.

**Automatic backups**

- Off by default; turned on in Settings once a folder is picked. The user chooses how often (every day the app is used, or every week) and how many to keep (default 10, from 1 to 100).
- The app has no background execution: an automatic backup runs while it is open, when one is due and the library has changed since the last backup, a few minutes after the last change (debounced), and when the page is hidden if one is due.
- Failures never interrupt the user: the backup status shows the last success and the error; after several failures in a row, a banner says backups are failing, with the action that fixes it (pick the folder again, grant permission, free space).

**Rotation**

- After each successful backup, the app lists the folder and deletes this device's oldest backups beyond the count to keep. It only ever deletes files whose whole name matches the backup pattern **with this device's id**: never another device's backups, never any other file, never a subfolder. Rotation never deletes the backup it just wrote. A failed listing or deletion is reported and retried next time; it never blocks the backup itself.
- A reinstall draws a new device id, so the backups of the earlier install are never rotated: the backup settings list every backup in the folder, and the user can delete any of them by hand, after confirming.

**Restore**

- Restore lists the backups found in the folder (newest first, all devices, with date, device id, and counts of progress and watchlist entries), or opens a file the user picks. Files are read with a size cap (a named constant) before parsing.
- The chosen backup is validated in full (format, version, every field, every id) before anything changes. The user then sees what it contains and chooses **merge** (the merge rule) or **replace** (the library becomes the backup's). Before a replace, the app writes a backup of the current library first, when a folder is set up.
- A backup of another format version is refused with a clear message naming both versions.

### The backend (Cloudflare Worker)

One Worker, for watch-together rooms only. It stores nothing outside the rooms and serves no pages.

- Routes are under a version prefix (`/v0/`): `POST /v0/rooms` (create a room) and `GET /v0/rooms/{code}/socket` (the room's WebSocket, routed to its Durable Object). Request bodies and socket messages are JSON, validated by a schema on arrival; a body or message over its size limit is refused before it is parsed. HTTP errors are `{ "error": { "code": "...", "message": "..." } }` with a stable `code` per case and the right status.
- CORS allows only our origins (the website's per environment, and the Android app's), only the methods each route uses, and only the `Content-Type` header. Every response carries `Cache-Control: no-store`. WebSocket upgrades check the `Origin` against the same list.
- Every operation that will ever return a list is paginated: a page size the caller chooses up to a server-side maximum, an opaque cursor to the next page, and a stable order. No offset paging, and no operation returns an unbounded list.
- Rate limits use Cloudflare's rate limiting binding (check it is available on the free plan before M8, and ask me if it isn't). Creating rooms and opening room sockets count per network (there are no accounts), with limits generous enough for a school or a mobile carrier sharing one address, documented with their reason.
- **Free plan budget**: every request and socket message counts against the day's free allowances, so the backend spends as few as it can. Socket keep-alive pings are answered by the WebSocket auto-response (`setWebSocketAutoResponse`), which neither wakes the room nor runs our code; nothing is polled; TURN credentials live long enough that refreshing them is rare; playback sync never goes through the backend. `docs/architecture/backend.md` estimates the requests a room costs per hour and how many rooms a day fit in the allowances.
- **When the day's allowance runs out**, the Worker or the room fails (Cloudflare's error responses). The app recognizes it and shows that watch together is unavailable until the allowances reset (midnight UTC, shown in the user's time); rooms already connected keep playing, since their sync runs over WebRTC, until their TURN credentials need refreshing.

### Watch together

A room lets a few people watch the same movie or episode in sync, each on their own device. It offers synced playback and the list of who is in the room, nothing else: no chat, reactions, voice or video.

**Vocabulary**: a *room* has one *host* (who created it) and *guests*; both are *participants*. The *room state* is what plays and where: the title (and season and episode), playing or paused, and the position at a moment of the host's clock.

**Overview**

1. The host creates a room (`POST /v0/rooms`) and gets its code and a host token.
2. Every participant opens the room's WebSocket, served by that room's Durable Object, and keeps it open for the room's lifetime.
3. A guest knocks with its display name; the host admits or refuses it.
4. Once admitted, the guest and the host negotiate a WebRTC connection through the socket, with TURN credentials the room gives to admitted participants only.
5. Playback sync runs over the WebRTC data channel; the socket stays for reconnections, credential refreshes and the host's presence.

**Topology and limits**

- Star topology: each guest has one WebRTC connection, to the host. The host is the authority for playback: it orders every change of the room state and sends it to everyone. There is no guest-to-guest connection.
- At most 8 participants, host included (a named constant, enforced by the room): each connection costs memory and CPU on the host, which may be a TV.
- One reliable, ordered data channel per connection, carrying small JSON messages. No media is ever sent over WebRTC: each participant's own player streams from CineSrc.
- A room lives at most 24 hours (an alarm of the Durable Object). It ends when the host closes it, or when the host's socket has been gone for 60 seconds. When it ends, the room closes every socket and deletes everything it stored.

**Room codes and invites**

- A room code is 12 characters of Crockford base32 (60 random bits from `crypto.getRandomValues`), shown in groups of four (`7KQ2-M9XD-4TJR`), and names the room's Durable Object (`idFromName`). The backend draws a new code if one is already in use.
- A code is typed on a TV with the on-screen keyboard; on other devices it travels as an invite link, `https://stargazing.tv/together/{code}`, which opens the Android app through Android App Links. The host's screen also shows the link as a QR code for phones in the same room.
- Anyone with the code can knock; nobody gets in without the host's admission. 60 random bits, the per-network limit on opening room sockets, and admission together make guessing a code useless.

**The Room Durable Object** (`backend/src/rooms/`)

- It uses the WebSocket Hibernation API, so an idle room costs no duration. Each socket's role and participant id are kept in its attachment, so they survive hibernation.
- **Host**: the creation response carries a host token (32 random bytes, base64url). The host sends it as the first message on its socket (never in a URL, so it never lands in a log); the room compares it in constant time (`crypto.subtle.timingSafeEqual`). A dropped host reconnects the same way.
- **Knock**: a guest's first message carries its display name and the protocol version. A different version is refused with a clear message to update the app. The room gives the guest a random participant id and forwards the knock to the host; the room holds at most a few pending knocks (a named constant) and refuses more.
- **Admission**: the host admits or refuses each knock (or turns on "admit everyone with the code" for the room's lifetime; off by default). An admitted guest receives its participant id, a rejoin token (32 random bytes, compared in constant time) to come back after a drop without knocking again, and its ICE servers.
- **Signaling relay**: session descriptions and ICE candidates (trickled) go through the room, which checks every message's schema and size (at most 16 KiB) and routes it only between the host and an admitted guest. Since only the room routes them, nobody else can inject the DTLS fingerprints that secure a connection.
- **Host controls**: the host can remove a guest (the room closes its socket and refuses its rejoin token from then on), close the room to new knocks, and choose who controls playback: everyone (the default) or the host only.
- **Limits**: each socket's messages are rate-limited; a socket that floods, or keeps sending invalid messages, is closed.
- The room stores only what hibernation and reconnection need (tokens, participant ids and their display names), never what is watched, and deletes it all when it ends.

**Connection and TURN**

- The room mints TURN credentials, through Cloudflare's credential API, only for the host and admitted guests, with a short TTL (documented), and sends fresh ones over the socket before they expire; the app applies them with `setConfiguration`. The TURN key id and secret are Worker secrets (`wrangler secret`), never in the repository, printed or logged.
- Every connection is relay-only (`iceTransportPolicy: 'relay'`): traffic goes through Cloudflare's TURN, so no participant ever learns another's IP address, and rooms connect on strict networks too. Room traffic is a few kilobytes. If TURN is unavailable, the app says watch together is unavailable; it never falls back to direct connections.
- WebRTC encrypts every data channel (DTLS) itself: our code implements no cryptography.
- A dropped connection reconnects automatically: the guest rejoins with its token and renegotiates through the socket.
- A configuration switch turns room creation off (the backend answers `503`, and the app shows watch together as unavailable): the kill switch if usage ever runs away. A Cloudflare usage notification is set below the free allowances; both are documented with their steps.

**Display names**

- Each participant picks a display name for rooms (1 to 32 characters, normalized to NFC, control and invisible formatting characters removed), stored in the device's settings, validated again by the room, and always rendered as text.

**Protocol over the data channel** (`packages/room-protocol/`)

- Every message is `{ type, ... }`, validated by its schema on arrival; an invalid message is dropped and counted, and a peer that keeps sending them is removed. Messages are at most 16 KiB, and the host rate-limits each guest's messages.
- Guest to host: `hello` (the protocol version), `request` (play, pause, seek, change of episode or title), `ping`, `status` (buffering, source used), `leave`.
- Host to guest: `welcome` (the room state and the participants), `state` (each new room state, with a `revision` that only increases), `participants`, `pong`, `closed`.
- Every change goes through the host: a participant's local action becomes a request, the host applies requests in arrival order (the latest wins) and sends the new state with the next revision; participants apply only states newer than the one they have. A guest whose request isn't allowed (host-only control) gets the room state applied again.

**Playback sync** (`app/src/lib/together/playback/`)

- **Clock**: each guest estimates its offset to the host's clock with `ping`/`pong` round trips (the samples with the shortest round trips kept, their median used), repeated every 30 seconds. The expected position at any moment is the state's position plus, if playing, the time elapsed on the host's clock since the state's moment.
- **Drift**: compared at each `timeupdate`. Under 0.3 s, nothing. Between 0.3 s and 2 s, the playback rate is nudged (`setPlaybackRate` to 1.05 or 0.95) until within 0.15 s, then back to 1. Over 2 s, a `seek`. The thresholds are named constants with tests.
- **Echoes**: commands we send make the player emit events too. Each command we send registers the event it expects, for a short window; a matching event is consumed silently. Any other `play`, `pause` or `seeked` (never `seeking`) is the user's own action in the player and becomes a request.
- **Buffering**: the player has no buffering event; a participant whose position stops advancing for 1.5 s while playing reports `buffering`, and catches up by seeking once it plays again. The room doesn't pause for one participant.
- **Same source**: CineSrc picks among several sources, whose cuts can differ. The host shares the source its player reports (`sourceused`), and guests load the player with `lastserver` and `prioritize=true`, so everyone uses the same one where possible; a participant on another source sees a notice that sync may be off.
- **Player settings in a room**: `autoskip` and `continueprompt` off for everyone; `autonext` on for the host only, whose `nextepisode` becomes the room's change of episode, followed by the guests' players; `t` set to the expected position when a guest's player loads.
- **Autoplay**: joining always ends with a press on a button (Join, or Admit for the host), so playback starts with a user gesture. The Android WebView is configured so media may start without a further gesture. Where a browser still blocks it, the participant sees a "Start" button that sends `play`.
- Each participant's own watch progress is saved as in solo playback.
- On Android, a room keeps working while the screen is on and the app is in front. The host is warned on leaving the app, and guests wait out the 60-second window described above.

### Web app (PWA)

- A web manifest with `display: "standalone"`, the app's name through the i18n layer at build time, regular and maskable icons, and `theme_color` / `background_color` taken from `horizon-design`'s exported token values, never literals.
- A service worker written with SvelteKit's own `src/service-worker/index.ts` (no extra dependency unless I validate one):
  - Pre-caches the app shell and the build's hashed assets, so the app opens offline and shows the library (with cached posters) and a clear offline state everywhere else. Backups work offline.
  - Caches artwork from the image routes in its own bounded cache (an entry count limit, oldest evicted first). Never caches API JSON beyond the browser's HTTP cache, and never touches the backend or the player.
  - A new version waits until the user accepts the update banner, then activates and reloads. Old caches are deleted on activation.
- The service worker is not registered in the Android build, which ships its assets inside the app.

### Android

- One Android package for phones, tablets and Android TV. The manifest declares both the `LAUNCHER` and `LEANBACK_LAUNCHER` categories, an `android:banner` (320 × 180), `android.hardware.touchscreen` and `android.software.leanback` as `required="false"`, and no locked orientation.
- Android App Links for `/together/*`, verified through `/.well-known/assetlinks.json` on the website.
- The app loads only its bundled assets: no `server.url` and no live reload in a release build, no remote code loaded at runtime, and the WebView may navigate nowhere but the app itself. External links open in the system browser.
- Cleartext traffic is forbidden by the network security configuration. WebView debugging is off in release builds. The only permissions are network access, installing updates (`REQUEST_INSTALL_PACKAGES`), and on devices without a folder picker the storage permissions described in Backups, each asked for only when its feature is used.
- The hardware back button (and a remote's Back key) goes through the native back event, so it works even while the player iframe has focus: it closes a dialog or menu first, then the player, then goes back in history, then exits from the home screen. In a room, leaving asks for confirmation.
- Fullscreen from the player, picture-in-picture where the device supports it, keeping the screen awake during playback, backups and restore, and watch together between a phone and a TV are tested on real devices or emulators before each release.
- The release build is signed with a key that is never in the repository, never printed and never logged. Android installs an update only if it is signed with the same key, so losing the key means every user must uninstall and reinstall: it is kept in two separate safe places, with the steps documented.

**Distribution and updates (sideload only)**

- No app store. The signed APK is published on the website (`https://stargazing.tv/download`, with the file under `/android/`), by the release recipe, as part of the Pages deploy. It stays under Pages' per-file size limit.
- The download page explains, for phones and for TVs, how to allow the install and where to find the app afterwards, through the i18n layer like every page.
- The app checks `https://stargazing.tv/android/latest.json` at start, at most once a day: the feed (format name and version, see Formats) gives the latest version code, version name, the APK's URL (on our origin only) and its size. A newer version is offered with a banner; nothing is downloaded or installed without the user's press. The download goes through our plugin, and the install through Android's `PackageInstaller`, which also refuses an APK not signed with our key.
- Version codes only increase; the release recipe refuses to publish one that doesn't.
- The web build ignores the feed; the PWA updates through its service worker.
- The web build has a browser target (`build.target` and a `browserslist` entry) set to the oldest Android System WebView we support, documented with the reason; TVs often run old ones. The floor is Chromium 111 (Tailwind 4 and `horizon-design`'s OKLCH tokens need it), and the Android app needs Android 8 (API 26, Capacitor's minimum). On an older WebView the app shows a plain page asking the user to update Android System WebView.

## Input, focus and navigation

The same interface must be fully usable with each input alone: touch, mouse, keyboard, D-pad remote, game controller.

- All input goes through `app/src/lib/input/`, which turns raw events into a small set of actions: `up`, `down`, `left`, `right`, `select`, `back`, `playPause`, `seekForward`, `seekBackward`, `menu`. Components react to actions, never to key codes or gamepad buttons.
- Keyboard and remote: arrow keys, `Enter`, `Escape` and the media keys (`MediaPlayPause`, `MediaFastForward`, `MediaRewind`), matched by `KeyboardEvent.key`, never by the deprecated `keyCode`. Android TV remotes arrive as these same keys in the WebView.
- Game controllers: the Gamepad API with the standard mapping (A selects, B goes back, the D-pad and the left stick move, with a dead zone). Polling runs on `requestAnimationFrame` only while a controller is connected and the page is visible. Held directions repeat after a delay, then accelerate. On Android, where a controller may also send key events, each press yields exactly one action; a test covers it.
- Focus navigation is spatial, through `@bbc/tv-lrud-spatial` (real DOM focus, configured with HTML attributes; pinned to an exact version since it is still `0.0.x`, and wrapped by the input module so nothing else imports it): directions move focus to the nearest focusable element that way, rows remember their last focused item, and focus is never lost (a removed element hands focus to its nearest neighbour). The library reads keys only, so the input module turns controller input into the same actions before handing them to it.
- Text entry (search, room codes, display names) works with an on-screen keyboard on TV. A room code field accepts any case, with or without dashes, and maps the letters Crockford base32 excludes as it specifies.
- Only real interactive elements take focus. No `tabindex` greater than 0, no click handler on a `<div>`.
- The focused element always scrolls fully into view, with room for its neighbours, and is clearly visible from three metres: the focus style comes from `horizon-design` and shows on `:focus-visible`, which keyboard, remote and controller focus all trigger, while a click or tap draws none.
- Inside the player, the iframe owns its controls for touch and mouse. For remote and controller, our own overlay sits on top: it maps actions to player commands (through the player state class, so a room sees them as the participant's actions) and keeps focus in our document, so `back` always reaches us. In a room, the overlay also shows the participants, pending knocks for the host, and the room's controls.
- No user-agent sniffing and no "is this a TV" check. The layout reacts to the viewport (container and media queries) and to the input in use. Large screens keep a safe area of 5 % on each edge for TV overscan.
- Targets are at least 48 × 48 CSS pixels; text stays readable at 10 feet on a 1080p screen at the TV breakpoints.

## What the interface shows

Everything a viewer wants to know, without clutter:

- **Home**: continue watching (with progress), the watchlist, trending movies and series, and top titles by genre.
- **Search**: movies, series and people, with results as the user types (debounced, previous request aborted).
- **Title page**: logo or title, backdrop, year, runtime, genres, content rating, IMDb, Rotten Tomatoes and Metacritic scores, synopsis and the Wikipedia summary (as plain text), directors, cast and crew (each to their person page), seasons and episodes with stills, air dates, synopses and per-episode progress (watched marks, the position reached), similar titles, where to watch it legally in the user's country, and **Watch together**.
- **Person page**: photo, description, birth and death, links to their public profiles, and their titles that can be played.
- **Watch together**: start a room from a title or the player, join with a code or a link, the waiting screen, knocks to admit, participants, host controls.
- **Settings**: autoplay next episode, skip intros, preferred quality, country for "where to watch", language, theme, display name for rooms, clearing the library.
- **Backups** (in Settings): the backup folder (pick, change, its status), "Back up now", automatic backups (on or off, how often, how many to keep), the last backup and any error, restore (from the folder's list or from a file, merge or replace).
- **About and privacy**: what the app is, which services it contacts and what each receives, that the library and backups stay with the user, the credits the services' licences require.
- **Download** (website only): the Android APK, its version, and how to install it on a phone and on a TV. In the Android app, an update banner when a newer version exists.

## Formats

- Every format we define and store or publish (IndexedDB records, backup files, the Android update feed) and every protocol we define (the room socket and data channel messages) carries a format name (or a `type`, for messages) and a version, starting at `0`; the backend's routes carry their version in their path. A reader refuses any version other than the one it writes, with a clear error naming both. In the app, a stored-data error is shown to the user with an action to clear the data or restore a backup; a protocol mismatch tells them to update the app (until the first public release; see Quality bar).
- Times are ISO 8601 strings in UTC on the device and in backups, milliseconds since the Unix epoch on the wire; durations and positions are in seconds.

## Security

- Secure by design: everything from outside a component (API responses, player messages, room and socket messages, backend requests, route parameters, backup files, local storage) is untrusted and validated at the boundary with a schema, then turned into our own types.
- A content security policy is set on every page through the `csp` option of SvelteKit's Vite plugin (hash mode, emitted as a `<meta>` tag), built from the configuration:
  - `default-src 'none'`; `script-src 'self'` plus SvelteKit's hashes; never `'unsafe-inline'` or `'unsafe-eval'` for scripts.
  - `connect-src` limited to `'self'`, the website's origin (the Android build's own origin is local, and it reads the update feed there), the streamx-api origin and the backend's origin (`https:` and `wss:`); `img-src` to `'self'` and the streamx-api origin; `frame-src https://cinesrc.st`; `worker-src 'self'`; `manifest-src 'self'`; `font-src 'self'`.
  - `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`, `upgrade-insecure-requests`.
  - A test reads the built `index.html` and checks the policy is there and exact. Pages also sends `frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` and a restrictive `Permissions-Policy`, from `app/static/_headers`.
- No `{@html}`, no `innerHTML`, no `eval`, no `new Function`. Text from outside (synopses, Wikipedia summaries, names, display names, backup contents) is always rendered as text.
- A URL from outside the app (a provider's `webUrl`, a profile link, a Wikipedia link) is parsed with `URL`, allowed only with the `https:` scheme, and opened in a new context with `rel="noopener noreferrer"` (the system browser on Android).
- The backup folder is written only through the paths described in Backups: file names are built by the app, never taken from outside; nothing outside the chosen folder (or `Documents/stargazing.tv/`) is ever touched, even with "All files access"; automatic deletion is limited to this device's backup files.
- The Android update feed is validated like any input; an APK URL outside our origin is refused, and installing relies on Android's own signature check against the installed app.
- The app holds no secret: its configuration is public. The project's secrets are the TURN key (a Worker secret), the Android signing key and the deploy credentials (CI secrets); none is ever in the repository, printed or logged.
- Tokens we create (host tokens, rejoin tokens) are 32 random bytes and compared in constant time. Randomness comes from `crypto.getRandomValues` or `crypto.randomUUID`, never `Math.random`.
- Never implement cryptography: transport security is TLS and WebRTC's DTLS.

## Privacy

- No telemetry, analytics, crash reporting or tracking of any kind, on any platform. Errors are shown to the user; nothing is reported anywhere.
- No accounts and no cookies. The library lives on the device and in the backups the user chooses to make, in the folder they choose; nothing about it is ever sent anywhere.
- A room keeps only its participants' display names, for its lifetime. In a room, the other participants see the display name and what the room plays; relaying hides every IP address.
- The backend logs no request data (no tokens, no IP addresses, no display names, no room codes), only its own errors. Cloudflare's aggregated Worker analytics (request counts, errors, CPU time) are the only measures, and are enough to size limits.
- The About and privacy page states plainly which services the app contacts and what each receives.

## Performance

- Budgets, checked in `just full` and in CI: the JavaScript loaded for the first screen (compressed), the largest route chunk, and a Lighthouse performance and accessibility run of the home and title pages on a mobile profile. The figures are in `docs/architecture/performance.md`; raising one needs my approval.
- Routes and heavy modules are loaded on demand: the player, the gamepad loop, the QR code, everything in `together/`, and backup and restore (except the small scheduler that decides an automatic backup is due).
- A backup is written without blocking the interface: serializing a full library stays within a frame budget measured under the reference throttling (below), or moves off the main thread.
- The backend stays within the Workers CPU limits of its plan: no heavy work per request, and each route's CPU time is measured in its tests' environment and documented.
- Animations use `transform` and `opacity` only, respect `prefers-reduced-motion`, and stay smooth on entry-level Android TV devices. With no such device to test on, the reference for every performance decision is Lighthouse's mobile profile (simulated slow CPU and network). A TV hosting a full room must keep playback smooth.

## Accessibility

- WCAG 2.2 AA everywhere: every control has an accessible name, images have alt text (decorative ones `alt=""`), headings are in order, colour contrast comes from `horizon-design`'s tokens, nothing depends on hover alone.
- Every icon-only control has `horizon-design`'s `Tooltip` naming its action through the i18n layer, and the same text is its accessible name.
- Live changes that matter (an error, saving off, a backup made or failing, a knock, someone joining or leaving a room, a new version) are announced through a live region.
- The end-to-end suite runs an automated accessibility check (axe) on every page, in light and dark themes.

## Dependencies

- Use libraries. Before writing any non-trivial piece of code, look for a maintained, safe library that does the job and propose it: writing our own is the choice to justify. Weigh each one: does it really save work, is it maintained and widely used, its licence, its size in the bundle and what it pulls in.
- I validate every dependency before it is added: ask me, with why you want it, its pros and cons, its size and what it replaces. `docs/dependencies.md` lists the validated ones and why each was chosen.
- Validated so far:
  - Framework: TypeScript, Svelte, SvelteKit, `@sveltejs/adapter-static`, Vite, Tailwind 4, `horizon-design`, `unplugin-icons` with the Mingcute icon set.
  - Android: Capacitor and its App plugin (back button, app links). The backup folder and updates use our own Kotlin plugin, not a third-party one.
  - App: Valibot (schemas, shared by the app and the backend), Paraglide (i18n) with `@inlang/plugin-message-format` loaded from `node_modules` (never from a CDN), `idb` (IndexedDB), `@bbc/tv-lrud-spatial` (spatial navigation).
  - Backend and tests: `wrangler`, `@cloudflare/vitest-pool-workers`, Vitest, Playwright, axe-core.
  - Tooling: ESLint, `typescript-eslint`, `eslint-plugin-svelte`, `@eslint/js`, `globals`, `eslint-config-prettier`, Prettier, `prettier-plugin-svelte`, `prettier-plugin-tailwindcss`, `svelte-check`, `@types/node`, and `@types/wicg-file-system-access` only while TypeScript's DOM types lack `showDirectoryPicker`.
  - Companions of the framework: `@sveltejs/vite-plugin-svelte`, `@tailwindcss/vite`, `@iconify-json/mingcute`.
  - Tests: `@vitest/browser-playwright` and `vitest-browser-svelte` (component tests in real Chromium), `@axe-core/playwright`, `lighthouse` (performance budgets).
- Anything else, including a library's companion package (an ESLint plugin, a Paraglide adapter), is asked for first.
- Libraries that make the code more correct or consistent (formatters, linters, type checkers, `cn` = `clsx` + `tailwind-merge`) are welcome; they are still asked for like any other.
- `horizon-design` is pinned to an exact version (no `^` or `~`). If the cleaner fix belongs in `horizon-design`, propose the change to the library rather than working around it in the app.
- Code shared by the app and the backend lives in `packages/room-protocol/`, never copied.
- Never patch dependencies (no `pnpm patch`, no vendored copies, no monkey-patching). The one exception: a pnpm `overrides` entry that moves a transitive dependency to a release fixing a security advisory, with a comment naming the advisory and when to remove it.
- `pnpm audit` runs in `just lint`, in CI and in a daily job. The project has no licence of its own and dependencies' licences aren't checked.

## Testing

- Cover unit, component, backend and end-to-end levels. Unit tests for every pure module: URL building, schemas and mapping, the TMDB filter, the player message protocol, progress rules, the merge rule, backup names, the backup schedule, rotation, room codes, the room protocol, the clock offset estimator, drift correction and echo suppression, input mapping, the cache.
- Tests never call the live services. API responses come from fixtures (recorded once from the real API, then checked in and read like code), served through Playwright's request routing. The player is a fake page served from a second local origin that speaks CineSrc's documented `postMessage` protocol and simulates playback, drift and stalls, so origin and source checks, sync and echoes are tested for real, including messages from a wrong origin or window and malformed payloads. Cloudflare's credential API is a local fake.
- Backups: the backup module works over a small folder interface, with an in-memory implementation in unit tests. Rotation is tested on folders that also hold other devices' backups, other files, look-alike names and subfolders, and must delete exactly the expected files; failures are injected at every step (write, read-back, listing, deletion, lost permission, full disk) and never lose the library or an earlier backup. End to end on Chromium, the browser's origin private file system stands in for the picked folder, through a test-only configuration the production build doesn't contain. The Android plugin has its own instrumented tests, on an emulator with a folder picker and on an Android TV emulator without one: the `Documents` fallback, with and without "All files access", the restore offered after a reinstall, and that no path outside the backup folder is reachable.
- Android updates: the feed's validation (a URL off our origin, a version code not newer, a malformed feed), the once-a-day check on a fake clock, and an install of a newer build over an older one on an emulator before each release.
- Backend tests run in the Workers runtime (`@cloudflare/vitest-pool-workers`) with real local Durable Objects: every route and room rule for what it accepts and what it refuses (a wrong host token, an unadmitted guest signaling, a removed guest rejoining, a full room, oversized and invalid messages, flooding, hibernation and wake-up, the room's end).
- Watch together end to end: two and three browser contexts, each its own participant (in `local`, connections may use direct candidates, through a test-only configuration the production build doesn't contain), covering create, join by code and by link, admission and refusal, removal, control by everyone and by the host only, episode change, a dropped and restored connection, the host leaving.
- A separate contract suite, run daily and never on pull requests, calls the live streamx-api and CineSrc embed URLs and checks that the responses still match our schemas, so upstream drift is noticed before users see it.
- Test expectations are hand-computed, never recomputed by the code under test.
- No test depends on the machine's load or on real time: fake timers for throttling, debouncing, timeouts, retries, key repeat, the backup schedule, the clock offset, drift, room alarms and TTLs; end-to-end steps wait for the event or state they expect, never a fixed delay. A test that must wait on real I/O (a real WebRTC connection) says why, with a bound set from measurements under load.
- The Android build is compiled in CI on every change, and a smoke test runs it on a phone emulator and an Android TV emulator before each release.

## Documentation

Everything is documented in detail, so that anyone new can understand any part of the project from the docs alone.

- **Language**: everything is in English (code, comments, docs, commits), and the interface ships in English only. Every interface string goes through the i18n layer, never a literal in a component, so languages can be added; dates, runtimes and numbers are formatted with `Intl` in the user's locale.
- **README.md** at the root and in `app/`, `backend/` and each package: what it is, how to install, configure, run, test and deploy it, and how its modules fit together. Setting up a new environment (the Cloudflare account, Pages project, Worker, TURN key, dashboard-only settings) is documented step by step.
- **docs/architecture/**: one page per area (data and the catalog client, the player and its protocol, the library and its formats, backups and restore, the backend, watch together with its rooms, signaling, protocol and sync algorithm, input and focus, the PWA, the Android shell, security and the content security policy, performance budgets), with diagrams (sequence diagrams for knocking, admission, negotiation, sync, and a backup with its rotation), the decisions taken and why. Pages change in the same commit as the code they describe.
- **The user documentation** explains backups in plain words: what a backup holds, picking a folder, using a synced folder to move the library between devices, restoring.
- **Every exported item**, and every non-obvious private one, has a TSDoc comment: what it does, its parameters and result, its failures, its invariants, and an example where it helps.

## Code style (all languages)

- Keep the code as simple as possible: the least code and the fewest concepts that do the job well. No speculative generality, no abstraction before there are two real uses, no options nobody asked for.
- Short functions, early returns, descriptive names, one vocabulary from code to interface to docs: a *title* is a movie or a series; the *library* is the watch progress, the watchlist and the settings; a *backup* is one file of the library in the *backup folder*, and *restore* brings one back; the *backend* is our Worker; a *room* has a *host*, *guests* and *participants*, and a guest *knocks* before being *admitted*.
- No cryptic or made-up abbreviation in a name we choose (files, directories, types, functions, variables, props, CSS custom properties, i18n keys, message types, error codes, recipes). Standard ones every developer reads at once are fine: `id`, `url`, `uri`, `api`, `ui`, `db`, `config`, `env`, `args`, `params`, `min`, `max`, `info`, `docs`, `i18n`, `html`, `css`, `json`, `tv`, `tmdb`, `imdb`, the protocol names (WebRTC, ICE, SDP, STUN, TURN, DTLS), and unit symbols (`ms`, `px`, `KiB`). These are always spelled out: `error` (not `err`), `event` (not `e` or `evt`, except a one-line arrow function's argument), `context` (not `ctx`), `request` and `response` (not `req`, `res`), `message` (not `msg`), `button` (not `btn`), `index` (not `idx`, `i` only as a short loop counter), `element` (not `el`), `previous` (not `prev`), `current` (not `curr`), `number` or `count` (not `num`), `position` (not `pos`), `parameter` (not `param`), `configuration` (not `cfg`), `connection` (not `conn` or `pc`), `directory` or `folder` (not `dir`), `temporary` (not `tmp`), `Durable Object` (not `DO`), Storage Access Framework (not `SAF`). Names imposed by code we don't own (DOM, WebRTC, Workers and Android APIs, a library's API, the services' fields) stay as they are.
- Small files with one purpose each, grouped by responsibility, never by kind.
- Every source file (TypeScript, Svelte, CSS, scripts, Kotlin in the Android project) starts with a header saying what the file is for, what it owns and how it fits into the project: a top `/** … @module */` comment in TypeScript, `<!-- @component … -->` in Svelte, a file comment in Kotlin. Generated files and formats without comments (JSON, lockfiles) are exempt.
- Comments inside code explain *why* (a hidden constraint, an invariant, an upstream bug link), never *what* the next line does.
- No separator or banner comments. If a file needs sections, split it.
- No commented-out code; git remembers.

## TypeScript

- `tsconfig` has `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noImplicitReturns`, `noFallthroughCasesInSwitch`, `noPropertyAccessFromIndexSignature`, `verbatimModuleSyntax` and `erasableSyntaxOnly`.
- ESLint runs `typescript-eslint`'s `strictTypeChecked` and `stylisticTypeChecked` presets plus `eslint-plugin-svelte`, with warnings as errors.
- No `any`, explicit or implicit. Data from outside is `unknown` until validated.
- No type assertions (`as`), except `as const`; no non-null assertions (`!`). Narrow with checks or validate with a schema instead. Lint enforces both.
- No `enum` and no `namespace`: closed sets are unions of string literals; values with variants are discriminated unions.
- Every `switch` over a union is exhaustive, ending in a `default` that assigns the value to `never` (`switch-exhaustiveness-check` in lint). No catch-all branch that hides a new variant.
- Expected failures are returned as values; exceptions are for bugs. Never throw a string or a plain object; `catch` narrows its `unknown` before use. One failure semantics per operation: best-effort (skip and report each failing item, as rotation does) or fail-fast (stop at the first error, as writing a backup does), never a mix.
- No floating promises: every promise is awaited, returned, or explicitly handed to an error handler (`no-floating-promises`, `no-misused-promises`). Every async operation that can outlive its screen takes an `AbortSignal`; every listener, timer, socket, file handle and peer connection has a matching cleanup that always runs.
- `readonly` and `ReadonlyArray` for data that isn't mutated; domain types are immutable.
- Branded types for semantically distinct primitives (`ImdbId`, `TmdbId`, `RoomCode`, `ParticipantId`, `DeviceId`, `Seconds`), created only by their validating function.
- `undefined` for absence, not `null` (except where a DOM, WebRTC or Workers API imposes `null`); no sentinel values (`-1`, `""`).
- Named exports only; no default exports outside the places a framework requires them (the Worker's entry point, SvelteKit's files). Imports at the top of the file; dynamic `import()` only for on-demand loading.
- `const` by default; no `var`; `===` always.
- Every suppression carries a reason: `// eslint-disable-next-line <rule> -- <reason>` (never file-wide, never without a rule name) and `// @ts-expect-error <reason>`, never `@ts-ignore`. Unused suppressions fail lint.
- No `console.log` in committed code; `console.error` and `console.warn` only through one logging module per program, silent in the app's production builds, and in the backend limited to errors without request data.

## Svelte

Svelte 5 in runes mode everywhere. Training data is full of Svelte 4, so check every Svelte change against these rules. Most of them come from the official [Svelte best practices](https://svelte.dev/docs/svelte/best-practices).

### Tooling

- When unsure about Svelte 5 or SvelteKit syntax, read the official docs instead of guessing: `pnpm dlx @sveltejs/mcp list-sections`, then `pnpm dlx @sveltejs/mcp get-documentation "<section>,<section>"`.
- Run `pnpm dlx @sveltejs/mcp svelte-autofixer <file>` on every `.svelte`, `.svelte.ts` and `.svelte.js` file you change. Fix everything under `issues` until it is empty; `suggestions` are heuristics, so apply each one or consciously reject it.

### Reactivity

- Runes only: `$state`, `$derived`, `$effect`, `$props`, `$bindable`. No `export let`, `$:`, `$$props` or `$$restProps`. Runes are compiler keywords; never import them.
- Use `$state` only for values that must be reactive. Use `$state.raw` for large objects that are replaced rather than mutated, such as API results.
- Compute values from state with `$derived` (`$derived.by` for multi-statement logic), never with `$effect`. Props are values that change: anything computed from a prop is `$derived`.
- `$effect` is a last resort and never sets state. Use event handlers for user interaction, `{@attach}` to sync with the DOM (the player iframe, focus management, the gamepad loop), `createSubscriber` for external sources (the room socket, peer connection state), and `$inspect` for debugging. An effect that subscribes or allocates returns a cleanup function.
- Shared reactive state is a class with `$state` fields in a `.svelte.ts` module, provided through context (`createContext`), not a store and not module-level state.

### Templates and components

- Event attributes (`onclick={...}`), not `on:click`. Components take callback props, not `createEventDispatcher`. Use `<svelte:window>` and `<svelte:document>` for global listeners (keys, messages, visibility), not `onMount` or `$effect`.
- Snippets and `{@render}`, not `<slot>`, `$$slots` or `<svelte:fragment>`.
- `{@attach}`, not `use:` actions. Pass arrays or objects to `class` instead of `class:` directives. Render dynamic components directly instead of `<svelte:component>`.
- Every `{#each}` is keyed by the item's identity (an `ImdbId`, an episode's season and number, a participant id, a backup's file name), never by index, except for fixed-length placeholders (loading skeletons), where the index is the key.
- `{#key}` unmounts everything inside it: use it only to replay a transition or reset a component's state (the player when the title changes).
- Pass values to CSS with `style:--name={value}`. Style child components through CSS custom properties; `:global` only as a last resort.
- Never use `{@html}` (see Security).

### Styling and design

- Every interface element comes from `horizon-design` first. When it has nothing that fits, propose a maintained library restyled to its tokens, and build a component ourselves only when nothing fits.
- Style with Tailwind utilities and `horizon-design` tokens. No colour is hardcoded: no colour literal (hex, `rgb()`, `hsl()`, `oklch()`, a named colour) in CSS, a `style` attribute, an SVG attribute or a Tailwind arbitrary value, and no class of Tailwind's default palette. `transparent`, `currentColor` and the CSS-wide keywords are allowed. A colour needed outside CSS (the manifest, the `theme-color` meta tag, the player's `color` parameter, the Android splash screen) takes its value from the token data `horizon-design` exports, for each theme. Artwork and posters carry their own colours.
- Light and dark themes follow the system, with an override in settings.
- Icons come from the Mingcute set through `unplugin-icons` (`import Icon from '~icons/mingcute/…'`); no other icon source and no inline `<svg>` markup. Any other graphic is an asset file referenced by its path.
- Focus rings show on `:focus-visible` (Tailwind's `focus-visible:`), never on `:focus`.

### SvelteKit

- Read page state from `$app/state`, not `$app/stores`.
- Public data a route needs is read in its `load` function through the catalog client; on-device and live data (the library, backup status, the player, the room) lives in state classes created by the page or the layout, never read in `onMount` or an `$effect`.
- Route parameters (ids, room codes) are validated with SvelteKit param matchers (`src/params/`) and again by the module that uses them; an invalid one shows the not-found page.
- Navigation keeps the user's place: going back restores scroll position and the focused element, on every input.

## Roadmap

Milestones, in order. Each is one branch, reviewed at its level (Workflow, step 3) before it is merged. A checkpoint after M4 and another after M8: one more reviewer audits everything merged since the previous checkpoint, handled as at level 2.

| Id | Milestone | Review level |
|---|---|---|
| M1 | **Foundation**: pnpm workspace, justfile, linters and type checks, CI, SvelteKit single-page app with `horizon-design`, i18n, themes, content security policy and its test, Cloudflare Pages deploys per environment | 2 |
| M2 | **Catalog and pages**: the streamx-api client (schemas, cache, retries, the TMDB filter), home, search, title and person pages, settings, about | 2 |
| M3 | **Input and focus**: actions from keyboard, remote and controller, spatial navigation, on-screen keyboard text entry, TV layout and safe area | 2 |
| M4 | **Player and library**: the CineSrc player and its protocol, the remote overlay, watch progress, watchlist, continue watching, the merge rule | 1 |
| M5 | **PWA**: manifest, service worker, offline state, update flow | 2 |
| M6 | **Android**: the native shell, TV launcher and banner, back button, app links, release signing and the key's safekeeping, the download page, the update feed and in-app updates, phone and TV smoke tests | 1 |
| M7 | **Backups**: the backup format, the backup folder on the web (File System Access API, permissions) and on Android (our plugin: Storage Access Framework, the `Documents` fallback and "All files access" on TVs without a picker), the download and open-file fallback, "Back up now", automatic backups, rotation, restore with merge or replace, the restore offered after a reinstall, status and errors | 1 |
| M8 | **Watch together**: the backend (routing, CORS, errors, limits), room creation, the Room Durable Object (host token, knocks, admission, signaling relay, rejoin, limits, alarms), TURN credentials and the kill switch, relay-only connections, the data channel protocol, clock offset, drift correction, echoes, same source, the multi-context end-to-end suite | 1 |
| M9 | **Release hardening**: performance budgets under the reference throttling, the accessibility audit, the privacy page, device testing of every feature on phone, tablet, TV and desktop, the release process | 2 |

## Decisions waiting on me

Add each new open decision here, and ask me about it before the milestone that needs it.

- **"Where to watch" country default** (M2): the region of the device's locale, with a fallback country to settle.
- **TURN key** (M8): who creates it and how it reaches the Worker secrets.
- **Rate limiting binding** (M8): to be checked on the free plan before M8.

Settled, for reference (each is described where it applies): the name `stargazing.tv` and the domain `stargazing.tv`; Cloudflare's free plan only; one `production` environment, deployed by CI on every merge to `main`; streamx-api's public instance; Android distributed only as a sideloaded APK from the website; on TVs without a folder picker, backups in `Documents/stargazing.tv/` with "All files access" asked only there; the validated dependencies listed under Dependencies; the interface in English only; Chromium 111 and Android 8 as the minimums; the QR code from `horizon-design`; no project licence and no licence check; the performance budget figures in `docs/architecture/performance.md`; Lighthouse's mobile profile as the performance reference.

Settled about how we work:

- The GitHub repository `rayan-mazouz/stargazing.tv` is private. Each milestone is one pull request, merged once CI passes.
- The Cloudflare API token is entered by me in a private prompt and piped straight into the GitHub secret `CLOUDFLARE_API_TOKEN` (the account id is the repository variable `CLOUDFLARE_ACCOUNT_ID`); no agent sees or stores it.
- Changes wanted in `horizon-design` are opened as detailed issues on `play-horizon/horizon-design` (never pull requests); I implement them and say when a release has them.
- New settings default to: autoplay next episode on, skip intros off, quality automatic.
- The logo, app icons, favicon and Android TV banner are designed in the repository, as finished artwork.
- The Android signing key lives in two places: the GitHub secret CI signs releases with, and a copy of the keystore file I keep on my desktop.

## Pre-commit and pre-push checklist

- [ ] `just lint`, `just check` and `just test` pass before every commit, and `just full` before a milestone is merged
- [ ] The review of the change's level (Workflow, step 3) run to its end, unless it is a small documentation-only edit
- [ ] Works with touch, mouse, keyboard only, D-pad only and a controller; focus is always visible and never lost; Back always works
- [ ] Docs updated; every new file has a header; every new or changed exported item, and every non-obvious private one, has a TSDoc comment
- [ ] No leftovers: replaced code removed, nothing left unused, no mentions of earlier versions
- [ ] Everything from outside validated at the boundary; no `any`, no `as` (except `as const`), no `!`
- [ ] No title without a TMDB id reaches the interface
- [ ] Player messages checked for origin and source, commands posted to the exact origin; sandbox and permissions unchanged
- [ ] Backups: atomic writes checked by reading back; rotation deletes only this device's backup files; restore validates everything before changing anything
- [ ] Room connections relay-only; socket and data channel messages validated, sized and rate-limited; rooms store nothing about what is watched
- [ ] No new external service, no new origin in the content security policy, no telemetry; no secret in the repository, a log or an output
- [ ] Every new dependency validated by me and listed in `docs/dependencies.md`
- [ ] Every interface string through i18n; no hardcoded colour; icon-only controls have a tooltip
- [ ] Svelte files pass `svelte-autofixer`; runes only, no Svelte 4 syntax
- [ ] No cryptic or made-up abbreviation in a name
- [ ] Comments say why; suppressions carry a reason; no commented-out code, no separator comments
- [ ] One focused change; `TYPE: summary` subject under the limit, body only if needed, no AI attribution or authorship
