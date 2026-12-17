# Instructions for any AI coding agent working in this repository (Claude Code, Codex, Cursor, Copilot, Gemini, etc.).

## What we are building

**stargazing.tv**: a movie, series and anime streaming app, free to use, with no account and no sign-in. One SvelteKit code base, bundled into native apps:

- **Desktop**: an Electron app for Windows, macOS and Linux, each offered as an installer (see Distribution).
- **Android**: a native Android app (package `tv.stargazing.app`), one APK for phones, tablets and Android TV, Android 8.0 (API 26) or later.

It is not a website and not a web app: the SvelteKit app only runs inside these shells. A small static **website** at `https://stargazing.tv` presents the app, offers the downloads, and opens invite links.

The name is written `stargazing.tv` in the interface, and `stargazing` where an identifier needs a plain word (file names, package names).

The app is fully responsive and works with every input on every platform: touch, mouse, keyboard, TV remote (D-pad) and game controller. Nothing is "the TV version": the layout reacts to the screen and the input, never to the device.

Four features shape everything else:

- **Browse**: movies, series and anime, with everything a viewer wants to know about a title, from TMDB.
- **Watch**: our own player, playing the streams telescope finds, with subtitles, skipping of intros and outros, the next episode, picture-in-picture, and downloads to watch elsewhere.
- **Library**: watch progress (what was watched, and where each movie or episode stopped), a watchlist and settings, saved on the device only, with **backups** to a folder the user picks, made by hand or automatically, keeping the last few.
- **Watch together**: a room where a few people, each on their own device, watch the same title in sync, through a room on our backend.

### External services

The app talks to exactly these services, and adding any other needs my approval:

| Service | Used for |
|---|---|
| **TMDB** (`https://api.themoviedb.org/3`, images from `https://image.tmdb.org`) | All metadata and artwork: catalogs, search, title details, seasons and episodes, ratings, cast and crew, people, recommendations, images. Called from the app directly, with the public API key built into the app |
| **telescope** (`packages/telescope/`, our own stream lookup library) and the services it calls | Streams (the stream API `api2.wing.st` and the stream hosts it hands out, whose domains change; for anime, MegaPlay `megaplay.buzz`, its sources and embed pages, and the stream, caption and thumbnail hosts it hands out, whose domains change too), subtitles (`subs2.wing.st`, and the subtitle files it lists), skip times (TheIntroDB, `api.theintrodb.org`); for Rigel, Castle's film API (`api.hlowb.com`, `api.fstcy.com`) and the stream, caption and thumbnail hosts it hands out, whose domains change; for Capella, KissKH's API (`kisskh.co`) and the stream and subtitle hosts it hands out, whose domains change. Daily maintenance alone reads the two anime lists on GitHub (Anime-Lists' `anime-list-master.xml`, Kometa's `anime_ids.json`) its bundled anime mapping is generated from |
| **YouTube** (`https://www.youtube-nocookie.com`, its embedded player) | Trailers, from the videos TMDB lists for a title, in a sandboxed iframe |
| **Hugging Face** (`https://huggingface.co`) | Never called by the app or CI: the by-hand `just generate-search-model` downloads the search's embedding model (Model2Vec's potion-base-4M) at a pinned revision, to convert it into a file the app bundles |
| **Cloudflare Pages** | The static website at `stargazing.tv` (static files only, no Pages Functions) |
| **Cloudflare R2** (one public bucket, served at `https://download.stargazing.tv`) | The desktop and Android builds, the release manifest and the update feeds (Pages refuses files over 25 MiB), unlisted under a secret app path, and the invite pointers that lead the website's download page to them. It holds the latest release and the one it replaced. The app's shells download from it; the app's pages never call it; the website's download page reads a pointer and the manifest |
| **Cloudflare Workers** | **The backend** at `api.stargazing.tv`: one Worker that creates watch-together rooms and routes their sockets |
| **Cloudflare Durable Objects** | One object per watch-together room: joining, ordering the room's playback changes and keeping its clock, over WebSockets |

No database of ours, no accounts, no analytics, error tracking, ads, fonts or scripts from a CDN, social embeds (the trailer player is the one embed).

Everything we run is on Cloudflare's **free plan**, and stays there: design every backend feature to fit the free allowances (100,000 Worker requests a day for the whole account, the free Durable Object allowances, 10 ms of CPU per request), and degrade gracefully when they run out for the day. Anything that would need a paid plan is a question for me.

R2 is the exception to "degrade gracefully": it has no hard stop. Its free allowances are 10 GB of storage, 1 million Class A operations (writes, listings) and 10 million Class B operations (reads) a month, and egress is free; past them, R2 bills the payment method on file. Every update check of every installed app reads a feed, so every `.json` and `.yml` file of the download domain (the feeds, the release manifest and the invite pointers) is cached at Cloudflare's edge by a Cache Rule that `just deploy` keeps in place (`scripts/download-cache-rule.ts`), matched by extension so it never names the app path: the edge keeps a file 2 hours (the free plan's shortest override), the apps 5 minutes, and each release purges what it changed. Each edge location then reads a feed from the bucket at most once per cache lifetime, which keeps reads far below the allowance. The apps ask for the feeds at plain addresses (the desktop shell's own electron-updater provider drops the random `noCache` query the generic one adds, which would miss the cache every time); only the release recipe, Daily maintenance and the website's download page read past the cache, with a query string of their own. A Cloudflare usage notification is set below each R2 allowance, and the zone's Bot Fight Mode stays off (it refuses electron-updater, the Android app's feed requests and CI as bots, and the free plan can't scope it to one hostname): both dashboard-only steps documented in the README.

## Working with me

- When I tell you a preference, rule, or fact about the project, ask whether I want it added to this file.
- When a decision is mine to make (a dependency, a new external service, a paid plan, a security or privacy trade-off, a product choice this file doesn't settle), ask me directly and wait. Don't pick for me and mention it later. Open ones are listed under "Decisions waiting on me" at the end.

## Quality bar

- All code must be professional grade. Assume the app serves millions of people on cheap phones and slow TVs: everything must be robust, fast, accessible, private and secure to the highest standard. No shortcuts, no "good enough for now".
- The one exception, until the first public release: backward compatibility. No data matters yet, on any device or in any backup. Breaking changes are fine: no migrations of stored data, no readers of older backups, no legacy code paths, no compatibility shims, no old protocol versions kept alive, unless I ask for one. After the first public release, every change to a stored format or a protocol comes with its migration or its new version (a user restores old backups; installed apps update late), and I decide when that starts. This exception covers compatibility only; it never lowers the quality bar.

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
   - `just check` (`svelte-check` and `tsc` over the app, the desktop shell, the website and the backend, tests included)
   - `just test` (the unit tests of the app, the desktop shell and the packages, the backend's tests in the Workers runtime)

   CI runs these three on every pull request. `just full` adds the end-to-end suites, the packages of every target the machine can build (see Distribution), and the performance and accessibility budgets. Those are written late, in M11, once most of the app exists; from then on `just full` runs in CI and before every merge but Daily maintenance's (see Daily maintenance).
3. Review **once per milestone** of the roadmap (outside the roadmap: once per batch of work you're about to push), over the milestone's whole change, before it is merged into `main`. Every reviewer is fresh and independent: a sub-agent if your tool supports one, otherwise a new session with no prior context. Worth fixing means a bug, a security or privacy problem, a risk of losing the user's data, an accessibility failure, a broken rule of this file, or a contradiction between code, docs and roadmap. Style, wording and taste are nitpicks, and reviewers are told so. The roadmap gives each milestone its level:
   - **Level 1** (watch together, and the final audit of the whole app in M11): a reviewer audits the whole change and you address its findings; each new reviewer then audits only the fixes of the round before, until one comes back with nothing worth fixing.
   - **Level 2** (the shells, the player and streams, backups, updates): one reviewer audits the whole change and you address its findings; one more reviewer checks those fixes, and you address what it finds.
   - **Level 3** (everything else): one reviewer audits the whole change, and you address its findings.

   Fix commits stay on the branch. Once the review has ended, rebase on `main`, run the checks, and **squash-merge** the milestone's pull request once CI passes: one commit on `main` per milestone, with a `TYPE: summary` subject like any commit. Merge one milestone at a time, then delete its branch locally and on the remote. `main` is never rewritten. Skip the review for documentation-only edits and for the automatic merges of Daily maintenance.
4. Keep documentation up to date in the same change as the code.
5. Delete every branch you no longer need, locally and on the remote.
6. The website, the builds, the backend and the Cloudflare configuration are deployed only from the repository, through `just` recipes and CI. Nothing is ever changed by hand in the Cloudflare dashboard, except the dashboard-only settings the docs list, each with its exact steps.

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
  | `BUILD` | Changes to the build system, the desktop or Android packaging, or dependencies |
  | `CI` | Changes to CI configuration files and scripts |
  | `CHORE` | Other changes that don't modify source or test files |

- Keep the subject, prefix included, under 50 characters (hard cap 72).
- Add a body only when the change needs explaining (non-obvious why, breaking change, tricky trade-off). Keep it brief.
- One commit = one focused change. Formatting fixes, dependency bumps and features travel separately.

### Justfile

Every recurring command (dev servers, builds, desktop and Android builds and installs, tests, lint, deploys, releases) is a `just` recipe. Prefer adding a recipe over documenting a raw command.

Running `just` alone lists the recipes in file order. Only the everyday recipes (`list`, `dev`, `lint`, `check`, `test`, `full`, `android`, `deploy`, `release`) are listed, each with a one-line doc comment; every other recipe is `[private]`.

## Stack

- TypeScript (strict) everywhere: the app, the desktop shell, the website and the backend. pnpm workspaces, pnpm pinned through `packageManager`.
- App: Svelte 5, SvelteKit 3 (configured through its Vite plugin in `vite.config.ts`; the `#lib` import alias; `$app/env` and `$app/env/public`, never the deprecated `$env/*`, `$app/environment` or `$app/stores`), `adapter-static`, Vite, Tailwind 4, `horizon-design` for every interface element, with its icons (Mingcute through `unplugin-icons`) and tokens.
- Streams: telescope, our own workspace package (`packages/telescope/`), whose only runtime dependency is Valibot. Playback: hls.js on Media Source Extensions, in our own player.
- Desktop: Electron, packaged and updated with electron-builder and electron-updater.
- Android: Capacitor, a native shell around the static build, with its App plugin and one plugin of our own in Kotlin (stream proxy, picture-in-picture, writing downloaded files, backup folder, app updates).
- Website: a second SvelteKit project, prerendered with `adapter-static`, in English (through the i18n layer, so a language can be added), sharing `horizon-design` and the i18n layer.
- Backend: one Cloudflare Worker with a Durable Object class, configured in `wrangler.jsonc`.
- Spatial navigation: `@bbc/tv-lrud-spatial`. QR codes: `horizon-design`'s `QrCode` component.

## Repository layout

Grouped by responsibility, never by kind (no `components/`, `utils/`, `helpers/`, `types/` directories):

```
app/                    the SvelteKit app, bundled into the desktop and Android apps
  src/
    lib/
      catalog/          TMDB client: requests, schemas, mapping to domain types, filters (unaired, specials, anime), cache
      streams/          telescope behind our types: stream lookup, provider choice and fallback, subtitle lists, skip times
      player/           the player: playback engine (hls.js), controls, time display, quality, audio tracks, skip, next episode, fullscreen, picture-in-picture
        subtitles/      subtitle files: fetching, parsing, rendering, style settings
        thumbnails/     seek preview thumbnails, from the provider's thumbnail sprites
      downloads/        downloading a movie or episode to a file, through the shell: queue, progress, pause, resume
      trailers/         the trailer dialog and its YouTube player
      platform/         the typed bridge to the shell (desktop IPC or the Android plugin): stream proxy, downloads, backup folder, updates, picture-in-picture, deep links, external links
      input/            keyboard, remote and controller handling turned into actions; focus navigation
      library/          on-device data: watch progress, watchlist, settings; storage, merge rule
        backup/         backup files: format, the backup folder, schedule, rotation, restore
      recommendations/  the home page's recommendations, made on the device from the library and TMDB's recommendations
      updates/          the update state and banner (the shell checks, downloads and installs)
      effects/          visual effects: the setting, and the frame-rate watch that reduces them on slow devices
      backend/          the typed client of the backend's room routes and socket
      together/         watch together
        socket/         the room socket: joining, reconnection, sending requests
        clock/          clock offset to the room
        playback/       applying the room's playback state to the local player
        room/           room state class, participants
      search/           search: the query's understanding on the device (rules, concepts, the embedding model) and the interleaved results
      home/ browse/ title/ person/ settings/
      shell/            app frame, navigation, offline and update banners, error pages
      i18n/             message catalog and formatting of dates, runtimes and numbers
      configuration/    the public configuration's validation, and the content security policy built from it
    routes/             SvelteKit routes, thin: they compose the modules above
    params.ts           route parameter matchers
  android/              the native Android project, with our plugin
  scripts/              the app's build-time scripts: artwork, messages, budget checks
  tests/                end-to-end suites, fixtures, the fake stream host
desktop/                the Electron shell
  src/
    main/               window, the app protocol and the stream proxy, IPC handlers, deep links, updates, downloads, backup folder
    preload/            the typed bridge exposed to the app through contextBridge
  electron-builder.config.ts
website/                the static website (English): landing, download, invite links, .well-known/assetlinks.json
backend/                the Cloudflare Worker
  src/
    http/               routing, CORS, body limits, errors
    rooms/              room creation, the Room Durable Object: joining, ordering changes, the room's clock
    rate-limits/        limits per network
  tests/
  wrangler.jsonc        environments: local, production
packages/room-protocol/ room codes and the room socket's message schemas, shared by the app and the backend
packages/telescope/     streams, subtitles and skip times by TMDB id, its bundled `crush.wasm` and anime mapping, and the live provider check
packages/bridge/        the IPC contract between the app and the desktop shell (channel names and their schemas), shared by both
packages/stream-proxy/  the stream proxy's rules and conformance cases, as data: the desktop shell reads them, Android's tests hold its Kotlin to them
scripts/                repository scripts: convention checks, deploys, releases
docs/                   architecture pages, dependency list, user documentation
```

## Architecture

```
          ┌──────────────── device (desktop app or Android app) ─────────────────┐
          │  app (SvelteKit, in Chromium) ── player (hls.js) ── stream proxy ────┼── stream hosts
          │   └── backups ──> a folder the user picked        (shell, native)    │
          └──┬──────────────┬─────────────────┬────────────────────┬───────────┘
             │              │                 │
           TMDB     telescope's APIs     backend Worker
                    (streams, subtitles, └─ Durable Object per room ── other participants' sockets
                     skip times)
```

### The app inside its shells

- The app is a single-page SvelteKit build (`ssr = false` in the root layout, `adapter-static` with `fallback: 'index.html'`), bundled into each shell. It is never served from the network.
- **Desktop**: Electron loads it from a privileged, secure, standard custom scheme (`app://stargazing/`), served by `protocol.handle` from the packaged files, so it has a stable origin of its own for IndexedDB and the content security policy. **Android**: Capacitor serves it from `https://localhost`.
- `load` functions (`+page.ts`, `+layout.ts`) fetch public data for the route through the catalog client, with SvelteKit's `fetch` and the `AbortSignal` navigation gives them. No `+page.server.ts`, no `+server.ts`, no form actions.
- Configuration is build-time only: public, static variables declared and validated in `src/env.ts` and read from `$app/env/public`: `PUBLIC_TMDB_API_KEY` (public by design: TMDB keys identify the app, not a user), `PUBLIC_WEBSITE_ORIGIN` (`https://stargazing.tv`; invite links), `PUBLIC_DOWNLOAD_ORIGIN` (`https://download.stargazing.tv`, an `https:` origin only; the only place an update may be downloaded from; the app path under it is a secret, never configuration: the release's build reads the CI secret `DOWNLOAD_APP_PATH` and writes it into the desktop bundle (`download.json`) and the APK (`BuildConfig.DOWNLOAD_APP_PATH`), and a build without it, development and tests included, has no updates; see Distribution and updates) and `PUBLIC_BACKEND_ORIGIN` (`https://api.stargazing.tv`). The content security policy is generated from the same values, so they can't drift.
- Two environments: `local` (the backend in `wrangler dev` with local Durable Objects; what `just dev` and every test use) and `production` (the website and the Worker's production environment, and the R2 bucket, on the free Cloudflare account). There is no staging environment. The website and the backend deploy from CI on every merge to `main`, after `just full` passes; builds are published only by a release (see Distribution). The domain's DNS is on Cloudflare, configured as documented.

### Data: TMDB

- One module, `app/src/lib/catalog/`, talks to TMDB. No other code builds its URLs or reads its responses. Requests carry the API key and `language=en-US`.
- Every response is `unknown` until a schema validates it at the boundary, then it is mapped to our own domain types (`TitleSummary`, `TitleDetails`, `Season`, `Episode`, `Person`, …). Components never see the API's raw shapes. Optional fields are optional in our types, and the interface hides a section whose data is missing instead of showing an empty or broken one.
- Titles are keyed by their TMDB id and kind (`movie` or `tv`), the ids telescope, TheIntroDB and our library use.
- **Anime** are series and movies like any other: the Anime section lists TMDB's animation titles tagged with TMDB's "anime" keyword, and a title page shows the same information as any other title.
- **Nothing unaired is shown.** A movie is shown only once its primary release date (its earliest release anywhere) is today or earlier, in lists and on its page alike (TMDB's status isn't used: list items don't carry it); the app uses no region anywhere: everything is in English, and release rules are global; a series only once its first episode has aired; an episode only once its air date is today or earlier. Seasons are the exception, by the owner's decision (better to show a season early than to hide an aired one; TMDB's season dates are unreliable, One Piece's have none): a season shows whenever TMDB lists it, except the season of TMDB's latest episode while none of its episodes has aired, and counts its episodes only up to the last aired one. Titles and episodes without a date are hidden. The catalog module applies this to every list (home rows, browse, search, recommendations, filmographies, seasons) and a direct link to an unaired title shows the not-found page (a watch-together room's title is the exception, see Adult and softcore titles). "Today" comes from one clock module, faked in tests.
- **Adult and softcore titles**: titles whose TMDB `adult` field is true are shown only when the "Show adult titles" setting is on (default off), and titles whose `softcore` field is true (TMDB sends both on list items and details) only when "Show sexually suggestive titles" is on (default on). The catalog module applies both to every list and to direct links, like the unaired rule. The content filters and the unaired rule apply to what a user browses, searches and opens on their own. A room's title and episode load for every participant, whatever their settings: a participant of the room chose them (the placeholder rule still applies).
- **Specials** (TMDB's season 0) are shown after the numbered seasons, when the "Show specials" setting is on (default on).
- Ids are branded types, validated when they enter the app (a route parameter, an API response, a backup file, a room message): `TmdbId` (a positive safe integer), season and episode numbers (non-negative safe integers). A raw `string` or `number` is never passed where an id is expected.
- Images come from `image.tmdb.org`, built by the catalog module from a `file_path` validated against TMDB's path pattern and a size from TMDB's fixed list, never from a full URL found in a response. Each `<img>` has explicit dimensions or an `aspect-ratio`, `loading="lazy"` below the fold, `decoding="async"`, and a `srcset` across the sizes.
- Every request has a timeout and an `AbortSignal`; an idempotent `GET` that fails on the network, with a `502`, `503` or `429` (honouring `Retry-After`) is retried once with a short backoff, nothing else is. Identical requests in flight are deduplicated, and responses are kept in a bounded in-memory cache (an entry count limit, oldest evicted first) with documented TTLs.
- Lists are paginated. The catalog module hides TMDB's page numbers behind its own opaque cursor; a page that loses all its items to the filters makes the list load the next one, up to a bounded number of attempts. Every list loads page by page (infinite scroll that also works when D-pad focus reaches the end). No screen renders an unbounded list; long grids are virtualized when measurements show they need it.
- Expected failures are values, not exceptions: the catalog client returns `{ ok: true, value } | { ok: false, error }`, where `error` is a discriminated union (`network`, `timeout`, `notFound`, `invalidResponse`, `rateLimited`, `upstream`, and `aborted` once the caller's signal aborts). Each kind has its own message for the user and a retry action where retrying makes sense. The streams module, the backend client, the platform bridge and the backup module follow the same pattern.

### Streams: telescope

- One module, `app/src/lib/streams/`, calls telescope. Nothing else imports it. telescope follows this repository's rules like any of our code (results as values, every reply validated at its boundary with Valibot schemas); the streams module turns its results into the app's domain types.
- telescope bundles the stream API's `crush.wasm` (no remote code runs in the app) and its anime mapping, takes an injectable `fetch` for its requests to stream hosts (the stream proxy), and delivers each provider's report as it arrives.
- **Lookup time**: every provider is asked at the same time, each with its own timeout (8 s, telescope's constant), so a lookup takes as long as the slowest provider at worst. The player starts as soon as the best possible stream is known: the best answer so far can't be beaten by a provider still pending, Vega first (see Choosing a stream), then judged by the resolution it can offer, and a provider whose last lookups failed doesn't hold the start back (its answer still counts if it arrives). The rest keep arriving for the provider menu.
- **Verified providers only**: telescope uses only the providers whose streams it has been verified to read, a named list (today Light, Nebula and Polaris). A provider the site lists that isn't on it (Sirius, which has never served a stream, or a new one) is never used; Daily maintenance probes it and fails its run when one starts serving streams, so it can be verified and added.
- **Anime: Vega and Vega Dub**, telescope's own providers beside the stream API's, both MegaPlay (the library anisuge.tv plays): Vega its original version (the anime's own audio, with subtitles), Vega Dub its English dub. The interface shows them as one provider, **Vega** (the owner's decision): the provider menu lists Vega once, and its audio menu offers Japanese (the original) and English (the dub) when both play, a choice that keeps the position and is saved as the "Anime audio" setting. They stay two providers underneath, since their cuts differ by a few seconds (the dub's intro ending 3 s later on One Piece); in a room, the language is the room's, carried by its provider like any provider change. MegaPlay knows titles by their MyAnimeList id, which telescope's bundled anime mapping gives for a TMDB movie or episode (generated from Anime-Lists and Kometa's Anime-IDs, refreshed by Daily maintenance); they are asked only for a title it knows, an episode found by its place, which the app passes: its place in its season and across the numbered seasons (anime lists count by place, while TMDB keeps some series' numbers across seasons: One Piece's season 15 runs from episode 581). Where MegaPlay serves one file with a Japanese and an English track for both versions (recent episodes), Vega's original version plays the Japanese one. Their streams are read like any provider's, with their captions, thumbnails, and their intro and outro; the live check holds them to the verified providers' standard. The names are star names like the stream API's; one listed by it under either name fails the live check.
- **Rigel and Capella**, telescope's own providers too, found by the title's name (the owner's decision, after dramahq.tv's sources; MovieBox, its third, was checked and left out: its catalogue is hidden from European addresses and it serves DASH and MP4, mostly at 480p). **Rigel** is Castle's film API (an Android app's, called from the page: its replies are sealed with AES-CBC by a key it hands out): HLS at 720p, many titles with several languages' audio in the same MPEG-TS segments (Squid Game: Korean, English, Hindi, Tamil, Telugu), with WebVTT captions. **Capella** is KissKH's API (Asian dramas and movies, read through the stream proxy since it sends no CORS headers; an episode's sources are asked with the key KissKH's player makes, sealed with AES-CBC by its constants): HLS at 720p, or for some episodes one MP4 file with its index first, which telescope plays as fragmented-MP4 HLS (the owner's decision): a playlist and an init segment made from the index, each fragment's byte range rebuilt on the fly, so hls.js stays the one playback engine. Both know titles by their own ids, so the app passes the title's names, year and countries (TMDB's): a result is taken only when its name, kind, countries and year agree (a later date on a service is allowed, some date titles by when they added them), a series' season and episode by number, and a stream only when its duration agrees with TMDB's runtime; anything doubtful (several results agreeing) is left out. Specials aren't asked. The live check holds them to the verified providers' standard, on reference titles they serve (Squid Game, Sweet Home).
- **Placeholders**: some providers return a short video instead of an unreleased title (a "not out until …" clip, or a trailer). telescope reports a stream as `unreleased` when it lasts 5 minutes or less and less than half the runtime TMDB gives; without a runtime (TMDB's runtime missing or 0), only when it lasts 90 s or less, so real short videos are never hidden. Such a stream is never played; a title whose only streams are placeholders is treated as not aired, and the player says it isn't available yet. Camera recordings can't be told apart from real releases (same files, resolutions and metadata), so movies show from their cinema release, as decided.
- **Choosing a stream**: the module asks every provider, keeps the available streams the device can decode (each variant's `codecs` checked with `MediaSource.isTypeSupported` and `navigator.mediaCapabilities`), and picks Vega's whenever it has one, whatever quality the others offer (the owner's decision: the start waits for Vega while it answers, unless its last lookups failed), and between Vega's versions, the one in the "Anime audio" setting's language (the original by default, the owner's decision), whatever their quality; otherwise the one with the best playable variant. If it fails to play, the next provider is tried, and the player shows which one plays. The user can pick another provider in the player.
- **Skip times** and **subtitle lists** are fetched in parallel with the stream lookup; their failure never blocks playback. When TheIntroDB has no part of an episode, the player uses the intro and outro the playing stream's provider gives for its cut (Vega's), for that stream only.
- **Stream proxy**: stream hosts serve files only to requests with the `Origin` and `Referer` of the site they serve (cinejoy's for the stream API's hosts, MegaPlay's for Vega's, with the `X-Requested-With` its sources require, KissKH's for Capella's and its API), which a page can't set; Rigel's hosts need none, but change domains, so they go through the same proxy. The shells proxy them natively, on the app's own origin: `app://stargazing/stream?url=…&headers=…` in Electron (`protocol.handle`, fetched with `net.fetch`), `https://localhost/stream?url=…&headers=…` on Android (our `WebViewClient.shouldInterceptRequest`). The proxy accepts only `GET` with an optional `Range` header, only `https:` URLs whose host isn't an IP address, sends only the playback headers telescope declares, the set the page names (`cinejoy`, `megaplay`, `castle` or `kisskh`, refused otherwise), never sends cookies or credentials, streams the body without buffering it, and passes through only the status, `Content-Type`, `Content-Length`, `Content-Range` and `Accept-Ranges`. Since it is same-origin, the content security policy allows no stream host.

### Player

Our own player, in `app/src/lib/player/`, built from `horizon-design` components on a `<video>` element.

- **Playback**: hls.js on Media Source Extensions, with its worker served from the app's own files. Its custom loader passes segments through telescope's changes: Polaris's through `unwrapSegment`, Rigel's through `selectMuxedAudio` for the audio chosen, and a Capella MP4 file's byte ranges through `progressiveMp4Fragment`, whose playlist and init segment the loader answers itself from the file's index.
- **Quality**: the best playable variant is chosen at start, and adaptive switching is off: the player never lowers the quality on its own. The quality menu lists every playable variant (resolution, HDR) of the current provider; a manual choice keeps the position.
- **Audio tracks**: a menu when the stream has several; English plays by default when the stream has it (the owner's decision), whatever the playlist marks as default, in the player and in downloads. Rigel's languages are tracks of the same MPEG-TS segments: the one chosen is listed first in each segment's program map table (the demuxer plays the first), and a choice reloads from the current position; a download keeps every track, the one the player starts on first. For Vega, the same menu offers its versions (see Streams), and the "Anime audio" setting decides which plays and downloads first.
- **Controls**: play and pause, seek backward and forward (by the "Seek step" setting: 5, 10, 15 or 30 s, default 10), a seek bar with the buffered range, the time under the pointer or focus, and the intro, recap and outro marked on it; volume and mute (remembered); fullscreen where the platform has one (desktop); picture-in-picture; subtitles; quality; provider; the episode list; next episode. Controls hide after a few seconds without input and come back on any input.
- **Seek preview**: hovering the seek bar, dragging it, or moving along it with the arrow keys of a keyboard, remote or controller (after `select` on the bar, which starts adjusting it) shows a thumbnail of that moment and its time; `select` then seeks there and `back` cancels. Thumbnails come from the provider's thumbnail sprites; a provider without sprites shows the time alone. Decoding thumbnails from the stream itself (its lowest variant in a hidden video element) is added only once it is shown never to affect the main playback: no stall, no lost hardware decoder on a cheap TV, no change to the main stream's buffering. Until that is proven, it isn't built.
- **Touch**: a tap shows or hides the controls; a double tap on the left or right third seeks back or forward by the seek step, and further taps add to it.
- **Playback speed**: 0.25 to 2 in steps of 0.25, from the player's menu, for the current video only. Speed is applied by the player alone (providers serve the same files at any speed); the stream simply has to load faster than it plays, and the player falls back to buffering as at normal speed.
- **Time display**: pressing the time cycles through elapsed and total, remaining, "ends at" (local clock time the video ends) and "ends at, without the credits" (the outro's start, when TheIntroDB has it). The choice is remembered.
- **Skip**: a "Skip intro", "Skip recap" and "Skip credits" button while the segment plays; with "Skip intros automatically" on, intros and recaps are skipped without a press. For a remote, keyboard or controller user (the last input) whose focus is on the picture, the button takes the focus as it shows, so `select` skips. The "Skip outro" setting jumps to the next episode at the outro.
- **Next episode**: at the outro (or 30 s before the end without skip times), a card offers the next aired episode, with a countdown that plays it when "Autoplay next episode" is on (default on); any input cancels the countdown. The last episode of a season leads to the next season's first, specials excluded.
- **Fullscreen**: the player's page is always a fullscreen one: the player covers the app's whole window, everything else hidden, and Back leads to the previous page that isn't a player's page. On Android the screen is held sideways while the player's page shows (the WebView has no Fullscreen API), and follows the phone again elsewhere. Where the platform has a fullscreen of its own (desktop), the controls and `F` also offer the document's fullscreen, which Back leaves first. A zoom control fills the window with the picture, cropping its sides, until the user changes it or the player closes. There is no cinema mode.
- **Picture-in-picture**: desktop pops the video out with the standard Picture-in-Picture API, whose window keeps playing while the user browses; Android enters the activity's picture-in-picture mode through our plugin when the user leaves the app during playback or presses the button, where the device supports it. Media Session handlers (play, pause, seek, next episode) drive the desktop's window, and Android's window has our own buttons (seek back, play or pause, forward, next episode) because the WebView has no system Media Session, so every action goes through the player state class. To keep playing while the user browses, the player (its `<video>` element and engine) lives in the root layout rather than in a route: leaving the player's page in picture-in-picture keeps it alive. "Back to tab" (desktop) or expanding the window (Android) takes the user back to the player's page. Closing the picture-in-picture window pauses playback on every platform (Chromium pauses the `<video>` itself on desktop; on Android, our plugin reports the activity stopping while in picture-in-picture and the player state class pauses), and the player stays open, paused, on its page. Only closing the player releases it. In a watch-together room, a change of the room's movie or episode switches the player in place, picture-in-picture included (see Watch together, User actions).
- **Pauses the player didn't command**: besides closing picture-in-picture, the system can pause the `<video>` itself (Android taking the audio focus, headphones unplugged). The player state class treats any such pause as a local pause of that participant: in solo playback it is an ordinary pause; in a room it never becomes a request, the room plays on, and the participant sees that they are paused and out of sync, with a "Catch up" action that applies the room's latest state (seeks to the room's position, plays only if the room plays) and ends the local pause. A local pause holds until that participant acts: room states that arrive meanwhile (from the room or on reconnecting) are recorded, a new title or episode is loaded paused, and none of them resumes playback; "Catch up", or pressing play, applies the latest first; pressing play then sends a play request only if the room itself is paused, and that request carries no position. The end of the video and the player closing are never pauses of any kind.
- **Subtitles** (`player/subtitles/`): one choice per language (a file in an unknown language isn't offered), which shows that language's best file. The language's files are read (a bounded number, a named constant), files whose cues are exactly the same are merged into one, and the rest keep their rank: the provider's captions first (some providers ship captions in sync with their own cut), then the subtitle service's files in its order; the first one shows, the next tried when a file can't be read. Beside each language, a settings button opens its files to pick one by hand (the service's files by their own name, which tells the release they match; the provider's as captions from the stream; hearing-impaired ones marked), so remote users never walk through files they don't need; and "Load a file…" to open an SRT or WebVTT file from the device (the system's file picker, same size cap and parser); off by default, or the preferred language from settings picked automatically; without one, English when the stream's audio doesn't count as English (the owner's decision: Vega's original version counts as Japanese, the other providers' audio as English unless the track it plays names another language). The subtitle sites' advertising and credits ("Advertise your product…", "Subtitles by…", web addresses) are dropped from every file. Files are fetched with a size cap (a named constant), from `subs2.wing.st` directly and from stream hosts through the stream proxy, parsed (SRT and WebVTT) and rendered by our own overlay as text, never as HTML, so their style is fully ours. Subtitle settings: size, text colour, background colour and opacity, edge (none, shadow, outline), font weight, vertical position; colours are picked from a fixed palette of `horizon-design` tokens. A timing offset (in 0.1 s steps) fixes a file out of sync, for the current video.
- **Resume**: a movie or episode with saved progress starts where it stopped, minus a few seconds, with a "Start over" action.
- **Keyboard**: Space and `K` play or pause. As on a TV's player, from the picture (the controls hidden, or nothing of them focused): Left and Right seek by the seek step and show the controls, so the seek bar shows where it landed, with the focus staying on the picture (the next arrow seeks again); Up, Down and Enter bring the controls up with the focus on play. The volume is changed by moving to its control with the arrows, pressing Enter (`select`), then the arrows; Enter or Escape ends it, and `M` mutes; the arrows never change the volume directly. The seek bar works the same way: the arrows move past it until `select`, so neither ever traps focus among the controls. `F` fullscreen (where the platform has one), `C` subtitles, `N` next episode, `P` picture-in-picture, `<` and `>` playback speed; listed in a help dialog. On remotes and controllers, the same actions come from the input module.
- The player state class exposes one interface (position, duration, paused, buffering, events, commands) that the controls, keys, Media Session, solo playback and watch together all drive; nothing else touches the `<video>` element or hls.js.
- The screen stays awake during playback (Wake Lock API on desktop, the window flag on Android).
- Every listener, the hls.js instance and the media source are released when the player closes.

### Trailers

- The title page's "Trailer" button opens a dialog playing the title's trailer: the first of TMDB's videos that is on YouTube, of type `Trailer`, official ones first, in English. No trailer, no button.
- The dialog embeds YouTube's player from `https://www.youtube-nocookie.com/embed/{video id}`, the id validated against YouTube's id pattern, in an iframe with `sandbox="allow-scripts allow-same-origin allow-presentation"`, `allow="autoplay; fullscreen; picture-in-picture"` and `referrerpolicy="strict-origin-when-cross-origin"`. YouTube refuses to play without a web origin in the referrer, so the shells send the website's origin as the `Referer` of the embed's requests (Electron's `webRequest`, our Android `WebViewClient`), only for `www.youtube-nocookie.com`. The dialog keeps focus in our document for remotes and controllers (`playPause` and `back` reach us; YouTube's own keys work for keyboards inside the frame).

### Downloads

- A "Download" button on a movie and on each episode saves it to a file, to watch outside the app. One download engine, written once in the app and run in a worker of its own, does the work for both shells: it fetches the stream's best playable variant segment by segment through the stream proxy, unwraps PNG-wrapped segments, decrypts AES-128 segments when the playlist declares a key (with Web Crypto), and streams one file to the shell, which only writes it: `.ts` for MPEG-TS segments, `.mp4` for fragmented MP4 (init segment, then the fragments), named from the title (and season and episode) by the app, never from outside. The chosen subtitles, if any, are saved next to it as `.srt`. Streams whose audio is a separate rendition (Light's fMP4 audio, and Nebula's on a few titles) are muxed with the video into one `.mp4` by our own muxer (no dependency), which writes the fragmented MP4's tracks into one file.
- The shells only write files, through the platform bridge: desktop where the system's save dialog says (the Downloads folder by default); Android to `Download/stargazing.tv/`, through `MediaStore` as a pending item on Android 10 and later, and as a file with the storage permission on Android 9 and earlier.
- The Downloads page lists downloads with their progress, and pauses, resumes (from the last complete segment), cancels and removes them; downloads run while the app is open, and one interrupted by closing the app resumes on the next start. At most two run at once. A partial file is never left behind under the final name. A finished download whose file the user deleted outside the app leaves the list when the Downloads page opens or the app comes back to the front: the shell only looks for the file (never writes or deletes), and a download whose file can't be checked stays.
- A download uses the same stream rules as playback (no placeholders, nothing unaired, verified providers only).

### Library: on-device data

- The library (watch progress, watchlist, settings) is stored in IndexedDB, owned by `app/src/lib/library/`, and exposed to the interface through state classes in `.svelte.ts` modules, provided by context. Components never touch storage directly. Nothing in the library ever leaves the device, except into backups the user asks for.
- **Watch progress** is one entry per movie and one per episode: the position and duration in seconds, whether it is watched, when it changed. It is saved from `timeupdate` at most every 10 seconds, and always on `pause`, `ended`, closing the player and when the page is hidden (`visibilitychange`). A movie or episode counts as watched on `ended`, past 90 % of its duration, or once its outro starts; the user can also mark it watched or unwatched by hand (a whole season or series too), and remove a title from "continue watching". "Continue watching" shows the most recent unfinished titles, and for a series, the next aired episode once the last one is watched. The thresholds are named constants with tests.
- Every read and write is wrapped so a missing, blocked or full storage (a quota error, a corrupted profile) leaves the app usable, with a visible notice that saving is off. Storage failure is never a crash or a blank screen.
- Library lists are bounded (documented maximum counts of watchlist entries and progress entries, the oldest progress dropped first), so storage and backups can't grow without limit.
- **Merge rule** (used when restoring with "merge"): for each progress entry, the one with the later change time wins; on a tie, the larger position wins. Watchlist entries are the union of both, each keeping its earlier date added; settings come from the backup, except the device-local ones.
- **Rewatching**: playing a watched movie or episode starts over; stopped partway, it shows in "continue watching" again with its new position, and stays marked watched. **Clearing the library** (in Settings, after a confirmation) removes the watch progress, the history and the watchlist; the settings stay.
- **Device-local settings** belong to one installation and are never written to a backup nor restored: the device id, the backup folder, the automatic-backup settings, the screen border, whether the first start's welcome screen is done, the player's volume and mute, and what the visual-effects watch remembered. A test checks that restoring another device's backup, by merge or replace, keeps every one of them.

### Backups

A backup is one file holding the whole library (progress, watchlist, settings). The user picks a **backup folder** once; the app then writes backups there by hand ("Back up now") or automatically, and keeps the last few. Since it is an ordinary folder, a user who picks one their own sync tool watches (a cloud drive's folder, Syncthing) gets their backups on their other devices for free; the app does nothing special for it.

**The backup folder**

- Desktop: the system's folder picker (Electron's `dialog.showOpenDialog`), from the main process. The folder's path is kept in settings. The main process reads and writes only inside that folder, through IPC handlers that take file names, never paths, and refuse any name that isn't a backup's; a folder that disappeared or became unwritable is reported, never silently replaced.
- Android with a system folder picker: the Storage Access Framework (`ACTION_OPEN_DOCUMENT_TREE`), with the permission kept by `takePersistableUriPermission`. The folder's URI is kept in settings, and a folder that disappeared or lost its permission is reported, never silently replaced.
- Android without a folder picker (many TVs: detected by no activity resolving `ACTION_OPEN_DOCUMENT_TREE`, never by a device check; an activity of Android TV's stub package, `com.android.tv.frameworkpackagestubs`, which only says the feature is missing, doesn't count as a picker): the backup folder is the fixed `Documents/stargazing.tv/` folder of shared storage, written through `MediaStore` (Android 10 and later need no permission to write it; Android 9 and earlier take the storage permission, declared with `maxSdkVersion="28"`).
  - Since Android 11, an app can't see the files a previous install of itself left there. So that a reinstalled app finds its backups, on these devices only, the app asks for "All files access" (`MANAGE_EXTERNAL_STORAGE`): first a screen of ours explaining why, then the system's settings screen (`ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION`). It uses that access only to read, write and delete inside `Documents/stargazing.tv/`, never anywhere else; a test checks no other path is reachable through the plugin.
  - Refused, or a device without that settings screen: backups still work, and the settings page says a reinstall won't find the earlier ones.
  - On the first launch with an empty library, the app looks in `Documents/stargazing.tv/` (when it can read it) and offers to restore the newest backup found.
- All file operations go through the platform bridge: the desktop's IPC handlers (with unit tests over a temporary folder) and our Kotlin plugin (with instrumented tests): pick and persist a folder, list it, write atomically, read, rename, delete, the `Documents` fallback and its permission flow.

**Files**

- Name: `stargazing-backup-<UTC time, YYYY-MM-DDTHH-mm-ssZ>-<device id>.json`. The device id is 8 random characters drawn once per installation and kept in settings; it keeps backups of several devices sharing a folder apart. Names sort by time.
- Content: the backup format (see Formats): format name, version, the time it was made, the device id, and the library. Plain JSON, readable by the user: it holds what they watched, and the settings page says so.
- Writing is atomic, by the means each storage offers: on desktop and in the `Documents` folder on Android 9 and earlier, to a `.partial` file, then renamed; through `MediaStore` (Android 10 and later), as a pending item (`IS_PENDING` 1, then 0); through the Storage Access Framework, to a `.partial` document renamed when the provider supports renaming, otherwise written under its final name. In every case the app then reads the file back and validates it; a backup that fails is deleted and reported, and never counts toward rotation. A partial file is named `<backup name>.partial`; leftover partial files of this device are deleted by rotation.
- At most one backup is written at a time; a request while one runs waits for it.

**Automatic backups**

- Off by default; turned on in Settings once a folder is picked. The user chooses how often (every day the app is used, or every week) and how many to keep (default 10, from 1 to 100).
- The app has no background execution: an automatic backup runs while it is open, when one is due and the library has changed since the last backup, a few minutes after the last change (debounced), and when the app is hidden or closed if one is due.
- Failures never interrupt the user: the backup status shows the last success and the error; after several failures in a row, a banner says backups are failing, with the action that fixes it (pick the folder again, grant permission, free space).

**Rotation**

- After each successful backup, the app lists the folder and deletes this device's oldest backups beyond the count to keep. It only ever deletes files whose whole name matches the backup pattern **with this device's id**, or that pattern followed by `.partial`: never another device's backups, never any other file, never a subfolder. Rotation never deletes the backup it just wrote. A failed listing or deletion is reported and retried next time; it never blocks the backup itself.
- A reinstall draws a new device id, so the backups of the earlier install are never rotated: the backup settings list every backup in the folder, and the user can delete any of them by hand, after confirming.

**Restore**

- Restore lists the backups found in the folder (newest first, all devices, with date, device id, and counts of progress and watchlist entries), or opens a file the user picks (the system's file picker). Files are read with a size cap (a named constant) before parsing.
- The chosen backup is validated in full (format, version, every field, every id) before anything changes. The user then sees what it contains and chooses **merge** (the merge rule) or **replace** (the library becomes the backup's). Before a replace, the app writes a backup of the current library first, when a folder is set up.
- A backup of another format version is refused with a clear message naming both versions.

### The backend (Cloudflare Worker)

One Worker, for watch-together rooms only. It stores nothing outside the rooms and serves no pages.

- Routes are under a version prefix (`/v0/`): `POST /v0/rooms` (create a room) and `GET /v0/rooms/{code}/socket` (the room's WebSocket, routed to its Durable Object). The Worker runs only there: a zone route (`api.stargazing.tv/v0/*`) on a proxied placeholder DNS record, both kept by `just deploy`, so a request to any other path of its host never runs it and costs no Worker request. Request bodies and socket messages are JSON, validated by a schema on arrival; a body or message over its size limit is refused before it is parsed. HTTP errors are `{ "error": { "code": "...", "message": "..." } }` with a stable `code` per case and the right status.
- CORS allows only the apps' origins (`app://stargazing` and `https://localhost`), only the methods each route uses, and only the `Content-Type` header. Every response carries `Cache-Control: no-store`. WebSocket upgrades check the `Origin` against the same list.
- Every operation that will ever return a list is paginated: a page size the caller chooses up to a server-side maximum, an opaque cursor to the next page, and a stable order. No offset paging, and no operation returns an unbounded list.
- Rate limits use Cloudflare's rate limiting binding (check it is available on the free plan before M10, and ask me if it isn't). Creating rooms and opening room sockets count per network (there are no accounts), with limits generous enough for a school or a mobile carrier sharing one address, documented with their reason. In front of the Worker, the zone's one WAF rate limiting rule (the free plan's single rule, matched on the backend's path prefix, counted per address over 10 s), kept in place by `just deploy` (`scripts/backend-rate-limit-rule.ts`), blocks an address that floods the backend; its threshold is far above anything a network of real users sends, so it never triggers in regular use and never breaks watch together.
- **Free plan budget**: every request and socket message counts against the day's free allowances, so the backend spends as few as it can. Socket keep-alives (a fixed string outside the protocol, exempt from Formats, never validated as a message nor counted as an invalid one, on either side) are answered by the WebSocket auto-response (`setWebSocketAutoResponse`), which neither wakes the room nor runs our code; nothing is polled; a room's messages are only the participants' changes and a few clock samples (a burst when joining, then one every few minutes). `docs/architecture/backend.md` estimates what a room costs per hour against every free allowance (Worker requests, Durable Object requests and duration, SQLite rows read and written, the alarm included), how many room-hours a day fit, and which allowance runs out first.
- **Errors the app can read**: a page can't see why a WebSocket was refused before it opened, so the room socket is always opened first, and every refusal (a room that doesn't exist or has ended, a full room, another protocol version, a rate limit, the Durable Objects' allowance spent) is then sent as an `error` message with a stable code and the socket closed with an application close code (4000 to 4999); nothing is written for a refused socket. These codes and close codes, and the HTTP errors' codes, are frozen: an app installed long ago must read a newer backend's refusals, so a code never changes meaning or is reused, and each version's socket route stays to refuse the apps that speak it once the protocol moves on. HTTP errors carry the CORS headers too. When the Durable Objects' daily allowance is spent but the Worker still runs, the Worker answers with its own error (`capacityExhausted`), and the app shows that watch together is unavailable until the allowances reset (midnight UTC, shown in the user's time). When the Worker's own allowance is spent, Cloudflare answers without CORS headers, which the app can't tell from a network failure: it then says watch together is unavailable right now. Either way, each participant's player keeps playing on its own, out of sync, and the room says so.

### Watch together

A room lets a few people watch the same movie or episode in sync, each on their own device. It offers synced playback and the list of who is in the room, nothing else: no chat, reactions, voice or video.

**Vocabulary**: a *room* has *participants*, all equal: anyone in it can play, pause, seek, and change the title, the episode, the provider or the playback speed, for everyone. There is no host, no permission and no admission. The *room state* is what plays and where: the title (and season and episode), the provider, the playback speed, playing or paused, and the position at a moment of the room's clock (the Durable Object's).

**Overview**

1. Someone creates a room (`POST /v0/rooms`) and gets its code; they join it like anyone else.
2. Every participant opens the room's WebSocket, served by that room's Durable Object, with its display name and the protocol version, and keeps it open while in the room. Anyone with the code joins.
3. Every change (play, pause, seek, a new title, episode, provider or speed) is a request sent on the socket; the room orders them and sends each new room state to everyone. Participants never connect to each other.

**Topology and limits**

- The room's Durable Object is the one authority for playback: it applies requests in arrival order (the latest wins) and sends the new state with the next revision. Since it lives as long as the room, there is nothing to hand over when anyone leaves.
- At most 8 participants (a named constant, enforced by the room).
- No media goes through the room: each participant's own player streams on its own. Messages are small JSON.
- A room lives at most 24 hours (an alarm of the Durable Object), and ends once no participant has been connected for 60 seconds (the room stores the last time one was). When it ends, the room closes every socket and deletes everything it stored.

**Room codes and invites**

- A room code is 8 alphanumeric characters of Crockford base32 (40 random bits from `crypto.getRandomValues`, about a trillion codes), shown as two groups of four (`7KQ2-M9XD`), and names the room's Durable Object (`idFromName`). The backend draws a new code if one is already in use.
- A code is typed on a TV with the on-screen keyboard; on other devices it travels as an invite link, `https://stargazing.tv/together/{code}`. On Android it opens the app through Android App Links; elsewhere the website's invite page opens the desktop app through its `stargazing://together/{code}` link, and shows the code and the downloads for someone who hasn't installed it. Every participant's screen can show the link as a QR code for phones in the same room.
- The code is the room's only key: whoever has it joins. 40 random bits and the per-network limit on opening room sockets make guessing a live room's code impractical; the app says so next to the invite link, so people share it only with those they mean to.

**The Room Durable Object** (`backend/src/rooms/`)

- It is a SQLite-backed Durable Object class (`new_sqlite_classes` in its migration), the only kind the free plan offers, and uses the WebSocket Hibernation API, so an idle room costs no duration. Each socket's participant id is kept in its attachment, and the room state in storage, so both survive hibernation.
- **Only created rooms exist**: creating a room marks it as created in its storage. A socket to a code that was never created, or whose room has ended, gets the `roomNotFound` error (see Errors the app can read) without anything being written, and the app says the room doesn't exist (or has ended).
- **Join**: a participant's first message carries its display name and the protocol version. A different version is refused with a clear message to update the app; a full room refuses with its own message. The room gives the participant a random participant id, a rejoin token (32 random bytes, compared in constant time with `crypto.subtle.timingSafeEqual`) to come back after a drop as the same participant, the room state and the participants.
- **Presence**: a participant sends a keep-alive every 20 seconds; one whose socket closes, or from whom no keep-alive has arrived for 90 seconds (`getWebSocketAutoResponseTimestamp`), leaves the room and frees its place, and can come back with its rejoin token while the room lives. The margin is for hidden windows, whose timers Chromium (Electron included) runs at most once a minute, so keep-alives keep arriving while the app is hidden; both figures are named constants of `packages/room-protocol/`. The room's one alarm runs every minute from the room's creation until its end, with or without participants: it checks presence, ends a room nobody has been in for 60 seconds (a room whose creator never connected included), and ends every room after 24 hours.
- **Limits**: each socket's messages and requests are rate-limited, messages are at most 16 KiB, and the room's stored changes have a budget of their own, so valid traffic alone can't spend the day's free allowances; a socket that floods, or keeps sending invalid messages, is closed.
- The room stores only that it was created and when it ends, the room state, rejoin tokens, participant ids and display names, and deletes it all when it ends. It never logs any of it. A socket opening or closing schedules the alarm of a living room again if it was lost: every departure, not only the last one out's, since a participant whose connection died without a close still looks connected until the alarm's presence check frees its place. The one exception: while writes are refused (the day's storage-write allowance spent), the alarm can be lost and nothing deleted, so a room's display names and rejoin tokens may remain, a room ending meanwhile included (its records then read as a living room's). They are deleted once the room is woken again after the allowance resets and then ends (the next socket to its code ends a room that is over, and otherwise brings it back with its alarm, which ends it a minute after everyone has left); if nobody opens its code again, they remain.
- A configuration switch turns room creation off (the backend answers `503`, and the app shows watch together as unavailable): the kill switch if usage ever runs away. It stops new rooms only: rooms already open keep working until they end. It is documented with its steps. There is no usage notification for the backend: Cloudflare offers none for the free plan's daily Worker and Durable Object allowances, so running out is handled by degrading gracefully (see Errors the app can read) and, if usage ever runs away, by the kill switch.

**Display names**

- Each participant picks a display name for rooms (1 to 32 characters, normalized to NFC, control and invisible formatting characters removed), stored in the device's settings, validated again by the room, and always rendered as text.

**Protocol over the room socket** (`packages/room-protocol/`)

- Every message is `{ type, ... }`, validated by its schema on arrival on either side; an invalid message is dropped and counted, and a socket that keeps sending them is closed.
- Participant to room: `join` (display name, protocol version, or a rejoin token), `request` (play, pause, seek, change of title, episode, provider or speed, numbered by the participant in increasing order), `clockSample`, `status` (buffering, provider used), `leave`.
- Room to participants: `welcome` (the participant's id and rejoin token, the room state and the participants), `state` (each new room state, with a `revision` that only increases, the participant whose request made it and that request's number, which tells the participant that request and every earlier one of its own were processed), `participants`, `clockReply` (the room's clock when the sample arrived), `error` (a stable code, before the room closes the socket).

**Playback sync** (`app/src/lib/together/playback/`)

- **Clock**: each participant estimates its offset to the room's clock with `clockSample`/`clockReply` round trips (the samples with the shortest round trips kept, their median used): a few when joining, then one every few minutes. The expected position at any moment is the state's position plus, if playing, the time elapsed on the room's clock since the state's moment, at the room's speed.
- **Drift**: compared at each `timeupdate`. Under 0.3 s, nothing. Between 0.3 s and 2 s, the playback rate is nudged (5 % above or below the room's speed) until within 0.15 s, then back to the room's speed. Over 2 s, a seek. The thresholds are named constants with tests.
- **User actions**: since every action reaches the player through the player state class (controls, keys, Media Session), the room sees each one as a request at its source; participants apply only states newer than the one they have, so changes the room applies to the player are never mistaken for the user's, and pauses the player didn't command stay local (see Player). Everyone always plays the room's movie or episode: when it changes, every open player switches to it in place, wherever it shows (on the player's page, which follows, or in picture-in-picture while the participant browses another page, which stays shown); the one before stops at once and is never played again, and one that can't load says so with a retry. While a player switches, its participant's actions reach nothing the room plays and never become requests: a pause becomes a local pause while the room plays (the room's movie or episode then opens paused), play ends it, and seeks and speeds are dropped.
- **Who changed what**: every state carries the participant whose request made it, and each change made by someone else shows a short notice ("Alex paused", "Alex changed the episode"), also announced through the live region.
- **Buffering**: a participant whose `<video>` reports `waiting` while the room plays reports `buffering`, and catches up by seeking once it plays again. The room doesn't pause for one participant.
- **Same provider**: providers' cuts can differ, so everyone plays the room's provider (the one the title started on, or the last one a participant picked for the room). A participant moves to another provider on its own only when the room's fails for it, and then sees a notice that sync may be off. Each participant picks its own quality, which doesn't change the cut.
- **Player settings in a room**: automatic skipping and the next-episode countdown are off; the next-episode card shows for everyone at the outro, and any participant's press starts the next episode for the room. Downloads stay available outside the player.
- **Autoplay**: joining always ends with a press on a button (Join), and the shells allow media to start without a further gesture.
- Each participant's own watch progress is saved as in solo playback.
- On Android, a room keeps working while the screen is on and the app is in front or in picture-in-picture.

### Desktop (Electron)

- **Security**: `contextIsolation`, `sandbox` and `webSecurity` on, `nodeIntegration` off in every window. The preload exposes only the typed bridge of `packages/bridge/` through `contextBridge`; every IPC message is validated by its schema in the main process, and handlers check the sender is our window and our origin. Navigation away from `app://stargazing` is refused (`will-navigate`, `setWindowOpenHandler`); external `https:` links open in the system browser through `shell.openExternal`. A permission request handler grants only fullscreen, picture-in-picture and the wake lock, and refuses everything else. Electron's fuses turn off `RunAsNode`, `NODE_OPTIONS` and the inspector arguments, and turn on ASAR integrity checks and loading the app only from the ASAR. DevTools are off in release builds, and a packaged app started with a remote debugging switch (`--remote-debugging-port`, `--remote-debugging-pipe`) exits before it opens anything: its main script checks them first, before any window, scheme or session exists. The spellchecker is off in every session (Chromium would download its dictionaries from Google).
- One instance at a time: a second launch (or a `stargazing://` link) focuses the running window and hands it the link.
- The window remembers its size, position and maximized state; it has a minimum size; it follows the system's light or dark theme unless settings override it.
- Media keys and the system's media controls work through the Media Session API.
- The `stargazing://` scheme is registered for invite links (`stargazing://together/{code}`); a link is validated like any other input.

### Android

- One Android package for phones, tablets and Android TV, Android 8.0 (API 26) or later. The manifest declares both the `LAUNCHER` and `LEANBACK_LAUNCHER` categories, an `android:banner` (320 × 180), `android.hardware.touchscreen` and `android.software.leanback` as `required="false"`, `supportsPictureInPicture`, and no locked orientation.
- Android App Links for `/together/*`, verified through `/.well-known/assetlinks.json` on the website.
- The app loads only its bundled assets: no `server.url` and no live reload in a release build, no remote code loaded at run time, and the WebView may navigate nowhere but the app itself. External links open in the system browser.
- Cleartext traffic is forbidden by the network security configuration. WebView debugging is off in release builds. The only permissions are network access, installing updates (`REQUEST_INSTALL_PACKAGES`, and `UPDATE_PACKAGES_WITHOUT_USER_ACTION` for silent updates on Android 12 and later), the wake lock, the storage permission on Android 9 and earlier (`maxSdkVersion="28"`, for downloads and for the `Documents` backup folder), and "All files access" on devices without a folder picker as described in Backups, each asked for only when its feature is used.
- The hardware back button (and a remote's Back key) goes through the native back event: it closes a dialog or menu first, then the player, then goes back in history, then exits from the home screen. Every Back of the app (the header's button, a key, a remote's or a controller's, Android's) goes back to the latest page that is neither the page shown nor a player's page, so it never brings a stream back; home when there is none. In a room, leaving asks for confirmation.
- The player's page holds the screen sideways, and the player goes to picture-in-picture, as described in Player.
- The release build is signed with the release key committed in `signing/` of this private repository, by the owner's decision (anyone with read access to the repository can sign builds), never printed and never logged. Android installs an update only if it is signed with the same key, so losing the key means every user must uninstall and reinstall: it is kept in the repository and in the owner's own copy, with the steps documented.
- The Android System WebView must be Chromium 111 or later (Tailwind 4 and `horizon-design`'s OKLCH tokens need it); on an older one the app shows a plain page asking the user to update Android System WebView. The app's `build.target` and `browserslist` are set to Chromium 111, documented with the reason; Electron's Chromium is far newer.

### Distribution and updates

No app store, and no public download: the builds are **unlisted, behind an invite code** (the owner's decision). Every build is published by the release recipe (`just release`, in `.github/workflows/release.yml`) to the R2 bucket served at `https://download.stargazing.tv`, under a long random **app path** nothing lists; the website's download page asks for the invite code, which leads it to that path, and lists the builds it finds there, read when the page is visited, so a release needs no website deploy. The owner releases by pushing a tag `v<major.minor.patch>` on a commit of `main`; Daily maintenance releases through the same workflow, which tags `v<version>` itself as soon as the release is published. A release runs `just full` without the audit step, so an advisory with no fixed version yet never holds back a release.

Every desktop build exists for x64 and for arm64: the Windows installer holds both (one file, which installs the right one), every other desktop build is one file per architecture.

| Platform | Package | Updates |
|---|---|---|
| Windows 10 and 11 | NSIS installer (`.exe`, x64 and arm64 in one), per user, no administrator rights | electron-updater |
| macOS (Electron's minimum), Apple silicon and Intel | `.dmg` (plus a `.zip` of the app, which only the updater downloads) | electron-updater (Squirrel.Mac, which needs every version signed with the same certificate) |
| Linux | `.deb`, `.rpm` and AppImage | electron-updater (the `.deb` and `.rpm` updates ask for the administrator password through the system's prompt; the AppImage replaces its own file, with no prompt) |
| Android 8.0+, phones, tablets and Android TV | `.apk` (one file for every processor: the app has no native code of its own) | Our feed, downloaded by our plugin, installed through `PackageInstaller` |

The AppImage is the one portable build: no Windows portable build, no archive, no Flatpak or Snap (electron-updater can't update them).

- **The bucket**: everything a release publishes lives under the app path, `/<app path>/` (32 to 128 random URL-safe characters, drawn once and kept in the CI secret `DOWNLOAD_APP_PATH`): each version's files under `/<app path>/<version>/`, and `release.json`, electron-updater's feeds and the Android feed at `/<app path>/`. R2's public buckets can't be listed and the website never links to the app path, so the builds are found only through an invite code. The shells have the app path built in by the release's build (never in the app's pages or the repository), so updates never need the code; the app path never changes once a release has shipped, or installed apps would lose their updates. The bucket's only other files are the **invite pointers**, `/invite/<hex SHA-256 of the normalized code>.json` (see Formats), each naming the app path. The release recipe first refuses a version that isn't greater than every version the bucket names (in `release.json` or in any feed: a release that failed after its feeds reached the apps has used its version), then publishes in this order, so nothing live ever points at a file that isn't there: (1) the new version's files (a package larger than one part through R2's S3-compatible multipart upload, aborted on any failure, with credentials derived from the Cloudflare token: Cloudflare's own API takes at most 300 MB in one request); (2) then the feeds and `release.json` last, so a feed never names a file not yet uploaded; once `release.json` is uploaded the release is published, and it is tagged even if a later step fails; (3) purges the feeds, the manifest and the version's files from the edge cache, so apps see the release at once (the download page reads past the cache); (4) in the same job, so no other release runs meanwhile, deletes the files of every version but this one, the one it replaced (the version `release.json` named before it) and any a feed named before it, which stay until the next release, for a download page opened earlier or an update already under way (the versions to keep are read before uploading, never guessed from the folders the bucket holds), and deletes nothing if `release.json` no longer names this version. An app any number of versions behind updates straight to the latest: every feed names only the latest release, never a version in between. R2 doesn't charge for downloads, and its free plan's 10 GB hold three releases (about 1.75 GB each: two kept, a third during a release) with room to spare.
- **The invite code**: one code for now, chosen by the owner and kept in the CI secret `INVITE_CODE`: 8 to 64 letters and digits, read in any case, spaces and dashes ignored. `just invite-code` (the Invite code workflow, run by hand) writes its pointer, deletes every other pointer and purges them from the edge cache, so changing the code is setting the secret and running the workflow; installed apps' updates are untouched, and the website needs no deploy. Neither secret is ever printed or logged.

- **Updates are automatic**, on every platform: the app checks at start and every 6 hours while open, downloads a newer version in the background, and installs it on the next restart (desktop installs it when the app quits; a banner offers "Restart now"). Android's installation stops the app, so Android installs a downloaded update only when it interrupts nothing: never while a watch-together room is open (the installation would drop the participant); otherwise, in front, only while no video is open (the player closed, or failed), and in the background, also over a paused video; until then it waits, looking again every few seconds. Android asks the user to confirm unless it allows the app to update itself silently (Android 12 and later, once our app installed the previous version); that confirmation comes at the same moment, and since Android lets no app in the background show it, it shows as soon as the app is next in front. An update setting ("Install updates automatically", on by default) lets the user only be notified instead.
- Desktop feeds are electron-updater's own (`latest.yml` for the Windows installer, `latest-mac.yml` listing both architectures' zips, `latest-linux.yml` and `latest-linux-arm64.yml`), served from the bucket's app path through electron-updater, with our own provider (its generic provider without the `noCache` query, so the edge cache answers); every update is checked against the SHA-512 its feed lists before it is installed. The Android feed (`https://download.stargazing.tv/<app path>/android.json`, see Formats), fetched by our plugin, gives the latest version code, version name, the APK's URL (under `https://download.stargazing.tv/<app path>/` only), its size and its SHA-256; Android's own signature check refuses an APK not signed with our key.
- **Signing**: Android with our release key; Windows and macOS with our own self-signed certificates, kept like the Android key (committed in `signing/` with their passwords, and the owner's copy; the release masks every password in its logs). They don't remove the systems' warnings for an app from outside their stores (SmartScreen, Gatekeeper's "Open Anyway"), but give every version the same signature, which Squirrel.Mac requires. Windows updates are checked by checksum, not by publisher, since a self-signed certificate isn't trusted by Windows.
- Version numbers (`major.minor.patch`) only increase; the release recipe refuses to publish one that doesn't. Automatic releases (see Daily maintenance) bump the patch number; the owner bumps the minor or major number by hand.
- **Data reset**: a release can reset every installation's data once, by the flag `DATA_RESET.enabled` (`app/src/lib/shell/data-reset.ts`, the owner's decision): each installation's first start on that version deletes its library database (device-local settings included) and `localStorage`, and shows the welcome screen; the downloads list is kept. The flag is turned on in the commit the tag goes on, and off in a commit right after the tag.
- **The release manifest**: the release recipe uploads `release.json` (see Formats: the version, and each build's platform, architecture, kind, file name, size and SHA-256) with the release, under the app path. The website's build reads nothing from the bucket: the download page asks for the invite code, normalizes and hashes it in the browser (Web Crypto's SHA-256), reads its pointer and then `release.json` from the app path it names, past the edge cache, validates both, and lists the builds, the visitor's platform first. No pointer (404) is a wrong code, and the page says only that; a pointer without a manifest (404) means no release yet, and the page says the first release is coming; any other failure says the downloads can't be reached, with a retry. The code is kept nowhere (no cookie, no storage); the page offers a link carrying it in the address's fragment (`/download#code=…`, never a query string, so it never reaches a server log), which opens the downloads at once.
- The download page explains, for each platform, how to install, how to get past the system's warning for an app from outside its store (Windows SmartScreen, macOS Gatekeeper, Android's "unknown apps", Android TV through a downloader app), in as few words as they take, through the i18n layer like every page.
- **Short links**, static redirects (`website/static/_redirects`): `stargazing.tv/apk` and `/android`, `/windows`, `/mac` and `/linux` open the download page at that platform (`/download#platform=…`), which asks for the invite code and then offers that platform's builds first. They are meant to be typed, on a TV's downloader app above all.
- CI runs on GitHub's runners of the private repository, whose free minutes count macOS ten times and Windows twice. From M11 on, `just full` on pull requests runs on Linux and builds the Linux and Windows (with Wine, in electron-builder's Docker image) packages of both architectures and the Android APK; the macOS packages are built only on merges to `main` and by releases.

### Daily maintenance

A scheduled workflow (`.github/workflows/maintenance.yml`) keeps the app working without the owner, within the private repository's free CI minutes. How it is built (job graph, versioning, rebasing, concurrency, the hotfix branch) is documented in `docs/architecture/tooling.md` by the milestone that implements it (M2; the release parts M9). This section sets what it must guarantee:

- Nothing reaches a release unless that exact tree passed `just full` (without the audit, which has its own job); maintenance's own commits reach `main` once that exact tree passed the tests (`just test`, the owner's decision to save CI minutes: `just full` runs only before a release), and its pushes start no CI run on `main`. A `crush.wasm` refresh must also pass the live check, and a hotfix of the refreshes passes it too.
- A failing job never stops the others, and fails the run, so GitHub emails the owner (who last edited the schedule). Each change to `main`, to the releases or to the website either completes or leaves that thing as it was; a cancelled or failed step changes nothing. A refresh that reached `main` but wasn't shipped is shipped by the next run once automatic releases have started (until then, by the owner's first release), unless it doesn't apply to the last release (see the hotfix below).
- Release versions only increase, and two releases never run at once. A release is made only when `main` holds a change no release has shipped yet: a refresh already shipped as a hotfix is not released again. A release is tagged `v<version>` as soon as it is published, so the next run always finds what it shipped, and the hotfix branch is deleted whatever the release's outcome.
- The website is deployed only from the tip of `main` (or a commit only maintenance's own followed, since its pushes start no CI run), so a release (a hotfix included) never brings back an older website.

**Every day** (a few minutes):

1. **Providers**: the live provider check (`packages/telescope`) looks up reference titles on every provider (Vega's on the anime ones, Rigel and Capella on those they serve). It fails when a verified provider or one of telescope's own stops serving them (outdated, blocked, or none found, confirmed by a second try a few minutes later), when a provider outside the verified list starts serving them, or when a new provider appears.
2. **`crush.wasm`**: compared with the stream API's copy. When it changed, it is regenerated and checked live (no verified provider that serves the reference titles with the bundled copy may fail with the new one; a provider down for its own reasons doesn't block it), committed to `main` as `BUILD: refresh crush.wasm`, and shipped at once as a hotfix: the last release plus that refresh only, so nothing else merged since (a milestone waiting for the owner's release) ships with it. A refresh whose file a milestone not released yet brought or changed can't apply to the last release: it waits for the owner's release of `main`, and the run fails, naming it, every day until then.
3. **Anime mapping**: regenerated from its two lists (Anime-Lists, Kometa's Anime-IDs), in a stable order so it changes only when a mapping does; a change is committed to `main` as `BUILD: refresh the anime mapping` and shipped at once as a hotfix, like a `crush.wasm` refresh (the owner's decision, knowing the CI minutes each one costs). A list that can't be read fails the run.
4. **Audit**: `pnpm audit` on `main`; an advisory fails the run.

**Every week** (dependencies):

5. **Update**: every dependency of the workspace is updated to its latest version, except the packages pinned on purpose (`horizon-design` and its companion `horizon-*` packages, updated by hand when the owner announces a release, and `@bbc/tv-lrud-spatial`, still `0.0.x`); GitHub Actions pins aren't updated automatically either (the workflow's token can't change workflow files). pnpm's `minimumReleaseAge` (10080 minutes, in `pnpm-workspace.yaml`) refuses versions published less than 7 days ago. Its `minimumReleaseAgeExclude` list allows exactly two kinds of entries, each commented with its reason: a younger version fixing an advisory `pnpm audit` reports (named with the advisory's id), and an owner-announced `horizon-*` release. Expired exceptions are removed.
6. **Merge**: when the tests pass (`just test`, after formatting with the updated tools), the dependency changes are committed as `BUILD: update dependencies`, and any formatting the new tools made as a separate `STYLE: format with the updated tools`. If it fails with major updates included, the job retries with minor and patch updates only; if that fails too, nothing changes and the run fails.

**Release**: automatic releases start only after the owner has published the first release by hand. The weekly job releases `main` when every change no release has shipped yet is maintenance's own (`BUILD: refresh crush.wasm`, `BUILD: refresh the anime mapping`, `BUILD: update dependencies`, `STYLE: format with the updated tools`) or a fix inside `packages/telescope/`; anything else on `main` (a merged milestone) waits for a release the owner starts. Automatic releases bump the patch number of the highest version the bucket names; the apps update themselves. Every automatic release runs the update test (the published build updating itself to the new one) on the x64 Linux (its `.deb` and its AppImage) and Windows targets before it is published, so a broken desktop updater never reaches users. Android's update is not tested automatically (it would need an emulator trusting a test certificate, and a tap on Android's confirmation): the owner checks it by hand on each release they start, once published: the previous APK, on a phone or a TV, updating itself to it.

Automatic merges skip the milestone review and `just full` (the owner's decisions); automatic releases never skip `just full`. macOS packages are built by the releases, not by automatic merges. `docs/architecture/tooling.md` keeps the CI minutes budget: what each workflow costs a month, billed with macOS at 10× and Windows at 2×, under GitHub Free's 2,000 minutes.

### The website

- `website/`, a prerendered SvelteKit project on Cloudflare Pages at `stargazing.tv`, in English only (every string still through the i18n layer). Pages: the landing page (what the app does; screenshots to come, once the owner has them), the download page (the invite code's form, then the builds of the latest release the code leads to, read in the browser, the visitor's platform suggested first but every build listed), the invite page (`/together/{code}`: the room code needs no invite code; its way to the app goes through the download page), the short links, and `/.well-known/assetlinks.json`. The header has a theme switch (horizon-design's `ThemeSwitch`: system, dark, light, drawn smaller than the touch density's), its choice saved and applied before the first paint as the kit does for the app.
- It has the app's design, content security policy rules (no `'wasm-unsafe-eval'`, no external origin but the download bucket's in `connect-src`, for the download page; the bucket's CORS policy, kept by `just deploy`, lets only the website's origin read it from a page), headers from `website/static/_headers` (`frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, a restrictive `Permissions-Policy`, `Strict-Transport-Security: max-age=63072000; includeSubDomains`), and i18n. Every Cloudflare hostname of ours is HTTPS only ("Always Use HTTPS" on the zone).

## Input, focus and navigation

The same interface must be fully usable with each input alone: touch, mouse, keyboard, D-pad remote, game controller.

- All input goes through `app/src/lib/input/`, which turns raw events into a small set of actions: `up`, `down`, `left`, `right`, `select`, `back`, `playPause`, `seekForward`, `seekBackward`, `menu`. Components react to actions, never to key codes or gamepad buttons; the player's letter shortcuts are mapped there too.
- Keyboard and remote: arrow keys, `Enter`, `Escape` and the media keys (`MediaPlayPause`, `MediaFastForward`, `MediaRewind`, `MediaTrackNext`), matched by `KeyboardEvent.key`, never by the deprecated `keyCode`. Android TV remotes arrive as these same keys in the WebView.
- Game controllers: the Gamepad API with the standard mapping (A selects, B goes back, the D-pad and the left stick move, with a dead zone). Polling runs on `requestAnimationFrame` only while a controller is connected and the page is visible. Held directions repeat after a delay, then accelerate. On every input, a key or button held down repeats only directions and seeks; every other action, and every player shortcut, acts once per press. On Android, where a controller may also send key events, each press yields exactly one action; a test covers it.
- Focus navigation is spatial, through `@bbc/tv-lrud-spatial` (real DOM focus, configured with HTML attributes; pinned to an exact version since it is still `0.0.x`, and wrapped by the input module so nothing else imports it): directions move focus to the nearest focusable element that way, rows remember their last focused item, and focus is never lost (a removed element hands focus to its nearest neighbour). The library reads keys only, so the input module turns controller input into the same actions before handing them to it.
- Text entry (search, room codes, display names) works with an on-screen keyboard on TV. A room code field accepts any case, with or without dashes, and maps the letters Crockford base32 excludes as it specifies.
- Only real interactive elements take focus. No `tabindex` greater than 0, no click handler on a `<div>`.
- The focused element always scrolls fully into view, with room for its neighbours, and is clearly visible from three metres: the focus style comes from `horizon-design` and shows on `:focus-visible`, which keyboard, remote and controller focus all trigger, while a click or tap draws none.
- In the player, touch and mouse use the on-screen controls (tap or move to show them, double-tap a side to seek on touch); remote and controller move focus through the same controls, and `playPause`, `seekForward` and `seekBackward` act without showing them first. `back` closes a menu; on a control, it takes the focus to the picture, the controls hiding (as down from the bar below does); then it closes the player.
- No user-agent sniffing and no "is this a TV" check. The layout reacts to the viewport (container and media queries) and to the input in use.
- **Screen border**: TVs may crop the picture's edges (overscan). The "Screen border" setting, set for each edge on its own (top, bottom, left, right: 0 to 10 % each, in steps of 1 %, default 0), insets the whole interface, the player's controls included. On the first start, if the first input is a remote or a controller (a direction or `select` from a D-pad or gamepad), the app shows the screen-border setup first: a frame whose edges grow one by one until they are all visible, then the app. The border never changes without that setup's frame showing: Settings open the same setup ("Set up screen border") rather than sliders of their own.
- Targets are at least 48 × 48 CSS pixels; text stays readable at 10 feet on a 1080p screen at the TV breakpoints.

## What the interface shows

Everything a viewer wants to know, without clutter, in a modern look: `horizon-design` components, translucent surfaces with background blur over the artwork, backdrops that fade into the page, smooth transitions. Motion follows `prefers-reduced-motion`.

**Visual effects** (`app/src/lib/effects/`): the "Visual effects" setting is Automatic (default), Full or Reduced. Reduced removes blur, transparency and decorative animations. Automatic starts full (or reduced under `prefers-reduced-transparency`) and watches the frame rate with the Long Animation Frames API (frame intervals from `requestAnimationFrame` where it is missing), only while something animates: when frames are dropped persistently (named thresholds, with tests), it switches to reduced for the rest of the session and remembers it on the device. Measured behaviour, never a device check.

- **Cards**: poster, title, year, rating, and the progress bar for anything started. Hovering a card with the mouse for a moment opens a preview beside it; with a keyboard, remote or controller, holding OK (`select`) on a card opens it with the focus in it until Back, a short press opening the title page, and a hint under the focused card says so. The preview shows: backdrop, title, year, runtime or seasons, genres, TMDB rating, the start of the synopsis, and the actions Play (or Resume), Add to watchlist and Details. Nothing is only reachable by hover: the title page has it all.
- **Home**: a featured banner (backdrop, logo, synopsis, Play and Details), continue watching (with progress), the watchlist, "Top movie picks for you" and "Top series picks for you", trending movies, series and anime, and rows by genre, with up to six "Because you watched" rows spread among them (one after each trending row, then one after every second genre row). The recommendations are made on the device from the library (the viewed titles that weigh most, by how recently and how much they were watched, and the watchlist) and TMDB's recommendations for its titles, mixing every kind of title the user watches rather than the latest alone; a row shows only when it has titles to offer.
- **Browse**: All (movies and series together, merged in the order of the sort), Movies, Series and Anime, each with filters (genre, year, minimum rating) and a sort (popularity, rating, release date).
- **Search**: a search field at the top of the browse pages (All, Movies, Series, Anime) and of its results (no navigation entry of its own), for movies, series and people, with results as the user types (debounced, previous request aborted) on the search page, which the first search opens and Back leaves. A query is a name or a description, as on Netflix ("k drama", "bollywood", "space movie", "train", "90s action with Tom Cruise", "like Inception"): the device reads it into genres, moods, countries, languages, periods, kinds and TMDB keywords, with a static embedding model bundled in the app (Model2Vec's potion-base-4M, the owner's choice: no generative model, no plot index) matching words to concepts by meaning; phrases it can't place go to TMDB as a person or a keyword. The results interleave the name matches, the titles about the described topic, and a title with its recommendations for "like" (see `docs/architecture/search.md`).
- **Title page**: logo or title, backdrop, year, runtime, genres, content rating, TMDB rating, tagline, synopsis, directors and creators, cast and crew (each to their person page), the movies of the collection a movie belongs to (a row named after it, in release order, this one marked), seasons and episodes (stills, air dates, synopses, runtimes, watched marks and the position reached, a Download button each), specials, recommendations, Play or Resume, Trailer, Download, Add to watchlist, mark as watched, and **Watch together**.
- **Person page**: photo, biography, birth and death, links to their public profiles, and their titles, aired ones only.
- **Player**: as described in Player.
- **Watch together**: start a room from a title or the player, join with a code or a link, the participants, the invite link and its QR code, leave.
- **Library page**: continue watching, the watchlist, and the history of watched titles.
- **Downloads page**: as described in Downloads.
- **Welcome screen**: on the first start, a screen to choose light, dark or the system's theme and a colour theme, then start; the same choices stay in Settings.
- **Settings**: playback (autoplay next episode, skip intros automatically, skip outros, show specials, seek step, anime audio), content (show adult titles, show sexually suggestive titles), subtitles (preferred language, style), appearance (theme, colour theme, visual effects, screen border), the display name for rooms, backups, clearing the library, and updates (the app's version, "Install updates automatically", "Check for updates").
- **Backups** (in Settings): the backup folder (pick, change, its status), "Back up now", automatic backups (on or off, how often, how many to keep), the last backup and any error, restore (from the folder's list or from a file, merge or replace).
- No About page: the app's version is in Settings. No attribution or logo of TMDB or any other service, anywhere.
- An update banner when a newer version exists.

## Formats

- Every format we define and store or publish (IndexedDB records, backup files, the release manifest, the invite pointer, the Android update feed) and every protocol we define (the room socket's messages, the desktop bridge) carries a format name (or a `type`, for messages) and a version, starting at `0`; the backend's routes carry their version in their path. A reader refuses any version other than the one it writes, with a clear error naming both. In the app, a stored-data error is shown to the user with an action to clear the data or restore a backup, except the settings and the backup settings, which are reset to their defaults without a notice (the owner's decision; new backup settings draw a new device id); a protocol mismatch tells them to update the app (until the first public release; see Quality bar).
- Times are ISO 8601 strings in UTC on the device and in backups, milliseconds since the Unix epoch on the wire; durations and positions are in seconds.

## Security

- Secure by design: everything from outside a component (TMDB responses, telescope's results, subtitle files, room and socket messages, IPC messages, backend requests, route parameters, deep links, backup files, update feeds, local storage) is untrusted and validated at the boundary with a schema, then turned into our own types.
- A content security policy is set on the app through the `csp` option of SvelteKit's Vite plugin (hash mode, emitted as a `<meta>` tag), built from the configuration, and Electron's protocol handler sends the same policy as a header:
  - `default-src 'none'`; `script-src 'self' 'wasm-unsafe-eval'` plus SvelteKit's hashes (WebAssembly runs telescope's bundled `crush.wasm`); never `'unsafe-inline'` or `'unsafe-eval'` for scripts.
  - `style-src 'self'`, and `style-src-attr 'unsafe-hashes'` with the hash of SvelteKit's route announcer, the only inline style attribute allowed.
  - `connect-src` limited to `'self'` (the stream proxy), TMDB's API origin, telescope's API origins (`https://api2.wing.st`, `https://subs2.wing.st`, `https://api.theintrodb.org`, and Castle's `https://api.hlowb.com` and `https://api.fstcy.com`, Rigel's, whose video requests are `POST`s the stream proxy doesn't forward; MegaPlay's pages and sources, Vega's, and KissKH's API, Capella's, come through the stream proxy) and the backend's origin (`https:` and `wss:`); the update feeds are fetched by the shells, never by the page. `img-src` to `'self'` (thumbnail sprites, through the stream proxy) and `https://image.tmdb.org`; `media-src 'self' blob:`; `worker-src 'self'`; `font-src 'self'`; `frame-src https://www.youtube-nocookie.com` (trailers).
  - Each directive arrives with the milestone that first needs it (telescope's origins, `'wasm-unsafe-eval'`, `media-src` and `worker-src` with the player; `frame-src` with trailers), so the policy never allows what the app doesn't use yet.
  - `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`.
  - A test reads the built `index.html` and checks the policy is there and exact.
- No `{@html}`, no `innerHTML`, no `eval`, no `new Function`. Text from outside (synopses, biographies, names, display names, subtitles, backup contents) is always rendered as text.
- A URL from outside the app (a profile link, a deep link) is parsed with `URL`, allowed only with its expected scheme and host (`https:` for links, which open in the system browser), and never navigates the app's own window.
- The stream proxy forwards only what Streams describes; it is not reachable from outside the app. Downloads fetch only the URLs of the stream the app chose, and write only the file the user chose (desktop) or inside `Download/stargazing.tv/` (Android).
- The backup folder is written only through the paths described in Backups: file names are built by the app, never taken from outside; nothing outside the chosen folder (or `Documents/stargazing.tv/`) is ever touched, even with "All files access"; automatic deletion is limited to this device's backup files.
- **Unlisted builds**: the invite code and the app path keep the builds from being found, not from being downloaded: anyone with the code, a link carrying it, or a build's direct link can download, which the owner accepts. The code never leaves the browser (only its SHA-256 is in an address); neither the code nor the app path is in the repository or a log: the release scripts mask the app path in any error they print, and the desktop shell in its updater's log.
- Update feeds are validated like any input; a download URL outside `https://download.stargazing.tv` is refused, and installing relies on the checksum the feed lists, and on Android, its signature check against the installed app.
- The app holds no secret: its configuration is public, the TMDB API key included. The project's secrets are the signing keys and certificates with their passwords, committed in `signing/` of this private repository by the owner's decision (anyone with read access to the repository can sign builds as stargazing.tv), and the deploy credentials, the app path and the invite code (CI secrets, never in the repository); none is ever printed or logged.
- Tokens we create (rejoin tokens) are 32 random bytes and compared in constant time. Randomness comes from `crypto.getRandomValues` or `crypto.randomUUID`, never `Math.random`.
- Never implement cryptography: transport security is TLS.

## Privacy

- No telemetry, analytics, crash reporting or tracking of any kind, on any platform. Errors are shown to the user; nothing is reported anywhere.
- No accounts and no cookies. The library lives on the device and in the backups the user chooses to make, in the folder they choose; nothing about it is ever sent anywhere. TMDB and telescope's services necessarily see the requests for what the user browses and plays. The one exception is YouTube's player, which sets cookies and storage (for YouTube's and Google's domains) while a trailer plays: when the trailer dialog closes, the desktop shell clears every cookie of its session (the app sets none of its own) and the storage of YouTube's origins, and the Android shell clears its cookies and the WebView storage of those origins; third-party cookies stay off in the Android WebView, as by default. Each shell's trailer test checks nothing is left.
- A room keeps its participants' display names and what it plays (title, episode, provider, position), only for its lifetime, and deletes them when it ends (except while writes are refused, the day's storage-write allowance spent: a room's display names and rejoin tokens may then remain, a room ending meanwhile included, until a socket to its code wakes it after the allowance resets and the room then ends, or for good if nobody opens its code again; see The Room Durable Object). In a room, the other participants see the display name and what the room plays; participants never connect to each other, so none learns another's IP address.
- The backend logs no request data (no tokens, no IP addresses, no display names, no room codes), only its own errors. Cloudflare's aggregated Worker analytics (request counts, errors, CPU time) are the only measures, and are enough to size limits.

## Performance

- Budgets, set by M11's performance pass and checked from then on in `just full` and in CI (Lighthouse CI): the JavaScript loaded for the first screen (compressed), the largest route chunk, and a Lighthouse performance and accessibility run of the home and title pages on a mobile profile, against the built app; and for the website, a Lighthouse run of the landing and download pages. The figures are in `docs/architecture/performance.md`; raising one needs my approval.
- Routes and heavy modules are loaded on demand: the player (and hls.js and telescope), seek thumbnails, the trailer dialog, downloads, the gamepad loop, the QR code, the search's embedding model and keyword list (on the first search), everything in `together/`, and backup and restore (except the small scheduler that decides an automatic backup is due).
- The player's controls never block playback: drawing them, the seek bar and subtitles stay within a frame budget under the reference throttling (below), and 4K plays without dropped frames where the device decodes it in hardware.
- Blur and transparency are measured on the reference profile and limited to a few surfaces at a time; reduced visual effects remove them, automatically on a device that drops frames.
- A backup is written without blocking the interface: serializing a full library stays within a frame budget measured under the reference throttling, or moves off the main thread.
- The backend stays within the Workers CPU limits of its plan: no heavy work per request, and each route's CPU time is measured in its tests' environment and documented.
- Animations use `transform` and `opacity` only, respect `prefers-reduced-motion`, and stay smooth on entry-level Android TV devices. With no such device to test on, the reference for every performance decision is Lighthouse's mobile profile (simulated slow CPU and network). A TV in a full room must keep playback smooth.

## Accessibility

- WCAG 2.2 AA everywhere: every control has an accessible name, images have alt text (decorative ones `alt=""`), headings are in order, colour contrast comes from `horizon-design`'s tokens, nothing depends on hover alone.
- Every icon-only control has `horizon-design`'s `Tooltip` naming its action through the i18n layer, and the same text is its accessible name.
- Live changes that matter (an error, saving off, a backup made or failing, someone joining or leaving a room, a change of the room's playback made by another participant, being paused out of sync with the room, a new version, the next episode countdown) are announced through a live region.
- Subtitles stay readable at every style setting: the background option guarantees contrast.
- From M11's accessibility pass on, the end-to-end suite runs an automated accessibility check (axe) on every page, in light and dark themes, in CI.

## Dependencies

- Use libraries. Before writing any non-trivial piece of code, look for a maintained, safe library that does the job and propose it: writing our own is the choice to justify. Weigh each one: does it really save work, is it maintained and widely used, its licence, its size in the bundle and what it pulls in.
- I validate every dependency before it is added: ask me, with why you want it, its pros and cons, its size and what it replaces. `docs/dependencies.md` lists the validated ones and why each was chosen.
- Validated so far:
  - Framework: TypeScript, Svelte, SvelteKit, `@sveltejs/adapter-static`, Vite, Tailwind 4, `horizon-design`, `unplugin-icons` with the Mingcute icon set.
  - Streams: telescope, our own package (Valibot as its only dependency).
  - Desktop: Electron, `electron-builder` (packaging) and `electron-updater` (updates).
  - Playback: `hls.js`.
  - Android: Capacitor and its App plugin (back button, app links). The stream proxy, picture-in-picture, the backup folder and updates use our own Kotlin plugin, not a third-party one.
  - App: Valibot (schemas, shared by the app, the desktop shell and the backend), Paraglide (i18n) with `@inlang/plugin-message-format` loaded from `node_modules` (never from a CDN), `idb` (IndexedDB), `@bbc/tv-lrud-spatial` (spatial navigation).
  - Backend and tests: `wrangler`, `@cloudflare/vitest-plugin` (the renamed `@cloudflare/vitest-pool-workers`), Vitest, Playwright, axe-core.
  - Tooling: ESLint, `typescript-eslint`, `eslint-plugin-svelte`, `@eslint/js`, `globals`, `eslint-config-prettier`, Prettier, `prettier-plugin-svelte`, `prettier-plugin-tailwindcss`, `svelte-check`, `@types/node`.
  - Releases: `aws4fetch` (signs the release scripts' requests to R2's S3-compatible API, for multipart uploads; build and release scripts only).
  - Companions of the framework: `@sveltejs/vite-plugin-svelte`, `@tailwindcss/vite`, `@iconify-json/mingcute`.
  - Tests: `@axe-core/playwright`, `lighthouse` (performance budgets).
- Anything else, including a library's companion package (an ESLint plugin, a Paraglide adapter), is asked for first.
- Libraries that make the code more correct or consistent (formatters, linters, type checkers, `cn` = `clsx` + `tailwind-merge`) are welcome; they are still asked for like any other.
- `horizon-design` is pinned to an exact version (no `^` or `~`). If the cleaner fix belongs in `horizon-design`, propose the change to the library rather than working around it in the app. - Code shared by the app, the desktop shell and the backend lives in `packages/`, never copied.
- Never patch dependencies (no `pnpm patch`, no vendored copies, no monkey-patching). The one exception: a pnpm `overrides` entry that moves a transitive dependency to a release fixing a security advisory, with a comment naming the advisory and when to remove it.
- `pnpm audit` runs in `just lint`, in CI and in a daily job. The project has no licence of its own and dependencies' licences aren't checked.

## Testing

Tests go where a bug would hurt and is easy to miss, not everywhere. No component tests: the interface is checked by the end-to-end suites.

- **Unit tests** (Vitest) for the pure logic the rest relies on: URL building, schemas and mapping, the unaired, specials, adult and softcore filters, stream choice and fallback, the placeholder rule, telescope's parsing on recorded fixtures, the time display, skip and next-episode rules, subtitle parsing, download segment assembly (PNG unwrapping, AES-128, init segments, muxing), progress rules, the merge rule, backup names, rotation, restore validation, the stream proxy's rules, IPC validation, update feed validation, room codes, the room protocol, the clock offset estimator and drift correction (speeds other than 1 included), input mapping.
- **Backend tests** run in the Workers runtime (`@cloudflare/vitest-plugin`) with real local Durable Objects: every route and room rule, for what it accepts and what it refuses (each refusal's error and close code), presence, rejoin, limits, hibernation and the room's end.
- **Backups**: rotation is tested on folders that also hold other devices' backups, partial files, other files, look-alike names and subfolders, and must delete exactly the expected files; failures injected at each step never lose the library or an earlier backup. The Android plugin's folder code has instrumented tests, including that no path outside the backup folder is reachable.
- **End-to-end suites** (Playwright, written in M11): the main flows in Chromium (browse, play from the fake stream host, subtitles, resume, a backup and its restore), the packaged desktop app through Playwright's Electron support, watch together with two and three instances against the local backend (create, join, each kind of change from each participant, a dropped connection, leaving, a pause the player didn't command), downloads against the fake stream host, and the update test (the published build updating itself to the new one) before every automatic release, on x64 Linux and Windows (Android's is checked by hand, see Daily maintenance).
- Tests never call the live services: TMDB from recorded fixtures, streams from a fake stream host served locally (several variants, a PNG-wrapped stream, a host refusing requests without the playback headers, slow and failing providers). The live provider check of Daily maintenance is the one exception.
- Test expectations are hand-computed, never recomputed by the code under test. No test depends on real time or the machine's load: fake timers for timeouts, retries, debouncing, schedules and clocks; end-to-end steps wait for the event they expect, never a fixed delay.
- No device testing before a release: the suites and the checks of the packages below are the testing; problems on real devices are reported by users.
- From M11 on, every package is built in CI as described in Distribution: the arm64 desktop builds are cross-compiled and checked without running them; smoke tests run the x64 Linux (unpacked and as its AppImage) and Windows builds, the APK on a phone and an Android TV emulator, and on releases the owner starts, both macOS builds on an Apple silicon runner.

## Documentation

Document what someone new can't learn quickly from the code, and no more.

- **Language**: everything is in English (code, comments, docs, commits), and the app's interface ships in English only; the website ships in English only. Every interface string goes through the i18n layer, never a literal in a component, so languages can be added; dates, runtimes and numbers are formatted with `Intl` in the user's locale.
- **README.md** at the root: what the project is, setting up and running it, the everyday recipes, and setting up a new environment step by step (the Cloudflare account, Pages project, Worker, dashboard-only settings, the R2 bucket and its domain, signing keys). Each top-level directory has a short README.
- **docs/architecture/**: a short page for each area whose design isn't obvious from the code (the stream proxy, the backend and watch together with its protocol and sync algorithm, backups and the stored formats, distribution and updates, Daily maintenance, security and the content security policy), with the decisions taken and why. Pages change in the same commit as the code they describe.
- **The user documentation**, on the website: installing on each platform, updates, backups, and watch together.
- TSDoc comments on the exported items of `packages/` and on code whose purpose or invariants its names and types don't make clear; never a comment that repeats the signature.

## Code style (all languages)

- Keep the code as simple as possible: the least code and the fewest concepts that do the job well. No speculative generality, no abstraction before there are two real uses, no options nobody asked for.
- Short functions, early returns, descriptive names, one vocabulary from code to interface to docs: a *title* is a movie or a series; a *provider* is one of telescope's stream sources and a *stream* what it serves; the *library* is the watch progress, the watchlist and the settings; a *backup* is one file of the library in the *backup folder*, and *restore* brings one back; the *backend* is our Worker; the *shell* is Electron or the Android app around the app; a *room* has *participants*.
- No cryptic or made-up abbreviation in a name we choose (files, directories, types, functions, variables, props, CSS custom properties, i18n keys, message types, error codes, recipes). Standard ones every developer reads at once are fine: `id`, `url`, `uri`, `api`, `ui`, `db`, `config`, `env`, `args`, `params`, `min`, `max`, `info`, `docs`, `i18n`, `html`, `css`, `json`, `tv`, `tmdb`, `imdb`, `ipc`, `hls`, the protocol names (HTTP, TLS, HLS), and unit symbols (`ms`, `px`, `KiB`). These are always spelled out: `error` (not `err`), `event` (not `e` or `evt`, except a one-line arrow function's argument), `context` (not `ctx`), `request` and `response` (not `req`, `res`), `message` (not `msg`), `button` (not `btn`), `index` (not `idx`, `i` only as a short loop counter), `element` (not `el`), `previous` (not `prev`), `current` (not `curr`), `number` or `count` (not `num`), `position` (not `pos`), `parameter` (not `param`), `configuration` (not `cfg`), `connection` (not `conn` or `pc`), `directory` or `folder` (not `dir`), `temporary` (not `tmp`), `subtitles` (not `subs`), `picture-in-picture` (not `pip`, except the platform APIs' own names), `Durable Object` (not `DO`), Storage Access Framework (not `SAF`). Names imposed by code we don't own (DOM, Electron, Workers and Android APIs, a library's API, the services' fields) stay as they are.
- Small files with one purpose each, grouped by responsibility, never by kind.
- Every source file (TypeScript, Svelte, CSS, scripts, Kotlin in the Android project) starts with a short header saying what the file is for: a top `/** … @module */` comment in TypeScript, `<!-- @component … -->` in Svelte, a file comment in Kotlin. Generated files and formats without comments (JSON, lockfiles) are exempt.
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
- No floating promises: every promise is awaited, returned, or explicitly handed to an error handler (`no-floating-promises`, `no-misused-promises`). Every async operation that can outlive its screen takes an `AbortSignal`; every listener, timer, socket, file handle and media source has a matching cleanup that always runs.
- `readonly` and `ReadonlyArray` for data that isn't mutated; domain types are immutable.
- Branded types for semantically distinct primitives (`TmdbId`, `RoomCode`, `ParticipantId`, `DeviceId`, `Seconds`), created only by their validating function.
- `undefined` for absence, not `null` (except where a DOM, Electron or Workers API imposes `null`); no sentinel values (`-1`, `""`).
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
- `$effect` is a last resort and never sets state. Use event handlers for user interaction, `{@attach}` to sync with the DOM (the `<video>` element and hls.js, focus management, the gamepad loop), `createSubscriber` for external sources (the room socket), and `$inspect` for debugging. An effect that subscribes or allocates returns a cleanup function.
- Shared reactive state is a class with `$state` fields in a `.svelte.ts` module, provided through context (`createContext`), not a store and not module-level state.

### Templates and components

- Event attributes (`onclick={...}`), not `on:click`. Components take callback props, not `createEventDispatcher`. Use `<svelte:window>` and `<svelte:document>` for global listeners (keys, visibility), not `onMount` or `$effect`.
- Snippets and `{@render}`, not `<slot>`, `$$slots` or `<svelte:fragment>`.
- `{@attach}`, not `use:` actions. Pass arrays or objects to `class` instead of `class:` directives. Render dynamic components directly instead of `<svelte:component>`.
- Every `{#each}` is keyed by the item's identity (a `TmdbId`, an episode's season and number, a participant id, a backup's file name), never by index, except for fixed-length placeholders (loading skeletons), where the index is the key.
- `{#key}` unmounts everything inside it: use it only to replay a transition or reset a component's state (the player when the title changes).
- Pass values to CSS with `style:--name={value}`. Style child components through CSS custom properties; `:global` only as a last resort.
- Never use `{@html}` (see Security).

### Styling and design

- Every interface element comes from `horizon-design` first. When it has nothing that fits, propose a maintained library restyled to its tokens, and build a component ourselves only when nothing fits.
- Style with Tailwind utilities and `horizon-design` tokens. No colour is hardcoded: no colour literal (hex, `rgb()`, `hsl()`, `oklch()`, a named colour) in CSS, a `style` attribute, an SVG attribute or a Tailwind arbitrary value, and no class of Tailwind's default palette. `transparent`, `currentColor` and the CSS-wide keywords are allowed. A colour needed outside CSS (the Electron window's background, the Android splash screen, the website's `theme-color`) takes its value from the token data `horizon-design` exports, for each theme. Artwork and posters carry their own colours. The one exception, by the owner's decision: black behind the video (`--color-video-backdrop`, defined once in the app's stylesheet and allowed by name in the colour check). The second exception, by the owner's decision: the colour themes' palettes, defined once in `app/src/lib/colour-themes/colour-themes.css`, only as `oklch()` values of the custom properties of `horizon-design`'s colour tokens they replace, each for the dark and the light theme (allowed by that file and form in the colour check); their contrast is checked by a unit test against WCAG 2.2 AA (except light Sakura's primary colour, its dark theme's pale blossom pink by the owner's decision: everything drawn in it on a light page, its text, the focus ring, progress bars, selected states and the screen-border frame, may be almost invisible, and the test holds it to 1.5:1 only), and every other colour still comes from the tokens.
- Secondary buttons use `horizon-design`'s `tint` variant; `primary` is for the one main action of a screen, `ghost` for quiet controls (row arrows, navigation), `art` for buttons over artwork, `link` for links.
- Light and dark themes follow the system, with an override in settings.
- Icons come from the Mingcute set through `unplugin-icons` (`import Icon from '~icons/mingcute/…'`); no other icon source and no inline `<svg>` markup. Any other graphic is an asset file referenced by its path.
- Focus rings show on `:focus-visible` (Tailwind's `focus-visible:`), never on `:focus`.

### SvelteKit

- Read page state from `$app/state`, not `$app/stores`.
- Public data a route needs is read in its `load` function through the catalog client; on-device and live data (the library, backup status, the player, the room) lives in state classes created by the page or the layout, never read in `onMount` or an `$effect`.
- Route parameters (ids, room codes) are validated with SvelteKit param matchers (`src/params.ts`, which turn them into branded ids) and again by the module that uses them; an invalid one shows the not-found page.
- Navigation keeps the user's place: going back restores scroll position and the focused element, on every input.

## Roadmap

Milestones, in order. Each is one branch, reviewed at its level (Workflow, step 3), then squash-merged.

M1 (**Foundation**: workspace, justfile, linters and type checks, CI, the SvelteKit app with `horizon-design`, i18n, themes, the content security policy and its test, the Pages deploy) is merged. M2 turns its web deploy into the website and the shells.

| Id | Milestone | Review level |
|---|---|---|
| M2 | **Shells and website**: the Electron shell (secure window, app protocol, stream proxy, typed bridge, single instance, deep links, window state), the Android shell (Capacitor, TV launcher and banner, stream proxy, back button, app links), the website (landing, download and invite pages, assetlinks) on Pages, the packaging of every target and architecture (built in CI from M11), the content security policy for the shells, telescope folded into `packages/telescope/` (its tests in `just test`, the old repository archived, which keeps its history), the Daily maintenance workflow and pnpm's `minimumReleaseAge` (its release step arrives with M9) | 2 |
| M3 | **Catalog and pages**: the TMDB client (schemas, cache, retries, the unaired, specials, anime, adult and softcore rules), home, browse, search, title, season and person pages, hover previews, trailers, settings, visual effects, about | 3 |
| M4 | **Input and focus**: actions from keyboard, remote and controller, spatial navigation, on-screen keyboard text entry, TV layout, the screen border and its first-start setup | 3 |
| M5 | **Player**: telescope integration (with its changes), provider choice and fallback, the placeholder rule, hls.js playback, quality, audio tracks, controls, seek previews, double tap, playback speed, time display, skip, next episode, cinema mode, picture-in-picture, subtitles (listed and from a file) and their settings, the remote and controller controls | 2 |
| M6 | **Library**: watch progress, resume, watchlist, continue watching, history, watched marks, the merge rule | 3 |
| M7 | **Downloads**: native downloads in both shells, the Downloads page, pause, resume, cancel | 3 |
| M8 | **Backups**: the backup format, the backup folder on desktop and on Android (our plugin: Storage Access Framework, the `Documents` fallback and "All files access" on TVs without a picker), "Back up now", automatic backups, rotation, restore with merge or replace, the restore offered after a reinstall, status and errors | 2 |
| M9 | **Releases and updates**: the R2 bucket at `download.stargazing.tv`, the release recipe, signing (Android release key, self-signed Windows and macOS certificates), automatic updates on every platform, the Android feed and in-app install, the downloads unlisted behind an invite code (the app path, invite pointers, the download page's code form), the download page with real builds, install guides | 2 |
| M10 | **Watch together**: the backend (routing, CORS, errors, limits), room creation, the Room Durable Object (joining, ordering changes, the room's clock, presence, rejoin, limits, alarms), the kill switch, the room socket protocol, clock offset, drift correction, the room's provider and speed, invite links | 1 |
| M11 | **Release hardening**: the end-to-end suites (the multi-instance watch together suite included) and the packages of every target built in CI; the performance pass (budgets under the reference throttling, then Lighthouse CI) and the accessibility pass (axe on every page, then in CI); the release process; once M8 to M10 are merged and before the final audit, a UI pass with me (I list the interface issues, they are all fixed together in one batch, I look again, and it repeats until I'm satisfied); the final audit of the whole app. No device testing before the release: users report what breaks on their devices | 1 |

Milestones may be built in parallel on their own branches (by several agents); they are still reviewed and merged one at a time, in order.

## Decisions waiting on me

Add each new open decision here, and ask me about it before the milestone that needs it.

- **Rate limiting binding** (M10): built with it; Cloudflare's documentation lists no plan restriction for it (generally available since 2025), to be confirmed on the first production deploy.

Settled, for reference (each is described where it applies): the name `stargazing.tv` and the domain `stargazing.tv`; Cloudflare's free plan only; one `production` environment, the website and backend deployed by CI on every merge to `main`, builds published by releases; TMDB called from the app with its public key; telescope for streams, subtitles and skip times; our own player; desktop through Electron and Android through Capacitor, no web app, all distributed from a Cloudflare R2 bucket at `download.stargazing.tv` holding the latest release and the one it replaced (CI publishes to it with the Cloudflare token), never a store; downloads unlisted behind one invite code the owner chooses (the builds under a secret app path the shells have built in; anyone with the code, a link carrying it or a direct link can download); a theme switch on the website; on TVs without a folder picker, backups in `Documents/stargazing.tv/` with "All files access" asked only there; the validated dependencies listed under Dependencies; the interface in English only; Chromium 111 and Android 8.0 as the minimums; the QR code from `horizon-design`; no project licence and no licence check; the performance budget figures in `docs/architecture/performance.md`; Lighthouse's mobile profile as the performance reference; no privacy page; no "where to watch" section; trailers from YouTube's embedded player; watch together synced through each room's Durable Object (no WebRTC, no TURN); telescope folded into this repository, using verified providers only; downloads with our own audio muxing, one engine in the app for both shells, which only write the files; daily maintenance with automatic merges and releases (dependencies merged and released weekly, after 7 days of age; automatic releases only after the owner's first release, and only of maintenance's own changes, a `crush.wasm` or anime mapping refresh shipped at once as the last release plus that refresh); Rigel (Castle) and Capella (KissKH) as telescope's own providers too, after dramahq.tv's sources, found by the title's name, MovieBox left out, KissKH's MP4 files played as HLS made from their index; anime from MegaPlay as telescope's own providers Vega and Vega Dub (the original version first, English subtitles on by default when the audio isn't English, their intro and outro used when TheIntroDB has none), found through an anime mapping bundled in telescope; telescope validating with Valibot; content filters and the unaired rule applying to what a user browses on their own, never to a room's title; watch together without a host: every participant controls everything, a room is just an 8-character code anyone can join; the website in English only (its i18n layer kept); self-signed desktop certificates; x64 and arm64 desktop builds and one Android APK for every processor; automatic updates everywhere; placeholder videos treated as not aired, camera recordings (undetectable) shown, movies from their cinema release; no attribution or logo of TMDB or any other service; no portable builds but the Linux AppImage (x64 and arm64, updated by electron-updater, its file name without a version so an update replaces it under the same name; it runs everywhere, without Chromium's OS sandbox on systems that refuse unprivileged user namespaces, while the `.deb` and `.rpm` keep the sandbox); HSTS and HTTPS only; short download links to the download page's code form; the download domain's `.json` and `.yml` files cached at the edge by a Cache Rule matching their extension, Bot Fight Mode off; owner releases as `v<version>` tags on `main`; Android updates installed only when no video and no room is open (in the background, also over a paused video), the release key's fingerprint in the website's `assetlinks.json`; seek thumbnails from provider sprites only, until decoding is proven harmless; no usage notification for the backend's daily allowances (Cloudflare has none on the free plan), graceful degradation and the kill switch instead; a WAF rate limiting rule on the backend, kept by `just deploy`; a room's alarm every minute, with or without participants.

Settled about the process: level 1 reviews only for watch together and the final audit, level 2 or 3 elsewhere; squash merges; no component tests; the end-to-end suites, the packages in CI, the performance pass with Lighthouse CI and the accessibility pass with axe all in M11; no device testing before the release (users report problems on their devices); a UI pass with me in M11, before the final audit, repeated until I'm satisfied; lighter documentation; the update test before every automatic release, whatever its CI cost, on x64 Linux and Windows only, Android's update being checked by hand on each release the owner starts.

Settled about how we work:

- The GitHub repository `rayan-mazouz/stargazing.tv` is private. Each milestone is one pull request, merged once CI passes.
- I give the Cloudflare API token to the agent, which stores it straight into the GitHub secret `CLOUDFLARE_API_TOKEN` with `gh secret set` (the account id is the repository variable `CLOUDFLARE_ACCOUNT_ID`), without printing it or writing it to a file.
- Changes wanted in `horizon-design` are opened as detailed issues on `play-horizon/horizon-design` (never pull requests); I implement them and say when a release has them.
- New settings default to: autoplay next episode on, skip intros automatically off, skip outros off, show specials on, show adult titles off, show sexually suggestive titles on, seek step 10 s, anime audio Japanese (Vega's original version), subtitles off, quality always the best playable, visual effects automatic, colour theme Cobalt (`horizon-design`'s own colours), screen border 0, install updates automatically on.
- The logo, app icons, favicon and Android TV banner are designed in the repository, as finished artwork.
- The signing keys and certificates, with their passwords, are committed in `signing/` of the private repository, where CI signs releases from (my decision, knowing anyone with read access to the repository can sign builds); I keep my own copy too.

## Pre-commit and pre-push checklist

- [ ] `just lint`, `just check` and `just test` pass before every commit, and CI before a milestone is merged
- [ ] The review of the change's level (Workflow, step 3) run to its end, unless it is a small documentation-only edit
- [ ] Works with touch, mouse, keyboard only, D-pad only and a controller (D-pad and controller from M4 on, which builds them); focus is always visible and never lost; Back always works
- [ ] Docs updated where the change needs it; every new file has a header
- [ ] No leftovers: replaced code removed, nothing left unused, no mentions of earlier versions
- [ ] Everything from outside validated at the boundary; no `any`, no `as` (except `as const`), no `!`
- [ ] Nothing unaired reaches the interface; specials follow the setting
- [ ] The stream proxy forwards only what it allows; the player never lowers quality on its own; subtitles rendered as text
- [ ] Electron: isolation, sandbox and navigation rules unchanged; every IPC message validated
- [ ] Backups: atomic writes checked by reading back; rotation deletes only this device's backup files; restore validates everything before changing anything
- [ ] Room socket messages validated, sized and rate-limited on both sides; the backend logs nothing about rooms
- [ ] No new external service, no new origin in the content security policy, no telemetry; no secret in the repository (beyond the signing material in `signing/`, by the owner's decision), a log or an output
- [ ] Every new dependency validated by me and listed in `docs/dependencies.md`
- [ ] Every interface string through i18n; no hardcoded colour; icon-only controls have a tooltip
- [ ] Svelte files pass `svelte-autofixer`; runes only, no Svelte 4 syntax
- [ ] No cryptic or made-up abbreviation in a name
- [ ] Comments say why; suppressions carry a reason; no commented-out code, no separator comments
- [ ] One focused change; `TYPE: summary` subject under the limit, body only if needed, no AI attribution or authorship
