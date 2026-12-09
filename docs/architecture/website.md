# The website

`website/` is the static website at `stargazing.tv`: the landing page, the download page, the
invite page that invite links open, and the not-found page, in English and French. It is not
the app: the app only runs inside the desktop and Android shells. The two are separate SvelteKit
projects that share `horizon-design`, Tailwind and Paraglide, and the room codes of
`packages/room-protocol`.

## Prerendered, on Cloudflare Pages

Every page is prerendered when the website is built (`adapter-static`), so Pages serves plain
files, and the pages are complete without scripts. Scripts then take over (SvelteKit's client
router) for what only the browser knows: the visitor's platform and language, and the invite's
room code.

| Built file                          | Served at                                                                                                          |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `index.html`, `fr.html`             | `/`, `/fr`                                                                                                         |
| `download.html`, `fr/download.html` | `/download`, `/fr/download`                                                                                        |
| `404.html`, `fr/404.html`           | Any other address, with the status 404 (Pages serves the nearest `404.html`; a French address gets the French one) |
| `invite.html`                       | `/together/*` and `/fr/together/*`, with the status 200 (generated `_redirects`)                                   |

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

## The download page and the release manifest

The download page lists the builds of the latest release, for Windows (one installer for x64
and ARM64), macOS (a disk image for Apple silicon and one for Intel), Linux (`.deb` and `.rpm`,
x64 and ARM64) and Android (one APK for
phones, tablets and Android TV), with each platform's requirements and install steps: Windows
SmartScreen ("More info", then "Run anyway"), macOS Gatekeeper (System Settings, Privacy &
Security, "Open Anyway"), Linux's packages, Android's "unknown apps", and Android TV through a
downloader app. The invite page offers the same builds.

**The visitor's platform** comes first, as a convenience only (every build stays listed): once
the page is shown, `detectPlatform` (`src/lib/releases/visitor-platform.ts`) reads
`navigator.userAgentData.platform` where the browser has it (Chromium), otherwise the user agent
string. iPhones, iPads (whose Safari says it is a Mac, but has a touch screen) and ChromeOS get no
suggestion. The suggestion box keeps its height whether or not a platform is found, so the page
doesn't shift when the guess arrives.

### The release manifest

The release recipe (M9) uploads `release.json`, the release's manifest, with each release's
builds. Its format, version 0, is defined and validated in
`website/src/lib/releases/release-manifest.ts`:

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
is built from the configured origin, the version and the validated file name
(`{PUBLIC_DOWNLOAD_ORIGIN}/{release}/{file}`, `src/lib/releases/download-url.ts`), so a manifest
can only point at the bucket's own files.

**How the website gets it.** At build time, never when someone visits: the Vite plugin
`src/lib/releases/latest-release-plugin.ts` serves it to the pages as the module
`virtual:latest-release` (`latestRelease`, or `undefined` before the first release). For a deploy,
it reads `{PUBLIC_DOWNLOAD_ORIGIN}/release.json` from the R2 bucket, which holds the latest
release (`src/lib/releases/published-release.ts`), and validates it in full. The download domain
caches `release.json` at the edge (see [Tooling](tooling.md#deploy)), so the build asks for it
with a query string of its own (`?build=` and a random UUID): Cloudflare's cache key includes the
query string, so the answer always comes from the bucket, never from a copy cached before the
latest release. A 404, and only a
404, means no release yet: the download page then says the first release is coming. Anything
else (another status, a redirect, a network error, an invalid manifest) fails the build, so a
deploy never ships stale or missing downloads. CI deploys on every merge to `main`, and the
release recipe redeploys the website once the release is in the bucket, so the download page
always lists the current release. The recipe's order keeps every live link working:

1. Upload the new version's files under `/{release}/`.
2. Upload `release.json` and the update feeds, which name only files already there.
3. Purge `release.json` and the feeds from the edge cache.
4. Redeploy the website, in CI's `deploy-production` concurrency group: deploys run one at a
   time, so one that read the older manifest is either done before this one starts, or waits and
   then reads the new one.
5. Only once that deploy has succeeded, delete every other version's files. Until then the live
   download page and the short links (`/apk`, `/android`, `/windows`) still point at them. If the
   deploy fails, or GitHub cancels it for a newer deploy waiting in the group, they stay and the
   release run fails; the next release deletes them.

Every other build reads a manifest file instead, named by `RELEASE_MANIFEST`: `just build` (the
build `just full` tests) and `just website` use the tests' fixture,
`website/tests/fixtures/release.json`, so they never read the bucket and the end-to-end suite
checks the download page with a release.

### Short links

`_redirects` is generated by the build from the same manifest (`src/lib/releases/redirects.ts`,
emitted by `latest-release-plugin.ts`): `/apk` and `/android` redirect (302) to the latest APK,
`/windows` to the Windows installer, `/mac` and `/linux` to their section of the download page;
before the first release, each opens the download page. The same file serves `invite.html` for
`/together/*` and `/fr/together/*`.

## Security

The website's content security policy (`src/lib/configuration/content-security-policy.ts`, a
`<meta>` tag in each page, hash mode) allows only `'self'`: no external origin and no
`'wasm-unsafe-eval'`. Its headers (`static/_headers`) add `frame-ancestors 'none'`, `nosniff`,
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

**Theme.** The website has no theme setting: it follows the system's. `static/theme.js`, a
classic script in `<head>`, sets horizon-design's `data-theme` before the first paint and again
when the system's theme changes; without scripts, the page stays in the dark theme `app.html`
sets. The browser's interface colour (`theme-color`, one per theme) is filled in from
horizon-design's token values while prerendering (`src/hooks.server.ts`).

## Tests

- Unit tests: the manifest's validation, reading the latest release from the bucket (against a
  fake `fetch`: no release, a release, and every failure), download links, the platform guess, the
  invite's language, the configuration's schemas, the policy's directives, `_headers`, the
  generated `_redirects`, how builds are named and sorted.
- End-to-end (`website/tests/`, `just full`): the production build served by `wrangler pages dev`,
  which emulates Pages (`_headers`, `_redirects`, the nearest `404.html`). Every page in both
  languages and both themes renders with its heading, title and `lang`, and axe finds no
  violation; the alternate-language links; the language switcher; the download page with the fixture's release; the invite page with valid codes (canonical, grouped, lower case, look-alike
  letters), invalid ones, the copy button, and a browser that prefers French; the 404 status; the
  response headers; the short links; the skip link. Every test fails on a policy violation, an uncaught exception
  or a console error. Another suite reads every built page and checks the exact policy, before
  every resource, and that no page holds an inline `style` attribute.

## Not yet

- **`/.well-known/assetlinks.json`** (Android App Links for `/together/*`) needs the Android
  release key's certificate fingerprint, which comes with the release signing in M9.
- **Screenshots** of the app, once it has screens worth showing.
