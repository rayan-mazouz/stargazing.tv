# Performance

## Reference

Entry-level Android TV devices and cheap phones are who the app must be fast for. With no such
device to test on, the reference for every performance decision is Lighthouse's mobile profile:
a simulated slow CPU (4× slowdown) and a slow 4G network.

## Budgets

Checked by `just full` (`just budgets`) on every pull request and push. Raising one needs the
project owner's approval.

| Budget                                           | Limit           | Checked by                           |
| ------------------------------------------------ | --------------- | ------------------------------------ |
| JavaScript for the first screen (gzip)           | 184 KiB at most | `app/scripts/check-bundle-budget.ts` |
| Largest JavaScript chunk except hls.js (gzip)    | 80 KiB at most  | `app/scripts/check-bundle-budget.ts` |
| hls.js's chunk (gzip)                            | 185 KiB at most | `app/scripts/check-bundle-budget.ts` |
| Lighthouse performance score, the app's pages    | 60 at least     | `app/scripts/check-lighthouse.ts`    |
| Lighthouse performance score, the website's      | 90 at least     | `app/scripts/check-lighthouse.ts`    |
| Lighthouse accessibility score, every page above | 100             | `app/scripts/check-lighthouse.ts`    |

Why these figures (set in M11, once the player, the library, downloads and backups existed):

- **First screen, 184 KiB**: what the home page needed (182.1 KiB) with a little room; 171.3 KiB
  since the cards' progress bar and the frame's rare banners (their alert) load on demand. It
  was 175 KiB until
  Vega's versions came in (one provider with an audio menu, the "Anime audio" setting, an
  episode's place), raised by the owner: the player state, which they extend, lives in the root
  layout so picture-in-picture outlives the player's page; then 177 KiB until search by
  description and the home page's recommendations, raised by the owner again: the catalog's
  topic, keyword and person requests live in the catalog client the root layout creates, and the
  recommendation rows in the home page (their loading and scoring load on demand); then 180 KiB
  until Back learned to skip the player's pages, raised by the owner again, with room for the
  next small changes (Back's history rules load on the first Back); then 182 KiB until the
  audio language and the menus across providers (the player state switches to another
  provider's language or quality, and remembers a language picked for a title), raised by the
  owner again (the stream proxy's `POST`, Betelgeuse's alone, loads on demand). It holds
  the shell, the catalog, the library, input and focus, i18n, and `horizon-design`'s components,
  among them the tooltip's positioning code, which the kit loaded eagerly then (about 18 KiB;
  on demand since `horizon-design` 3.5.0). Everything else (the player, downloads, backups, a
  watch-together room, dialogs) loads on demand.
- **Largest chunk, 80 KiB**: no chunk of ours, nor any other dependency's, may grow past it, so
  code keeps being split by route and feature. The largest today is the downloads worker (75.6
  KiB), which loads only when a download runs. It was 60 KiB until Vega (anime from MegaPlay)
  came in, then 62 KiB, raised by the owner: Vega's code and its anime mapping load on the first
  lookup, in a chunk of their own (48 KiB), but the worker keeps the part of Valibot both share,
  and the streams' new fields. The owner raised it to 80 KiB for telescope's own providers
  (Rigel, Capella, Betelgeuse, Deneb, Spica) and the MP4 files played as HLS, which every
  download's lookup needs.
- **hls.js, 185 KiB**: hls.js is one module of about 174 KiB that can't be split, and it loads
  only with the player. Its light build is smaller but drops alternate audio renditions, which
  some providers' streams need. The build puts it in a chunk of its own, named `hls`
  (`app/scripts/hls-chunk-name.ts`), which the check finds in the Vite manifest by that name.
- **The app's performance score, 60**: a guard against regressions, not a target. Lighthouse
  measures the app as a website fetched over a slow network, while the shells read it from the
  device; what it still measures faithfully (TMDB's requests and images, the main thread's work)
  is what the score guards. The scores today are 75 to 76 here, 60 to 73 on a CI runner whose
  speed decides the emulated profile's ceiling; 60 keeps the guard usable there, where a run that
  dipped below 65 passed on the page itself.
- **The website's performance score, 90**: the website is a real website, small and prerendered,
  and scores 100.
- **Accessibility, 100**: WCAG 2.2 AA everywhere (AGENTS.md, Accessibility).

**The first screen** is what the home page needs before it can render: SvelteKit's entries, the
root layout and the home page, and every chunk they import statically, found by following the
build's Vite manifest from those roots (dynamic imports load on demand, so they don't count).
Sizes are gzip at level 9, a stable measure of how much code the app loads and parses, whether
it comes from the website or from the files bundled into the desktop and Android apps.

**Lighthouse** runs on the production builds served by Vite's preview server: the app's home
page and a title page (`/movie/129`), as an installation past its welcome screen (Lighthouse
clears the storage before each run, which would measure the welcome screen over every page), with
TMDB answered from the recorded fixtures
(`app/tests/tmdb-fixtures.ts`: lists, details with their card's artwork, and images of a
realistic weight, logos of their own shape), and the website's landing and download pages. It
drives Playwright's Chromium, started as a plain headless browser on a debugging port of its own
choosing (Lighthouse opens its own tabs, which a browser Playwright launches refuses), with
Playwright connected to it to answer TMDB. Each page is measured three times and judged on its
median score, so a single run slowed by a busy machine doesn't fail the check; the median LCP,
TBT, CLS and FCP are printed with it. `node app/scripts/check-lighthouse.ts / /movie/129`
measures only the pages given; `LIGHTHOUSE_REPORTS=<folder>` saves every run's report.

**The app is served over HTTP/2.** The shells read the app's files from the device, with no limit
on how many load at once. Over HTTP/1.1, Lighthouse's simulation would queue the app's 80-odd
JavaScript files on six connections, a cost no user ever pays. Browsers speak HTTP/2 only over
TLS, so the check serves the app with a throwaway self-signed certificate it makes at run time
(`openssl`), and starts Chromium with `--ignore-certificate-errors`. The website keeps HTTP/1.1,
the stricter measure: Cloudflare Pages serves it to today's browsers over HTTP/2 or HTTP/3.

**Frame budgets** (Performance in AGENTS.md) were measured by hand in M11, under the reference
throttling (4× CPU slowdown), in Chromium at 1920 × 1080, with the end-to-end suite's fake stream
host: frame intervals from `requestAnimationFrame`, and the Long Animation Frames API.

| Measured                                 | Result (M11)                                    |
| ---------------------------------------- | ----------------------------------------------- |
| Playing, controls hidden                 | p95 17 ms, longest 29 ms, no long frame         |
| Playing, controls shown                  | p95 17 ms, longest 31 ms, no long frame         |
| Moving along the seek bar (time preview) | p95 21 ms, longest 26 ms, no long frame         |
| Playing with subtitles shown             | p95 17 ms, longest 19 ms, no long frame         |
| Serializing a full library backup        | longest chunk 8.4 ms (19 chunks; 22 ms at once) |

The full library is the most it keeps (3,000 progress entries, 1,000 watchlist entries, 1.1 MB of
JSON), written 200 entries at a time (`backup-serialization.ts`).

At the end of M1: 38 KiB for the first screen, 18 KiB for the largest chunk, Lighthouse 99 for
performance and 100 for accessibility.

At M11 (medians of three runs, the app over HTTP/2):

| Measure                  | Home   | Title page | Website (landing, download) |
| ------------------------ | ------ | ---------- | --------------------------- |
| Lighthouse performance   | 73     | 75         | 100, 100                    |
| Lighthouse accessibility | 100    | 100        | 100, 100                    |
| Largest Contentful Paint | 6.7 s  | 6.3 s      | 0.9 s, 0.9 s                |
| Total Blocking Time      | 210 ms | 170 ms     | 9 ms, 23 ms                 |
| Cumulative Layout Shift  | 0      | 0          | 0, 0                        |

JavaScript: 169 KiB for the first screen, 59 KiB for the largest chunk of ours (the downloads
worker) and 174 KiB for hls.js. Scores vary by two or three points from one run to the next.

With watch together (M10) and `horizon-design` 3.5.0 in, measured again: the first screen had
grown to 186 KiB, over its budget. `horizon-design` 3.5.0 loads its tooltip's positioning on
demand (about 18 KiB less), but the room's Back guard, in the root layout, brought its
confirmation's alert dialog (dialog, focus trap, dismissable layers) to every page, and the title
page's Watch together button its display name dialog (dialog, field, input): both now load the
first time they ask (`RoomLeaveDialog`, `StartRoomDialog`). The room's light frame stays (the
watch-together state, its banner and notices, the room protocol's schemas: about 10 KiB); the room
itself loads on demand when the user starts or joins one.

| Measure                        | Before  | After   |
| ------------------------------ | ------- | ------- |
| First screen (gzip)            | 186 KiB | 166 KiB |
| Title page's JavaScript (gzip) | 218 KiB | 204 KiB |
| Largest chunk of ours (gzip)   | 59 KiB  | 59 KiB  |
| hls.js (gzip)                  | 174 KiB | 174 KiB |

Lighthouse after (medians of three runs, the app over HTTP/2): home 69, title page 73, website
100 and 100, accessibility 100 everywhere; LCP 6.6 s and 5.8 s, TBT 363 ms and 223 ms, CLS 0.
These were measured on a machine busy with other work, which lengthens the main thread's tasks
that Total Blocking Time counts: the same build measured minutes apart scored 52 to 76 on the
home page, and M11's build measured there at the same time scored no better.

Where the app's time goes under the mobile profile: the first paint comes at 0.9 s; the largest
one is the backdrop at the top of the page, which waits for the library to be read and TMDB's
first list, then shares the simulated slow 4G (1.6 Mbit/s) with the posters of the first rows:
the home page loads about 1.3 MB of images from TMDB's image host, 43 requests, which take most
of its 6.7 s. In the desktop and Android apps the JavaScript is read from the device, not the
network.

The home page shows its featured banner before the featured title's details arrive (a 100 KB
response): the backdrop shows at once in the space the banner takes, and the logo, facts,
synopsis and actions appear when the details do, inside that space, so nothing moves. Measured
against waiting for the details (three runs each, twice): LCP 6.94 s and 7.02 s down to 6.79 s
and 6.80 s, performance 74 to 75, CLS 0 either way.

The first screen leaves the network to the page's own images: the prefetch of the navigation's
destinations (their code and TMDB lists) starts 4 s after the app does (`destination-prefetch.ts`),
and the rows' posters (under a backdrop) load at a low priority, so the backdrop comes first. Measured (five runs
each, past the welcome screen): the home page's LCP 7.18 s down to 6.57 s, the title page's 7.46 s
down to 6.20 s, performance 74 and 75 up to 76.

## Browser target

The build targets Chromium 111 (`build.target` and `build.cssTarget` in `app/vite.config.ts`,
`browserslist` in `app/package.json`): the first version with the CSS Tailwind 4 and
`horizon-design`'s OKLCH colours need (`oklch()`, `color-mix()`, cascade layers, `@property`).
Nothing newer is assumed, since TVs often run old WebViews. The Android app shows a plain page
asking the user to update Android System WebView when it is older (see
[The Android app](android.md), The WebView check).
