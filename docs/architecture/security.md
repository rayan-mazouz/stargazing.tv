# Security

This page covers the parts in place so far: the app's content security policy, the website's
policy and response headers, and the conventions the tooling enforces. The shells' own rules (the
stream proxy, navigation, permissions) are in [The desktop app](desktop.md) and
[The Android app](android.md). The rules themselves are in `AGENTS.md`, Security.

## The app's content security policy

Every page of the app carries a policy as a `<meta http-equiv="content-security-policy">` tag, written by
SvelteKit from the `csp` option of its Vite plugin, in hash mode: SvelteKit adds the SHA-256 of
each inline script it generates (the one that starts the app) to `script-src`. The directives
come from `contentSecurityPolicyDirectives` in
`app/src/lib/configuration/content-security-policy.ts`, built from the public configuration and
TMDB's and telescope's origins. In production:

| Directive                               | Value                                                                            | Why                                                                                                                                                                                                                                                                                                                                                                  |
| --------------------------------------- | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `default-src`                           | `'none'`                                                                         | Everything not listed is refused (frames included)                                                                                                                                                                                                                                                                                                                   |
| `script-src`                            | `'self'`, `'wasm-unsafe-eval'` and SvelteKit's hashes                            | Our bundles, and telescope's bundled `crush.wasm`; never `'unsafe-inline'` or `'unsafe-eval'`                                                                                                                                                                                                                                                                        |
| `style-src`                             | `'self'`                                                                         | Our stylesheet only                                                                                                                                                                                                                                                                                                                                                  |
| `style-src-attr`                        | `'unsafe-hashes'` and one hash                                                   | See below                                                                                                                                                                                                                                                                                                                                                            |
| `connect-src`                           | `'self'`, TMDB's API, telescope's services, the backend over `https:` and `wss:` | TMDB; the stream API (`api2.wing.st`), subtitles (`subs2.wing.st`), skip times (`api.theintrodb.org`), Castle's API (`api.hlowb.com`, `api.fstcy.com`: Rigel's, whose video requests are `POST`s the proxy doesn't forward); the backend and its sockets; `'self'` is the stream proxy (MegaPlay's pages and sources, Vega's, and KissKH's API, Capella's, included) |
| `img-src`                               | `'self'`, `https://image.tmdb.org`                                               | Our assets, seek-preview sprites through the stream proxy, TMDB's artwork                                                                                                                                                                                                                                                                                            |
| `media-src`                             | `'self'`, `blob:`                                                                | The player's media source (Media Source Extensions hands the `<video>` a `blob:` URL)                                                                                                                                                                                                                                                                                |
| `worker-src`                            | `'self'`                                                                         | hls.js's worker and the downloads worker, served from the app's own files                                                                                                                                                                                                                                                                                            |
| `font-src`                              | `'self'`                                                                         | `horizon-design`'s fonts, bundled with the app                                                                                                                                                                                                                                                                                                                       |
| `frame-src`                             | `https://www.youtube-nocookie.com`                                               | The trailers' embedded player                                                                                                                                                                                                                                                                                                                                        |
| `object-src`, `base-uri`, `form-action` | `'none'`                                                                         | No plugins, no `<base>`, no form submissions                                                                                                                                                                                                                                                                                                                         |

Directives arrive with the milestone that first needs them, so the policy never allows what the
app doesn't use yet. Stream hosts are never allowed: their files come
through the same-origin stream proxy. telescope's origins are listed in
`app/src/lib/streams/telescope-origins.ts`, and a test checks telescope calls nothing else.

**The one inline style attribute.** Styles Svelte applies at run time go through the CSSOM
(`element.style.cssText`), which a policy doesn't restrict. A `style` attribute written in a
component's markup, though, is parsed with the HTML and blocked without `'unsafe-inline'`. The
app has exactly one: SvelteKit's route announcer (`#svelte-announcer`), the live region that
reads each new page's title to screen readers, hidden visually by its style attribute.
`style-src-attr 'unsafe-hashes' 'sha256-…'` allows that exact attribute and nothing else
(`ROUTE_ANNOUNCER_STYLE_HASH`). Our own components never use a `style` attribute: values reach
CSS through `style:--name={value}`, which Svelte applies through the CSSOM.

**The pre-paint theme script** (`app/static/theme.js`) is a file, loaded with
`<script src>`, so `script-src 'self'` covers it with no hash or exception.

**In the desktop app** the `app` scheme also sends the same policy as a header, plus
`frame-ancestors 'none'`, read back from the built `index.html` at start
([The desktop app](desktop.md#the-apps-origin)).
**In the Android app** every bundled file but the pages carries the same policy as a header,
read back from the bundled `index.html` at start, so worker scripts, which take their policy from
their own response, are held to it too ([The Android app](android.md#the-shell)).

**Order in `<head>`.** A policy in a `<meta>` tag applies only to what comes after it, so
`app/src/app.html` puts `%sveltekit.head%` (where SvelteKit writes the policy, first) before
any resource: the theme script comes after it. The end-to-end suite checks the policy comes
before every script, link and style in `<head>`.

**Tests.** `content-security-policy.test.ts` checks the directives for both environments.
`tests/content-security-policy.e2e.ts` reads the built `index.html` and checks the policy is
there, once, and exactly as above. Every end-to-end test fails on any policy violation the
browser reports (`tests/page-health.ts`), so a SvelteKit update that changes the announcer's
style, or any new inline script or style, is caught.

## The website

The website (`website/`, see [The website](website.md)) shows only its own pages, styles, fonts
and images, and loads nothing from another origin; its download page reads two small JSON files
from the download bucket.

**Its policy** (`website/src/lib/configuration/content-security-policy.ts`), a `<meta>` tag in
every prerendered page and in the invite shell, in hash mode:

| Directive                               | Value                           | Why                                                                                                                                                               |
| --------------------------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `default-src`                           | `'none'`                        | Everything not listed is refused                                                                                                                                  |
| `script-src`                            | `'self'` and SvelteKit's hashes | Our bundles and the theme script; no `'wasm-unsafe-eval'`                                                                                                         |
| `style-src`                             | `'self'`                        | Our stylesheets only                                                                                                                                              |
| `style-src-attr`                        | `'unsafe-hashes'` and one hash  | SvelteKit's route announcer, as in the app                                                                                                                        |
| `connect-src`                           | `'self'`, the download origin   | SvelteKit's version check after a failed navigation; the download page's invite pointer and release manifest (`PUBLIC_DOWNLOAD_ORIGIN`, the policy built from it) |
| `img-src`, `font-src`                   | `'self'`                        | The icon, `horizon-design`'s fonts                                                                                                                                |
| `object-src`, `base-uri`, `form-action` | `'none'`                        | No plugins, no `<base>`, no form submissions                                                                                                                      |

The pages are prerendered, so a `style` attribute in a component's markup would land in the
HTML and be blocked: the website's components never write one. The end-to-end suite
(`website/tests/content-security-policy.e2e.ts`) reads every built page and checks the exact
policy, before every resource, and that no page holds a `style` attribute; every other test fails
on a policy violation.

**Its response headers.** Cloudflare Pages adds the headers in `website/static/_headers` to every
response:

- `Content-Security-Policy: frame-ancestors 'none'`: no site may frame the website (this directive
  is ignored in a `<meta>` policy, so it is sent as a header; the two policies apply together).
- `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` (a
  download link or any link off the website sends only the origin, never an invite's room code),
  `Cross-Origin-Opener-Policy: same-origin`.
- `Permissions-Policy`: every powerful feature denied (camera, microphone, geolocation, payment,
  USB, serial, HID, Bluetooth, sensors, encrypted media, autoplay, fullscreen,
  picture-in-picture, the wake lock, …): the website uses none. Copying the room code uses the
  clipboard's default, our own page only.
- `Cache-Control: public, max-age=31536000, immutable` for `/_app/immutable/*`, the build's
  content-hashed files.

`website/src/lib/configuration/response-headers.test.ts` checks the file, and the end-to-end
suite, which serves the build with wrangler's emulation of Pages, checks every page is served
with them.

**Unlisted downloads.** The builds live under the bucket's app path, which nothing lists, and
the download page finds it through the invite code's pointer
([The website](website.md#the-download-page-unlisted-behind-an-invite-code)). That keeps them from
being found, not from being downloaded: anyone with the code, a link carrying it, or a build's
direct link can download, which the owner accepts. The code never leaves the browser (only its
SHA-256 is in an address), is stored nowhere, and travels in links only in the fragment, which
browsers never send. Neither the code nor the app path is in the repository or a log. The bucket's
CORS policy lets only the website's origin read it from a page (`scripts/download-cors.ts`).

**Links built from outside data.** The download links come from the release manifest, read in
the browser: the website builds each from the configured download origin, the pointer's validated
app path, the release's version and the validated file name, each segment percent-encoded, never
from a URL in the manifest. The invite page's room code is
validated by `parseRoomCode` before it reaches the page, which renders it as text and puts its
canonical form (8 symbols of Crockford base32) in the `stargazing://` link.

## Conventions the tooling enforces

`just lint` refuses: type assertions other than `as const` and non-null assertions; `enum` and
`namespace`; `eval`, `new Function` and string-to-code calls; writing `innerHTML`, `outerHTML` or
`insertAdjacentHTML`; `{@html}`; `KeyboardEvent.keyCode`, `which` and `charCode`;
`Math.random`; `console` outside a logging module; the deprecated `$app/stores`,
`$app/environment` and `$env/*` modules; hardcoded colours
(`scripts/check-colour-literals.ts`); and ESLint suppressions without a rule and a reason
(`scripts/check-suppressions.ts`). `pnpm audit` runs in `just lint`, in CI and every day.
