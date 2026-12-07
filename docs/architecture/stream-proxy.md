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
packages/telescope/src/playback-headers.json   named by rules.json, sent with every request
```

## The rules

`rules.json` holds the path, the method, the query's one parameter, the URL rules (characters,
`https://`, the authority, ports, how a redirect's reference names its scheme), the host rules
(labels, the last starting with a letter, `localhost`), the `Range` accepted and the ranges the
whole file may answer, the encoding asked
(`identity`), redirects (which statuses, how many), the statuses relayed, the headers passed back
with their valid values, the two timeouts, and the statuses the proxy answers with. The package's
[README](../../packages/stream-proxy/README.md) describes each.

Patterns are plain ASCII regular expressions that mean the same in JavaScript and Java, always
matched against a whole value. Telescope's playback headers stay in telescope, as JSON, so the
Android tests can read them too.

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

- **The URL as written, never repaired.** The two platforms' URL parsers disagree: WHATWG's
  `URL` repairs a malformed URL (encodes spaces and non-ASCII, drops line breaks, reads
  `https:host` and `https://@host`), `java.net.URI` refuses most of that but accepts non-ASCII in
  a path and any port. Both proxies apply the same explicit rule to the text instead: RFC 3986's
  characters without `#` or brackets, `https://`, a public domain name and an optional port from
  1 to 65535.
- **The app writes its URLs strictly, once.** `URL`'s `href` doesn't always pass: it leaves
  `|`, `[`, `]`, `{`, `}`, `` ` ``, `^` and a broken escape (`%ZZ`) as they are, and keeps a
  fragment, all of which the rule refuses, and telescope builds its URLs that way. So the app
  hands every URL it sends through the proxy to `strictStreamUrl`
  (`@stargazing/stream-proxy/stream-url`) first: it drops the fragment, percent-encodes every
  character the rule doesn't allow (a `%` that starts no valid escape as `%25`), leaves valid
  escapes as they are, and returns a failure (never throws) when no encoding can make the URL
  pass (not `https:`, an IP address, `localhost`, a bad port, credentials) or it grows too long.
  The app's proxy URL builder (the player's, on the `m5` branch) calls it; the proxies stay
  strict.
- **A redirect resolved as RFC 3986 says.** A reference with a scheme stands on its own, any
  other is resolved against the file it came from (`URI.resolve` gets a query alone wrong, so
  Android handles it), and the target passes the same rule.
- **Only usable answers.** A `3xx` that isn't a followed redirect, a compressed body (both ask for
  `identity`), or the whole file in answer to a range starting past the first byte are a 502 on
  both. The whole file in answer to a range from the first byte is passed back as a `200`: a host
  that ignores ranges answers telescope's check of a segment's first bytes that way, and the page
  sees from the status that it got the whole file.
- **A deadline for each request's status.** Each request to a host, a redirect's target
  included, has 15 s of its own from asking to its status, then a 504; a redirect chain can take
  up to 15 s for each of its requests. A body that receives nothing for 30 s fails.
