# The stream proxy's rules

Two shells implement the stream proxy (`AGENTS.md`, Streams): the desktop shell in TypeScript
([desktop.md](desktop.md)) and the Android app in Kotlin ([android.md](android.md)). They must
enforce the same rules, so the rules are data, in one place, and both sides are tested against it.

```
packages/stream-proxy/
  rules.json         every rule ──────────────▶ desktop: imported (no constant of its own)
                                    └─────────▶ Android: each Kotlin constant checked equal (JVM test)
  conformance.json   request + hosts → outcome ▶ desktop: Vitest, real proxy, fake Electron requests
                                    └─────────▶ Android: JVM test, real proxy, a local socket
packages/telescope/src/playback-headers.json   named by rules.json: the header sets, one sent with every request
```

## The rules

`rules.json` holds the path, the method, the query's two parameters (the file's `url` and the
`headers` set its host needs), the URL rules (characters,
`https://`, the authority, ports, how a redirect's reference names its scheme), the host rules
(labels, the last starting with a letter, `localhost`), the `Range` accepted, the encoding asked
(`identity`), redirects (which statuses, how many), the statuses relayed, the headers passed back
with their valid values, the two timeouts, and the statuses the proxy answers with. The package's
[README](../../packages/stream-proxy/README.md) describes each.

Patterns are plain ASCII regular expressions that mean the same in JavaScript and Java, always
matched against a whole value. Telescope's playback headers stay in telescope, as JSON, so the
Android tests can read them too: an `Origin` and a `Referer` per family of stream hosts, by name
(`cinejoy` for the stream API's providers, `megaplay` for Vega's, whose hosts refuse cinejoy's,
with the `X-Requested-With` MegaPlay's sources require and its CORS answer lets no page send,
`kisskh` for Capella's hosts and KissKH's API, which sends no CORS headers), and `castle`, empty,
for Rigel's hosts, which serve anyone but change domains, so the policy can't list them.

## How both sides are held to them

- **Desktop** reads every rule from `@stargazing/stream-proxy`. Its unit tests run each
  conformance case through `proxyStream` and `createStreamFetch`, with fake Electron requests
  that answer as the case's hosts do and fake timers for the timeouts.
- **Android** keeps Kotlin constants, compiled into the app rather than read from a file at run
  time. `app/build.gradle` passes the repository's
  folder to the JVM unit tests, which read `rules.json` and `conformance.json`:
  `StreamProxyRulesTest` checks each constant equals its rule, and `StreamProxyConformanceTest`
  runs each case through `parseStreamProxyRequest` and `StreamProxy.fetch` against a local socket
  that answers as the case's hosts do (`FakeStreamHost`), with a timeout shortened when the case
  waits for one.

A rule changes in `rules.json` and in the Kotlin constant its test names; a behaviour gets a case
in `conformance.json`, which both sides then run. What stays outside the shared rules is
platform-specific: on Android, the WebView's range handling (`RangedBody`), the reason phrases
it requires, the refusal of a main-frame request (403) and of any request while a default
`CookieHandler` is installed (500); on desktop, the request filter and the `Response`
constructor's body-less statuses.

## Decisions

- **Header sets by name, never headers from the page.** Stream hosts of different families need
  different `Origin` and `Referer` values, so the page names the set of each request
  (`&headers=cinejoy`), which each stream carries (`Stream.headerSet`), and the proxy sends that
  set's headers from telescope's file. The page still chooses no header itself: a name the file
  doesn't hold, a missing or repeated one, is a 400.
- **The URL as written, never repaired.** The two platforms' URL parsers disagree: WHATWG's
  `URL` repairs a malformed URL (encodes spaces and non-ASCII, drops line breaks, reads
  `https:host` and `https://@host`), `java.net.URI` refuses most of that but accepts non-ASCII in
  a path and any port. Both proxies apply the same explicit rule to the text instead: RFC 3986's
  characters without `#` or brackets, `https://`, a public domain name and an optional port from
  1 to 65535. A refused URL is a 400.
- **The app writes its URLs strictly, once.** The app's proxy URL builder
  (`streamProxyUrl`, in `#lib/platform/stream-proxy.ts`) hands every URL it sends through the
  proxy to `strictStreamUrl` (`@stargazing/stream-proxy/stream-url`) first. It parses the URL
  and writes it back with `URL`, as Chromium would before requesting it (tabs and newlines
  removed, `\` read as `/`, the host in lower case and in its ASCII form, a default port
  dropped), drops the fragment, then percent-encodes every character the rule doesn't allow (a
  `%` that starts no valid escape as `%25`), since `href` leaves `|`, `[`, `]`, `{`, `}`,
  `` ` ``, `^` and a broken escape as they are; valid escapes stay. It returns a failure, never
  throws, when no writing can make the URL pass (not a URL, not `https:`, an IP address,
  `localhost`, a bad port, credentials) or it grows too long. A refused URL is then a failure
  of that request, never a crash: the player's loader reports it to hls.js as a load error
  (the stream fails and the next provider takes over), a fetch through the proxy answers 400
  as the proxy would, and a seek preview shows the time alone. The proxies stay strict.
- **A redirect resolved as RFC 3986 says.** A reference with a scheme stands on its own, any
  other is resolved against the file it came from (`URI.resolve` gets a query alone wrong, so
  Android handles it), and the target passes the same rule.
- **Only usable answers.** A `3xx` that isn't a followed redirect, a compressed body (both ask for
  `identity`), or the whole file in answer to a range are a 502 on both.
- **A deadline for each request's status.** Each request to a host, a redirect's target
  included, has 15 s of its own from asking to its status, then a 504; a redirect chain can take
  up to 15 s for each of its requests. A body that receives nothing for 30 s fails.
