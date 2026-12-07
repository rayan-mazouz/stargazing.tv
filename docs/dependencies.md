# Dependencies

Every dependency is validated by the project's owner before it is added (`AGENTS.md`,
Dependencies). The app and the website use only development dependencies: both are static
builds, so what reaches users is only the code bundled from them. The workspace packages
(`packages/*`) are TypeScript source their users bundle; each declares what its code imports as
a dependency (`valibot` for `@stargazing/room-protocol`). Versions are exact; the lockfile pins
the rest. The app and the website use the same versions.

## Framework (bundled into the app)

| Package                                    | Why                                                                                             |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| `svelte`                                   | The component framework (Svelte 5, runes)                                                       |
| `@sveltejs/kit`                            | Routing, loading, the build; run as a single-page app                                           |
| `@sveltejs/adapter-static`                 | Writes the static site, with `index.html` as the fallback for every path                        |
| `@sveltejs/vite-plugin-svelte`             | Svelte's Vite plugin, which SvelteKit's builds on                                               |
| `vite`                                     | The build tool                                                                                  |
| `tailwindcss`, `@tailwindcss/vite`         | Utility CSS, on `horizon-design`'s tokens                                                       |
| `horizon-design`                           | Every interface element, the design tokens, the theme controller, the fonts. Pinned exactly     |
| `unplugin-icons`, `@iconify-json/mingcute` | Mingcute icons compiled into Svelte components at build time                                    |
| `@inlang/paraglide-js`                     | The message catalog, compiled into tree-shakable functions                                      |
| `@inlang/plugin-message-format`            | Paraglide's JSON message format, loaded from `node_modules` so no build fetches code from a CDN |
| `valibot`                                  | Schemas: configuration (and later API responses, stored data, messages)                         |

## The Android app

| Package                                                   | Why                                                                                        |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `@capacitor/core`, `@capacitor/android`, `@capacitor/cli` | The Android shell: the WebView host, its bridge to native code, the native project's tools |
| `@capacitor/app`                                          | The Back button and App Links reaching the app (`backButton`, `appUrlOpen`)                |

The native project adds no library of its own: AndroidX `appcompat`, `coordinatorlayout` and
`webkit` (the WebView package's version) are Capacitor's, JUnit and AndroidX Test are its
template's, and Kotlin is compiled by the Android Gradle plugin.

`pnpm-workspace.yaml` overrides `@capacitor/cli`'s `tar` (7, which every 2026 `tar` advisory
affects) with `tar` 8.1.4; remove the override once `@capacitor/cli` depends on `tar` 8.

## Tooling

| Package                                                                        | Why                                                                                                                             |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `typescript`                                                                   | Type checking (6.0: `typescript-eslint` and `svelte-check` don't support 7 yet)                                                 |
| `svelte-check`                                                                 | Type checks Svelte components and the app's TypeScript                                                                          |
| `eslint`, `@eslint/js`, `typescript-eslint`, `eslint-plugin-svelte`, `globals` | Linting                                                                                                                         |
| `eslint-config-prettier`                                                       | Turns off the lint rules Prettier owns                                                                                          |
| `prettier`, `prettier-plugin-svelte`, `prettier-plugin-tailwindcss`            | Formatting, Svelte files, sorted Tailwind classes                                                                               |
| `@types/node`                                                                  | Node's types, for configuration files and scripts                                                                               |
| `wrangler`                                                                     | Deploys to Cloudflare Pages (and, later, the backend Worker); serves the website's build as Pages does for its end-to-end suite |

## Tests

| Package                                               | Why                                                                      |
| ----------------------------------------------------- | ------------------------------------------------------------------------ |
| `vitest`                                              | Unit and component tests                                                 |
| `@vitest/browser-playwright`, `vitest-browser-svelte` | Component tests in a real Chromium                                       |
| `@playwright/test`, `playwright`                      | The end-to-end suite, and the browser for component tests and Lighthouse |
| `@axe-core/playwright` (with `axe-core`)              | Automated accessibility checks of every page, in both themes             |
| `lighthouse`                                          | The performance and accessibility budgets                                |
