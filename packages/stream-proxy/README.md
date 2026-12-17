# @stargazing/stream-proxy

The stream proxy's rules, shared by the two shells that implement it: the desktop shell
(`desktop/src/main/stream-proxy.ts`, `stream-host.ts`) and the Android app
(`app/android/app/src/main/kotlin/tv/stargazing/app/streams/`). The rules are data, so neither
side can drift from the other.

| File                 | What it holds                                                                                                                                                                                            |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rules.json`         | Every rule: the path, method and query parameter, the URL and host rules, the accepted `Range`, the encoding asked, redirects, relayed statuses, the headers passed back, timeouts, the proxy's statuses |
| `conformance.json`   | Cases: a request to the proxy and how each host asked behaves, and what the page must get (status, URLs asked, `Range` sent, headers passed back, body)                                                  |
| `src/rules.ts`       | `STREAM_PROXY_RULES`, typed, and `wholeMatch(pattern)`                                                                                                                                                   |
| `src/conformance.ts` | `CONFORMANCE_CASES`, validated with their defaults applied, and `caseQuery(request)`                                                                                                                     |
| `src/stream-url.ts`  | `isAllowedStreamUrl(text)`: the URL and host rules, applied to a URL as written; `strictStreamUrl(url)`: a URL the app sends through the proxy, written so the rules accept it                           |

Telescope's playback header sets stay in telescope (`packages/telescope/src/playback-headers.json`):
one `Origin` and `Referer` per family of stream hosts (`cinejoy`, `megaplay`, `kisskh`; none for
`castle`, whose hosts serve anyone but change domains), and for `megaplay`
the `X-Requested-With` MegaPlay's sources require. `rules.json` names
that file (`playbackHeaders`); the page names a set in its query (`headerSetParameter`, beside the
file's `url`), and every request carries that set's headers, plus `Accept-Encoding` (`encoding`)
and the page's `Range` when it sent a valid one. A request naming no set, or one the file doesn't
hold, is refused.

Patterns are written for both JavaScript's and Java's regular expressions (ASCII, no flags) and
always match a whole value.

## How both sides are held to it

- **Desktop** imports `STREAM_PROXY_RULES` from `@stargazing/stream-proxy` (no constant of its
  own) and `isAllowedStreamUrl` from `@stargazing/stream-proxy/stream-url`, and its unit tests run every conformance case against the real proxy, with a fake
  Electron request answering as each case's hosts do.
- **Android** keeps its rules as Kotlin constants (the app runs no JavaScript for them). Its JVM
  unit tests read `rules.json` and `conformance.json` from the repository (Gradle passes the
  repository's folder): they check every Kotlin constant equals its rule, and run every case
  against the real proxy, with a local socket answering as each case's hosts do.

A change of a rule is made in `rules.json`, then in the Kotlin constant the Android test names.
A new behaviour gets a case in `conformance.json`, which both sides then run.

## Testing

`just test` runs its unit tests (the rules' patterns, and the cases' form), desktop's and
Android's; `just check` type-checks it.
