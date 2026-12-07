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

**Lighthouse** runs on the production build served by `vite preview`, in Playwright's
Chromium, on the home page (the title page joins in M3). Each page is measured three times and
judged on its median score, so a single run slowed by a busy machine doesn't fail the check.

At the end of M1: 38 KiB for the first screen, 18 KiB for the largest chunk, Lighthouse 99 for
performance and 100 for accessibility.

## Browser target

The build targets Chromium 111 (`build.target` and `build.cssTarget` in `app/vite.config.ts`,
`browserslist` in `app/package.json`): the first version with the CSS Tailwind 4 and
`horizon-design`'s OKLCH colours need (`oklch()`, `color-mix()`, cascade layers, `@property`).
Nothing newer is assumed, since TVs often run old WebViews. The Android app shows a plain page
asking the user to update Android System WebView when it is older (see
[The Android app](android.md), The WebView check).
