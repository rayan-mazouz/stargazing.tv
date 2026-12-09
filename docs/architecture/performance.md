# Performance

## Reference

Entry-level Android TV devices and cheap phones are who the app must be fast for. With no such
device to test on, the reference for every performance decision is Lighthouse's mobile profile:
a simulated slow CPU (4× slowdown) and a slow 4G network.

## Budgets

Checked by `just full` (`just budgets`) on every pull request and push. Raising one needs the
project owner's approval.

| Budget                                         | Limit           | Checked by                           |
| ---------------------------------------------- | --------------- | ------------------------------------ |
| JavaScript for the first screen (gzip)         | 130 KiB at most | `app/scripts/check-bundle-budget.ts` |
| Largest JavaScript chunk (gzip)                | 60 KiB at most  | `app/scripts/check-bundle-budget.ts` |
| Lighthouse performance score, mobile profile   | 90 at least     | `app/scripts/check-lighthouse.ts`    |
| Lighthouse accessibility score, mobile profile | 100             | `app/scripts/check-lighthouse.ts`    |

**The first screen** is what the home page needs before it can render: SvelteKit's entries, the
root layout and the home page, and every chunk they import statically, found by following the
build's Vite manifest from those roots (dynamic imports load on demand, so they don't count).
Sizes are gzip at level 9, a stable measure of how much code the app loads and parses, whether
it comes from the website or from the files bundled into the desktop and Android apps.

**Lighthouse** runs on the production builds served by `vite preview`: the app's home page and a
title page (`/movie/129`), with TMDB answered from the recorded fixtures
(`app/tests/tmdb-fixtures.ts`: lists, details, and images of a realistic weight), and the website's
landing and download pages. It drives Playwright's Chromium, started as a plain headless browser on
a debugging port of its own choosing (Lighthouse opens its own tabs, which a browser Playwright
launches refuses), with Playwright connected to it to answer TMDB. Each page is measured three
times and judged on its median score, so a single run slowed by a busy machine doesn't fail the
check; the median LCP, TBT, CLS and FCP are printed with it. `node app/scripts/check-lighthouse.ts
/ /movie/129` measures only the pages given; `LIGHTHOUSE_REPORTS=<folder>` saves every run's
report.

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

At M11 (medians of three runs), against the budgets above:

| Measure                  | Home   | Title page | Website (landing, download) |
| ------------------------ | ------ | ---------- | --------------------------- |
| Lighthouse performance   | 69     | 72         | 100, 100                    |
| Lighthouse accessibility | 100    | 100        | 100, 100                    |
| Largest Contentful Paint | 7.4 s  | 7.3 s      | 0.9 s                       |
| Total Blocking Time      | 320 ms | 230 ms     | 11 ms, 14 ms                |
| Cumulative Layout Shift  | 0      | 0.037      | 0                           |

JavaScript: 169 KiB for the first screen and 177 KiB for the largest chunk (hls.js, loaded with the
player only). The app misses three budgets set in M1, before the player, the library, downloads
and backups existed; new figures await the owner's approval.

Where the app's time goes under the mobile profile: its JavaScript is about 80 files, which the
simulated slow 4G fetches over HTTP/1.1's six connections in 2 to 3 s; then the home page waits for
the library to be read, TMDB's trending list, and the featured title's details, before it renders
(about 250 ms of work at 4× slowdown) and fetches the backdrop from TMDB's image host. In the
desktop and Android apps the JavaScript is read from the device, not the network.

## Browser target

The build targets Chromium 111 (`build.target` and `build.cssTarget` in `app/vite.config.ts`,
`browserslist` in `app/package.json`): the first version with the CSS Tailwind 4 and
`horizon-design`'s OKLCH colours need (`oklch()`, `color-mix()`, cascade layers, `@property`).
Nothing newer is assumed, since TVs often run old WebViews. The Android app shows a plain page
asking the user to update Android System WebView when it is older (see
[The Android app](android.md), The WebView check).
