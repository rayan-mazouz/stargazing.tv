# Dependencies

Every dependency is validated by the project's owner before it is added (`AGENTS.md`,
Dependencies). The app and the website use only development dependencies: both are static
builds, so what reaches users is only the code bundled from them. The workspace packages
(`packages/*`) are TypeScript source their users bundle; each declares what its code imports as
a dependency (`valibot` for `@stargazing/room-protocol`, `@stargazing/telescope` and
`@stargazing/bridge`, its only runtime dependency). Versions are exact; the lockfile pins
the rest. The app and the website use the same versions.

## Framework (bundled into the app)

| Package                                    | Why                                                                                                         |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `svelte`                                   | The component framework (Svelte 5, runes)                                                                   |
| `@sveltejs/kit`                            | Routing, loading, the build; run as a single-page app                                                       |
| `@sveltejs/adapter-static`                 | Writes the static site, with `index.html` as the fallback for every path                                    |
| `@sveltejs/vite-plugin-svelte`             | Svelte's Vite plugin, which SvelteKit's builds on                                                           |
| `vite`                                     | The build tool                                                                                              |
| `tailwindcss`, `@tailwindcss/vite`         | Utility CSS, on `horizon-design`'s tokens                                                                   |
| `horizon-design`                           | Every interface element, the design tokens, the theme controller, the fonts. Pinned exactly                 |
| `unplugin-icons`, `@iconify-json/mingcute` | Mingcute icons compiled into Svelte components at build time                                                |
| `@inlang/paraglide-js`                     | The message catalog, compiled into tree-shakable functions                                                  |
| `@inlang/plugin-message-format`            | Paraglide's JSON message format, loaded from `node_modules` so no build fetches code from a CDN             |
| `valibot`                                  | Schemas: configuration, room codes, telescope's replies, TMDB's responses, stored data (and later messages) |
| `idb`                                      | IndexedDB through promises, for the library                                                                 |
| `@bbc/tv-lrud-spatial`                     | Spatial navigation for remotes and controllers, on real DOM focus. Pinned exactly (still 0.0.x)             |
| `hls.js`                                   | The player's engine: HLS on Media Source Extensions, with its worker served from the app's files            |

## Bundled data

| Data                                                                                            | Why                                                                                                                                                                                                                       |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Model2Vec's `minishlab/potion-base-4M` (MIT), converted to `app/static/search/search-model.bin` | Static word embeddings for search understanding: words matched to concepts by meaning (the owner's choice over a transformer model or a generative one). Our own code reads it: no package (see `architecture/search.md`) |

## The Android app

| Package                                                   | Why                                                                                        |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `@capacitor/core`, `@capacitor/android`, `@capacitor/cli` | The Android shell: the WebView host, its bridge to native code, the native project's tools |
| `@capacitor/app`                                          | The Back button and App Links reaching the app (`backButton`, `appUrlOpen`)                |

The native project adds no library of its own: AndroidX `activity` (the activity's
picture-in-picture and leave-hint listeners), `appcompat`, `coordinatorlayout` and `webkit` (the
WebView package's version) are Capacitor's, at Capacitor's versions, JUnit and AndroidX Test are
its template's, and Kotlin is compiled by the Android Gradle plugin.

`@capacitor/cli` depends on `tar` 7, which every 2026 `tar` advisory affects:
`pnpm-workspace.yaml` overrides it (see below).

## The desktop app

| Package            | Why                                                                                                                                                                                    |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `electron`         | The desktop shell. Its binary is downloaded on first use                                                                                                                               |
| `electron-builder` | Packages the desktop app for each platform and flips Electron's fuses. Its `electron-winstaller` (for Squirrel.Windows, which we don't build) runs no install script                   |
| `electron-updater` | The desktop app's updates: reads the feeds, downloads and checks the SHA-512, installs on quit (NSIS, Squirrel.Mac, `.deb`, `.rpm`, AppImage). Kept on electron-builder's release line |

The desktop shell also uses `vite` (bundling the main process and the preload), `valibot` (the
bridge's schemas), `horizon-design` (the window's background colour) and Playwright (the smoke
test).

## Security overrides

`pnpm-workspace.yaml` moves vulnerable transitive dependencies to fixed releases (`overrides`,
each with its advisories and when to remove it): `tar` 7 (`@capacitor/cli`, electron-builder) to
8.1.4, and `minimatch` 9 and 10 (electron-builder) to 11.0.10. The advisory of `glob` 7
(GHSA-c6wh-w8c3-cv3g, in electron-builder, run only when packaging) has no fixed release its
callers can take: it is ignored by `auditConfig.ignoreGhsas`, with its reason, pending the
project owner's approval.

## Tooling

| Package                                                                        | Why                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `typescript`                                                                   | Type checking (6.0: `typescript-eslint` and `svelte-check` don't support 7 yet)                                                                                                                                       |
| `svelte-check`                                                                 | Type checks Svelte components and the app's TypeScript                                                                                                                                                                |
| `eslint`, `@eslint/js`, `typescript-eslint`, `eslint-plugin-svelte`, `globals` | Linting                                                                                                                                                                                                               |
| `eslint-config-prettier`                                                       | Turns off the lint rules Prettier owns                                                                                                                                                                                |
| `prettier`, `prettier-plugin-svelte`, `prettier-plugin-tailwindcss`            | Formatting, Svelte files, sorted Tailwind classes                                                                                                                                                                     |
| `@types/node`                                                                  | Node's types, for configuration files and scripts                                                                                                                                                                     |
| `wrangler`                                                                     | Deploys the website to Cloudflare Pages and the backend Worker; runs the backend locally (`wrangler dev`); serves the website's build as Pages does for its end-to-end suite                                          |
| `aws4fetch`                                                                    | Signs the release scripts' requests to R2's S3-compatible API (AWS Signature Version 4), for multipart uploads of the packages Cloudflare's API can't take in one request. Release scripts only; no dependencies, MIT |

## Tests

| Package                                  | Why                                                                                                                                                              |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vitest`                                 | Unit tests                                                                                                                                                       |
| `@cloudflare/vitest-plugin`              | The backend's tests in the Workers runtime, with real local Durable Objects (the renamed `@cloudflare/vitest-pool-workers`, approved by the owner on 2026-12-09) |
| `@playwright/test`, `playwright`         | The end-to-end suites, and the browser for the artwork and Lighthouse                                                                                            |
| `@axe-core/playwright` (with `axe-core`) | Automated accessibility checks of every page, in both themes                                                                                                     |
| `lighthouse`                             | The performance and accessibility budgets                                                                                                                        |
