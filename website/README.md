# website

The static website at <https://stargazing.tv>: what the app is, its downloads, and the page
invite links open. A SvelteKit 3 project prerendered with `adapter-static`, in English (at `/`)
and French (at `/fr/`), styled with Tailwind 4 and `horizon-design`, with its text in Paraglide's
message catalogs. Cloudflare Pages serves it as static files. How it works and why:
[docs/architecture/website.md](../docs/architecture/website.md).

## Pages

| Address                                   | Page                                                                                  |
| ----------------------------------------- | ------------------------------------------------------------------------------------- |
| `/`, `/fr`                                | The landing page: what the app does                                                   |
| `/download`, `/fr/download`               | The latest release's builds, the visitor's platform first, and how to install on each |
| `/together/{code}`, `/fr/together/{code}` | The invite page: the room code, a button that opens the desktop app, the downloads    |
| Any other address                         | The not-found page (`404.html`, `fr/404.html`), with the status 404                   |

`/.well-known/assetlinks.json` (Android
App Links) comes once the Android release key exists (its fingerprint).

## Layout

| Path                                   | What it holds                                                                                                                                                                                       |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/routes/`                          | SvelteKit routes, thin: each gives its page its `<head>` and composes the modules below                                                                                                             |
| `src/lib/frame/`                       | The frame of every page (header, footer, language switcher), the wordmark, the night-sky artwork, `<head>` entries, internal links, the not-found page, the stylesheet                              |
| `src/lib/landing/`                     | The landing page                                                                                                                                                                                    |
| `src/lib/download/`                    | The download page: platforms, builds, the suggestion for the visitor's device, install steps                                                                                                        |
| `src/lib/invite/`                      | The invite page                                                                                                                                                                                     |
| `src/lib/releases/`                    | The release manifest (format, validation), reading the latest release from the download bucket, download links, the visitor's platform, and the Vite plugin that gives the pages the latest release |
| `src/lib/configuration/`               | The configuration's schemas and the content security policy                                                                                                                                         |
| `src/lib/i18n/`                        | The invite page's language from the browser; Paraglide's compiled messages (`messages/`, generated, not committed)                                                                                  |
| `src/hooks*.ts`, `src/params.ts`       | Paraglide's locale per page and address rerouting, the room code matcher                                                                                                                            |
| `src/env.ts`                           | The environment variables SvelteKit exposes through `$app/env/public`                                                                                                                               |
| `messages/en.json`, `messages/fr.json` | The message catalogs: every string of the website, in each language                                                                                                                                 |
| `static/`                              | Files served as they are: `_headers`, the theme script, the icon                                                                                                                                    |
| `scripts/`                             | The messages' compiler                                                                                                                                                                              |
| `tests/`                               | The end-to-end suite (Playwright, against wrangler's emulation of Pages), and the release fixture                                                                                                   |
| `.env`, `.env.production`              | The public configuration of each environment                                                                                                                                                        |
| `i18n.config.ts`                       | Paraglide's compiler options, shared by the build and `just generate`                                                                                                                               |

Modules are imported through the `#lib/*` alias (`package.json`, `imports`).

## Configuration

| Variable                 | Production                       | Local                   |
| ------------------------ | -------------------------------- | ----------------------- |
| `PUBLIC_WEBSITE_ORIGIN`  | `https://stargazing.tv`          | `http://localhost:5174` |
| `PUBLIC_DOWNLOAD_ORIGIN` | `https://download.stargazing.tv` | the same                |

The website's origin makes the canonical and alternate-language links absolute; the download
origin, the R2 bucket holding the latest release, is where the download links point. Both are
public and validated at build time (`src/env.ts`).

The download and invite pages list the latest release, which the build reads from the bucket's
`release.json` (a 404 means no release yet), or from the manifest file named by
`RELEASE_MANIFEST`: `just build` and `just website` use the tests' fixture
(`tests/fixtures/release.json`), so only `just deploy` reads the bucket. See
[the release manifest](../docs/architecture/website.md#the-release-manifest).

## Running and testing

From the repository's root:

- `just website` (private) serves the website at <http://localhost:5174>.
- `just test` runs its unit tests (`*.test.ts`, in Node).
- `just full` also builds it for production and runs the end-to-end suite (`tests/*.e2e.ts`)
  against `wrangler pages dev`, which serves the build as Cloudflare Pages does (`_headers`,
  `_redirects`, the nearest `404.html`).
- `just deploy` (CI, on every merge to `main`) builds the website with the latest release and
  deploys it to Cloudflare Pages.

## Writing text

Every string is a message in `messages/en.json` and `messages/fr.json` (the same keys in both),
used as `m.message_name()` from `#lib/i18n/messages/messages.js`; a page's messages come in the
language of its address. Dates and sizes are formatted with `Intl` in that language.

## Artwork

The icon (`static/favicon.png`) is rendered from `horizon-design`'s font and colour tokens by
`app/scripts/generate-artwork.ts` (`just artwork`); the output is committed. The night sky behind the
top of each page (`src/lib/frame/NightSky.svelte`) is drawn in CSS from the same tokens. There
are no screenshots of the app yet.
