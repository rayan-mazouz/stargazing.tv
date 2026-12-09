# website

The static website at <https://stargazing.tv>: what the app is, its downloads, and the page
invite links open. A SvelteKit 3 project prerendered with `adapter-static`, in English (at `/`)
and French (at `/fr/`), styled with Tailwind 4 and `horizon-design`, with its text in Paraglide's
message catalogs. Cloudflare Pages serves it as static files. How it works and why:
[docs/architecture/website.md](../docs/architecture/website.md).

## Pages

| Address                                   | Page                                                                                                               |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `/`, `/fr`                                | The landing page: what the app does                                                                                |
| `/download`, `/fr/download`               | The invite code's form, then the latest release's builds, the visitor's platform first, and how to install on each |
| `/together/{code}`, `/fr/together/{code}` | The invite page: the room code, a button that opens the desktop app, the way to the downloads                      |
| Any other address                         | The not-found page (`404.html`, `fr/404.html`), with the status 404                                                |

`/.well-known/assetlinks.json` (`static/.well-known/`) lets the Android app open invite links
(App Links): it names the app's package and its release key's SHA-256 fingerprint.

## Layout

| Path                                   | What it holds                                                                                                                                                                                          |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/routes/`                          | SvelteKit routes, thin: each gives its page its `<head>` and composes the modules below                                                                                                                |
| `src/lib/frame/`                       | The frame of every page (header, footer, language switcher, theme switch and `theme-color`), the wordmark, the night-sky artwork, `<head>` entries, internal links, the not-found page, the stylesheet |
| `src/lib/landing/`                     | The landing page                                                                                                                                                                                       |
| `src/lib/download/`                    | The download page: the invite code's form and its state, platforms, builds, the suggestion for the visitor's device, the shareable link, install steps                                                 |
| `src/lib/invite/`                      | The invite page                                                                                                                                                                                        |
| `src/lib/releases/`                    | Finding the latest release from an invite code, the download bucket's addresses, the address fragment, the visitor's platform (the formats are in `@stargazing/releases`)                              |
| `src/lib/configuration/`               | The configuration's schemas and the content security policy                                                                                                                                            |
| `src/lib/i18n/`                        | The invite page's language from the browser; Paraglide's compiled messages (`messages/`, generated, not committed)                                                                                     |
| `src/hooks*.ts`, `src/params.ts`       | Paraglide's locale per page and address rerouting, the room code matcher                                                                                                                               |
| `src/env.ts`                           | The environment variables SvelteKit exposes through `$app/env/public`                                                                                                                                  |
| `messages/en.json`, `messages/fr.json` | The message catalogs: every string of the website, in each language                                                                                                                                    |
| `static/`                              | Files served as they are: `_headers`, `_redirects` (short links, invite pages), the theme script, the icon                                                                                             |
| `scripts/`                             | The messages' compiler                                                                                                                                                                                 |
| `tests/`                               | The end-to-end suite (Playwright, against wrangler's emulation of Pages, with a fake download bucket), and the release fixture                                                                         |
| `.env`, `.env.production`              | The public configuration of each environment                                                                                                                                                           |
| `i18n.config.ts`                       | Paraglide's compiler options, shared by the build and `just generate`                                                                                                                                  |

Modules are imported through the `#lib/*` alias (`package.json`, `imports`).

## Configuration

| Variable                 | Production                       | Local                   |
| ------------------------ | -------------------------------- | ----------------------- |
| `PUBLIC_WEBSITE_ORIGIN`  | `https://stargazing.tv`          | `http://localhost:5174` |
| `PUBLIC_DOWNLOAD_ORIGIN` | `https://download.stargazing.tv` | the same                |

The website's origin makes the canonical and alternate-language links absolute; the download
origin, the R2 bucket holding the latest release, is where the download page reads an invite
code's pointer and the release manifest, and where the download links point. Both are
public and validated at build time (`src/env.ts`).

The build reads nothing from the bucket, and needs no invite code: the download page reads the
release in the visitor's browser, from the code they type. The local development server's origin
isn't one the bucket's CORS policy allows, so its download page shows the form but can't look a
code up. See
[the download page](../docs/architecture/website.md#the-download-page-unlisted-behind-an-invite-code).

## Running and testing

From the repository's root:

- `just website` (private) serves the website at <http://localhost:5174>.
- `just test` runs its unit tests (`*.test.ts`, in Node).
- `just full` also builds it for production and runs the end-to-end suite (`tests/*.e2e.ts`)
  against `wrangler pages dev`, which serves the build as Cloudflare Pages does (`_headers`,
  `_redirects`, the nearest `404.html`).
- `just deploy` (CI, on every merge to `main`) builds the website and deploys it to Cloudflare
  Pages. Neither a release nor a new invite code needs a deploy.

## Writing text

Every string is a message in `messages/en.json` and `messages/fr.json` (the same keys in both),
used as `m.message_name()` from `#lib/i18n/messages/messages.js`; a page's messages come in the
language of its address. Dates and sizes are formatted with `Intl` in that language.

## Artwork

The icon (`static/favicon.png`) is rendered from `horizon-design`'s font and colour tokens by
`app/scripts/generate-artwork.ts` (`just artwork`); the output is committed. The night sky behind the
top of each page (`src/lib/frame/NightSky.svelte`) is drawn in CSS from the same tokens. There
are no screenshots of the app yet.
