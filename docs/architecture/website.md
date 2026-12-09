# The website

`website/` is the static website at `stargazing.tv`: the landing page, the download page, the
invite page that invite links open, and the not-found page, in English and French. It is not
the app: the app only runs inside the desktop and Android shells. The two are separate SvelteKit
projects that share `horizon-design`, Tailwind and Paraglide, and the room codes of
`packages/room-protocol`.

## Prerendered, on Cloudflare Pages

Every page is prerendered when the website is built (`adapter-static`), so Pages serves plain
files, and the pages are complete without scripts. Scripts then take over (SvelteKit's client
router) for what only the browser knows: the visitor's platform and language, the invite's
room code, and the downloads an invite code unlocks.

| Built file                          | Served at                                                                                                          |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `index.html`, `fr.html`             | `/`, `/fr`                                                                                                         |
| `download.html`, `fr/download.html` | `/download`, `/fr/download`                                                                                        |
| `404.html`, `fr/404.html`           | Any other address, with the status 404 (Pages serves the nearest `404.html`; a French address gets the French one) |
| `invite.html`                       | `/together/*` and `/fr/together/*`, with the status 200 (`static/_redirects`)                                      |

**Invite pages** can't be prerendered: any room code is a page. The route
`together/[code=roomCode]` is rendered in the browser only (`ssr = false`), from `invite.html`,
the build's fallback page: an empty shell that starts SvelteKit's router, which reads the address.
The `roomCode` matcher (`src/params.ts`) accepts a code as people and links write it (any case,
dashes anywhere, `I`, `L` and `O` read as `1`, `1` and `0`, as Crockford's base32 specifies;
`parseRoomCode` in `@stargazing/room-protocol`) and gives the page its canonical form; any other
code shows the not-found page. The page shows the code in groups of four with a copy button, a
button that opens the desktop app on the room (`stargazing://together/{CODE}`, the link the
desktop app registers), what to do on Android (App Links open the app directly, so a visitor who
reaches the page in a browser either lacks the app or opened the link inside the browser), and
the downloads. It is `noindex`: the code is the room's only key.

Asset paths are absolute (`paths.relative = false`), since `404.html` and `invite.html` are
served at any depth.

## Languages

Paraglide's `url` strategy reads the locale from the address: English without a prefix, French
under `/fr`. The routes exist once: the `reroute` hook (`src/hooks.ts`) strips the prefix, so
`/fr/download` is the route `/download`. While prerendering, Paraglide's middleware
(`src/hooks.server.ts`) gives each page the locale of its address and writes it into
`<html lang>`.

- Each page links to its address in every language (`<link rel="alternate" hreflang>`, English as
  `x-default`) and gives its canonical address, absolute on `PUBLIC_WEBSITE_ORIGIN`
  (`src/lib/frame/PageHead.svelte`).
- **The language switcher** (in the header and the footer) links to the same page in the other
  language, named in that language and marked with `lang` and `hreflang`. It loads the page
  afresh (`data-sveltekit-reload`), so the whole document, `<html lang>` included, is in the new
  language; links within a page's language stay client-side.
- **Invite links** carry no language (the app builds `https://stargazing.tv/together/{code}`).
  When the website starts on an English invite address (`src/hooks.client.ts`), a visitor who
  arrived from elsewhere and whose browser prefers French (`navigator.languages`) is moved to the
  French address before anything renders. A visitor who came from the website itself (the
  referrer is the website) keeps the language they picked. `<html lang>` follows the address,
  since `invite.html` is one shell for both languages.

## The download page: unlisted, behind an invite code

The builds are unlisted (the owner's decision): they live in the download bucket under the app
path, a long random folder nothing links to, and R2's public buckets can't be listed (see
[Releases and updates](releases.md#the-bucket-unlisted-downloads)). The download page finds them
through the invite code the visitor types:

1. The code is normalized as `@stargazing/releases/invite-pointer` does it (upper case, spaces
   and dashes dropped, 8 to 64 letters and digits; anything else is refused before any read) and
   hashed in the browser with Web Crypto's SHA-256.
2. The page reads the pointer `{PUBLIC_DOWNLOAD_ORIGIN}/invite/{SHA-256}.json`, which names the
   app path, then `{PUBLIC_DOWNLOAD_ORIGIN}/{app path}/release.json`, and validates both in full
   (`src/lib/releases/release-lookup.ts`).
3. It lists the release's builds, the visitor's platform first, and offers a link that carries
   the code.

| What the bucket answers                                 | What the page says                                                          |
| ------------------------------------------------------- | --------------------------------------------------------------------------- |
| No pointer (404)                                        | The code doesn't work; nothing more, so a wrong code learns nothing         |
| A pointer, no manifest (404)                            | The code works, and the first release is coming (the code can be set first) |
| Another status, a redirect, a file too large or invalid | The downloads are unavailable right now; try again later                    |
| No answer, or none in 15 seconds                        | The downloads can't be reached; check the connection and try again          |

- **The code never leaves the browser**: only its SHA-256 is in an address. It is kept nowhere,
  no cookie and no storage; the field has no `name`, and the policy allows no form action.
- **The shareable link** carries the code in the address's fragment, `/download#code=…`
  (`src/lib/releases/download-fragment.ts`), never in a query string: browsers never send a
  fragment, so the code never reaches a server or its logs. Opening it, or changing the fragment
  of the page already shown, looks the code up at once. The page says that anyone with the link
  can download the app.
- **Reads past the edge cache**: each read carries a query string of its own (`?fresh=` and a
  random UUID). The bucket's documents may be cached at the edge, and the cache key includes the
  query string, so the page always gets the bucket's own copy: never a manifest from before the
  latest release, and always CORS headers for this request (an edge copy cached from an app's
  update check, which sends no `Origin`, has none). Each lookup is two reads of R2, which
  invite-only downloads keep rare.
- **Reading the bucket from a page** needs two permissions: the policy's `connect-src` names the
  download origin (built from `PUBLIC_DOWNLOAD_ORIGIN`, see Security), and the bucket's CORS
  policy allows `GET` from the website's origin only (`scripts/download-cors.ts`, kept by
  `just deploy`). The downloads themselves are plain links, which neither concerns. The local
  development server's origin isn't allowed: it shows the form, and its lookups fail; the
  end-to-end suite serves a fake bucket instead.
- **Nothing is read at build time**: the website's build doesn't depend on the bucket, the invite
  code or a release, so a release or a new invite code needs no deploy.

Each platform shows its requirements and install steps from the start, its download links once a
code works: Windows (one installer for x64 and ARM64), macOS (a disk image for Apple silicon and
one for Intel), Linux (`.deb` and `.rpm`, x64 and ARM64) and Android (one APK for phones, tablets
and Android TV). The steps cover Windows SmartScreen ("More info", then "Run anyway"), macOS
Gatekeeper (System Settings, Privacy & Security, "Open Anyway"), Linux's packages, Android's
"unknown apps", Android TV through a downloader app, and where to find the app once installed; a
note says the app keeps itself up to date. The invite page shows the room code without any invite
code, and leads to the download page for the app.

**The visitor's platform** comes first, as a convenience only (every build stays listed): the
platform the address names (`#platform=…`, from a short link), or else the one
`detectPlatform` (`src/lib/releases/visitor-platform.ts`) reads once the page is shown:
`navigator.userAgentData.platform` where the browser has it (Chromium), otherwise the user agent
string. iPhones, iPads (whose Safari says it is a Mac, but has a touch screen) and ChromeOS get no
suggestion.

### The release manifest

The release recipe uploads `release.json`, the release's manifest, with each release's builds
([Releases and updates](releases.md)). Its format, version 0, is defined and validated in
`packages/releases/src/release-manifest.ts`, shared with the release recipe:

```json
{
	"format": "stargazing-release",
	"version": 0,
	"release": "1.4.0",
	"builds": [
		{
			"platform": "windows",
			"architecture": "universal",
			"kind": "installer",
			"file": "stargazing-1.4.0-windows-setup.exe",
			"size": 181234567,
			"sha256": "…64 lower-case hex digits…"
		},
		{
			"platform": "android",
			"architecture": "universal",
			"kind": "apk",
			"file": "stargazing-1.4.0.apk",
			"size": 12500000,
			"sha256": "…"
		}
	]
}
```

| Field                  | Rule                                                                                                                                                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `format`, `version`    | `stargazing-release`, `0`; another version is refused, naming both versions                                                                                                                                              |
| `release`              | The app's version, `major.minor.patch` without leading zeros; the builds are in the bucket's folder `/{release}/`                                                                                                        |
| `builds`               | 1 to 32 builds, at most one per platform, architecture and kind, each with its own file                                                                                                                                  |
| `platform`             | `windows`, `macos`, `linux` or `android`                                                                                                                                                                                 |
| `kind`, `architecture` | Windows: `installer` (`.exe`, `universal`: x64 and arm64 in one file); macOS: `installer` (`.dmg`), `x64` or `arm64`; Linux: `deb` or `rpm`, `x64` or `arm64`; Android: `apk`, `universal` (one APK for every processor) |
| `file`                 | A plain file name (letters, digits, `.`, `-`, `_`) with its kind's extension, in the release's folder                                                                                                                    |
| `size`                 | Bytes, 1 to 2 GiB                                                                                                                                                                                                        |
| `sha256`               | The file's SHA-256, 64 lower-case hex digits                                                                                                                                                                             |

Unknown fields are refused. The website never takes a URL from the manifest: each download link
is built from the configured origin, the pointer's validated app path, the version and the
validated file name (`{PUBLIC_DOWNLOAD_ORIGIN}/{app path}/{release}/{file}`, each segment
percent-encoded, `src/lib/releases/download-url.ts`), so a manifest can only point at the
bucket's own files.

### Short links

`static/_redirects`, Cloudflare Pages' redirect rules: `/apk` and `/android`, `/windows`, `/mac`
and `/linux` redirect (302) to the download page at their platform (`/download#platform=…`),
which asks for the invite code, brings its field forward, and once the code works offers that
platform's builds first. The same file serves `invite.html` for `/together/*` and
`/fr/together/*`.

## Security

The website's content security policy (`src/lib/configuration/content-security-policy.ts`, a
`<meta>` tag in each page, hash mode) allows only `'self'`, and `connect-src` the download origin
besides, for the download page's two reads; no other origin and no `'wasm-unsafe-eval'`. Its headers (`static/_headers`) add `frame-ancestors 'none'`, `nosniff`,
the referrer policy, HSTS (two years, subdomains included) and a Permissions-Policy that denies
every powerful feature; "Always Use HTTPS" on the zone redirects `http:` (see the README's setup). See
[Security](security.md#the-website).

Download links go to `download.stargazing.tv` in the same tab; the referrer policy sends only
the website's origin, so an invite's room code never leaves in a referrer.

## Design

`horizon-design`'s components and tokens only. A night sky (`src/lib/frame/NightSky.svelte`: a
nebula of the theme's primary, accent and info colours, the galaxy of the wordmark, with stars in
the dark theme) sits behind the top of each page and fades into it. It holds still: a slow drift
of the nebula, even with `transform` only, cost the landing page about a second of main-thread
work under Lighthouse's mobile profile, and an entrance animation on its heading delayed its
largest paint, so neither is there. Motion is horizon-design's own (buttons, the copy button's
confirmation), which ends at once under `prefers-reduced-motion`. The header is a translucent, blurred band that stays at the top, and the
cards over the sky are translucent; under `prefers-reduced-transparency` both are opaque (the
`reduced-transparency:` variant in `src/lib/frame/website.css`). Interactive elements are links
and buttons with horizon-design's focus ring on `:focus-visible`, at least 48 px tall (the kit's
touch density, `data-density="touch"` in `app.html`), and a skip
link leads to the content. There are no screenshots of the app yet.

**Theme.** The header's theme switch (horizon-design's `ThemeSwitch`: system, dark, light)
sets the theme; the system's is followed until the visitor chooses one. The choice is kept the
way the kit keeps the app's: horizon-design's theme controller, started by the site's frame
(`src/lib/frame/SiteFrame.svelte`), saves the mode in `localStorage` (`horizon-theme`), and
`static/theme.js`, a classic script in `<head>`, reads it and sets `data-theme` before the first
paint, so a page never flashes the other theme. It is a file, not an inline script, so the
content security policy needs no exception for it. Without scripts, the page stays in the dark
theme `app.html` sets. The browser's interface colour (`theme-color`) is horizon-design's
background of the theme in effect (`src/lib/frame/ThemeColor.svelte`): one tag per system theme
while the theme follows the system (prerendered with every page), that theme's alone once one is
chosen.

## Tests

- Unit tests: finding the release from an invite code (against a fake `fetch`: a release, no
  release yet, a wrong code, a code that can't be one, every failure, the timeout and aborting,
  and that only the code's SHA-256 is read), the bucket's addresses (no segment can leave its
  folder), the address fragment, the platform guess, the invite's language, the configuration's
  schemas, the policy's directives, `_headers`, `_redirects`, how builds are named and sorted.
  The code's normalization and hashing, the pointer and the manifest are tested in
  `packages/releases`.
- End-to-end (`website/tests/`, `just full`): the production build served by `wrangler pages dev`,
  which emulates Pages (`_headers`, `_redirects`, the nearest `404.html`). Every page in both
  languages and both themes renders with its heading, title and `lang`, and axe finds no
  violation; the alternate-language links; the language switcher; the theme switch; the download page against a fake bucket (no build
  before the code, every build after it, a wrong and a malformed code, no release yet, a link
  carrying the code, a fragment changed on the page, and only the code's SHA-256 read); the invite page with valid codes (canonical, grouped, lower case, look-alike
  letters), invalid ones, the copy button, and a browser that prefers French; the 404 status; the
  response headers; the short links and the code field they bring forward; the skip link. Every test fails on a policy violation, an uncaught exception
  or a console error. Another suite reads every built page and checks the exact policy, before
  every resource, and that no page holds an inline `style` attribute.

## Not yet

- **`/.well-known/assetlinks.json`** (Android App Links for `/together/*`) needs the Android
  release key's certificate fingerprint, which the owner gives once the key exists.
- **Screenshots** of the app, once it has screens worth showing.
