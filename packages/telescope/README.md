# telescope

Looks up HLS streams (with the captions, seek-preview thumbnails and chapters their providers serve), subtitles and skip times (intro, recap, outro, preview) of movies and episodes by TMDB id, using the same services as cinejoy.pk. TypeScript, with Valibot as its only runtime dependency (every reply is validated by a schema), runs in Chromium 111+ (Electron, Android WebView), bundlers such as Vite, and Node.

It lives in the stargazing.tv repository as the workspace package `@stargazing/telescope` (`packages/telescope/`); its earlier history is in its archived repository. The app's streams module (`app/src/lib/streams/`) is the only code that imports it, and the app bundles its TypeScript sources directly: there is no build step and nothing is published. The architecture page [Streams](../../docs/architecture/streams.md) explains how the app uses it.

## Install

Nothing to install beyond the workspace (`pnpm install` at the repository's root). A workspace project that needs it depends on it as `"@stargazing/telescope": "workspace:*"`.

## Use

```ts
import {
	findStreams,
	getChapters,
	getSkipTimes,
	getSubtitles,
	getThumbnails,
	thumbnailAt,
	type StreamHostFetch
} from '@stargazing/telescope';

// In a page, route stream-host requests through a proxy that adds the playback headers.
const proxyFetch: StreamHostFetch = (url, { headers, signal }) =>
	fetch(`/stream?url=${encodeURIComponent(url)}`, {
		headers: headers['Range'] ? { Range: headers['Range'] } : {},
		signal
	});

const media = { kind: 'episode', tmdbId: 1396, season: 1, episode: 1 } as const;
// The runtime on TMDB, when known, tells short content from a placeholder.
const lookup = await findStreams(media, {
	fetch: proxyFetch,
	signal,
	runtimeSeconds: 58 * 60
});
if (lookup.ok) {
	console.log(lookup.value.providers); // [{ name: "Light", supports4k: true, siteStatus: "ok" }, …]
	for await (const report of lookup.value) {
		// One report per provider, as soon as it is known, fastest first.
		if (report.status === 'available') play(report.stream);
	}
}

// Files that come with a playing stream, when its provider has them.
if (stream.thumbnailsUrl) {
	const thumbnails = await getThumbnails(stream.thumbnailsUrl, { fetch: proxyFetch, signal }); // Result<Thumbnail[]>
	const preview = thumbnails.ok ? thumbnailAt(thumbnails.value, 754.2) : undefined; // { imageUrl, rectangle }
}
if (stream.chaptersUrl) {
	const chapters = await getChapters(stream.chaptersUrl, { fetch: proxyFetch, signal }); // Result<Chapter[]>
}

const subtitles = await getSubtitles(media, { signal }); // Result<Subtitle[]>
const skipTimes = await getSkipTimes(media, { signal }); // Result<SkipTimes>, in seconds
```

A `Media` is `{ kind: "movie", tmdbId }` or `{ kind: "episode", tmdbId, season, episode }`, numbered as on TMDB (anime included). An invalid id or number, or a `runtimeSeconds` that isn't a non-negative number, throws a `RangeError`; every other failure is a value:

```ts
type Result<Value> = { ok: true; value: Value } | { ok: false; error: TelescopeError };
// error.kind: "network" | "timeout" | "aborted" | "notFound" | "upstream" (with error.status) | "invalidResponse"
```

`findStreams` only fails when the provider list can't be fetched or names none of the [verified providers](#verified-providers); each provider's own outcome is in its report.

### Provider reports

| Status       | Meaning                                                                                                      |
| ------------ | ------------------------------------------------------------------------------------------------------------ |
| `available`  | Has the title; `stream` describes it                                                                         |
| `notFound`   | Doesn't have it                                                                                              |
| `unreleased` | Answered with a "not out until …" placeholder video instead of the title (see [Placeholders](#placeholders)) |
| `failed`     | The provider or its host failed, or didn't answer within 8 s (`PROVIDER_TIMEOUT_MS`); usually temporary      |
| `blocked`    | The host refused the playlist or a segment: the playback headers didn't reach it                             |
| `outdated`   | The site changed something this library doesn't understand yet                                               |

To start playing before the slowest provider answers, compare the streams received so far (`compareStreams`, best first) with the providers still pending: one without `supports4k` won't beat a 1080p stream.

Leaving the `for await` loop early, or aborting the signal, aborts the pending requests.

### Stream

| Field                  |                                                                                                                                                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `url`, `headers`       | The HLS playlist (master or media) and the headers every playlist, key and segment request needs                                                                                                                   |
| `variants`             | Qualities, best first: `url`, `width`, `height`, `bandwidth`, `codecs` (RFC 6381, when declared), `hdr`, `frameRate`, `audioGroup`                                                                                 |
| `audioRenditions`      | Audio served separately from the video: `url`, `name`, `language`, `group`, `isDefault`, `channels`                                                                                                                |
| `duration`             | Seconds                                                                                                                                                                                                            |
| `container`            | `mpegTs` or `fragmentedMp4` (with an `#EXT-X-MAP` init segment)                                                                                                                                                    |
| `segmentsWrappedInPng` | Pass every segment through `unwrapSegment` first                                                                                                                                                                   |
| `encryption`           | `{ method, keyUrl, iv }` from `#EXT-X-KEY`, or `undefined`                                                                                                                                                         |
| `byteRangeSegments`    | Segments are `#EXT-X-BYTERANGE`s of larger files                                                                                                                                                                   |
| `captions`             | Caption files the provider serves with the stream: `url`, `language` (ISO 639-1, when known), `label` (the provider's file name, e.g. `sub-en-sdh`, `portuguese_br`), `format` (`vtt` or `srt`), `hearingImpaired` |
| `thumbnailsUrl`        | WebVTT index of seek-preview thumbnail sprites, read with `getThumbnails`; `undefined` when the provider has none                                                                                                  |
| `chaptersUrl`          | WebVTT chapter list, read with `getChapters`; `undefined` when the provider has none                                                                                                                               |

```ts
interface Stream {
	// …the fields above, and:
	captions: readonly Caption[]; // [{ url, language: "en", label: "sub-en-sdh", format: "vtt", hearingImpaired: true }]
	thumbnailsUrl: string | undefined;
	chaptersUrl: string | undefined;
}
// getThumbnails(url, { fetch, signal }): Result<Thumbnail[]>, in time order
interface Thumbnail {
	start: number;
	end: number;
	imageUrl: string;
	rectangle: { x; y; width; height } | undefined;
}
// getChapters(url, { fetch, signal }): Result<Chapter[]>, in time order
interface Chapter {
	title: string;
	start: number;
	end: number;
}
```

### Captions, thumbnails and chapters

They come in the provider's reply, so knowing about them costs no request; the files themselves are fetched only when wanted.

- **Captions** are made for the provider's own files, so they are timed to the cut that plays: prefer them to `getSubtitles`' files, which may be synced to another release. The library lists them but doesn't fetch or parse them.
- **Thumbnails**: `getThumbnails` fetches the index and returns each stretch of the video (`start`, `end`, in seconds) with its sprite image and the rectangle of it to show (`#xywh`); `thumbnailAt(thumbnails, seconds)` finds the one for a moment. Fetch the images like segments.
- **Chapters**: `getChapters` returns `title`, `start` and `end`. Light's come from the release's own chapter list: named on some movies (Inception: "Washed Ashore" … "End Credits"), numbered only ("Chapter 1", "Chapter 01") on many movies and on episodes.

Fetch every one of these files like a segment, through the same `StreamHostFetch` with the stream's `headers`: Light's and Nebula's hosts refuse their caption files, thumbnail indexes and chapters without the playback headers (they serve the sprite images without them, and Polaris its captions, but nothing guarantees it). `getThumbnails` and `getChapters` take the same `fetch` option as `findStreams`, and send the headers themselves.

### Placeholders

Some providers answer a title that isn't out with a short video instead: a "not out until …" clip (Nebula: 60 s of white text on black, for Avengers: Doomsday before December 18, 2026) or a trailer. `isPlaceholder` decides, from the stream's duration and `runtimeSeconds` (the title's runtime on TMDB; for an episode, its own):

- With a runtime, a stream is `unreleased` when it lasts at most 5 minutes (`PLACEHOLDER_MAX_DURATION`) and less than half of the runtime (`PLACEHOLDER_MAX_SHARE_OF_RUNTIME`): real streams run close to their listed runtime. A 2.5-minute trailer of a feature film is `unreleased`; a three-minute short listed at three minutes stays `available`.
- Without one (left out, or TMDB's 0), only a stream of at most 90 s (`PLACEHOLDER_MAX_DURATION_WITHOUT_RUNTIME`) is, so real short videos are never hidden.

## Providers

### Verified providers

telescope uses only the providers whose streams it has been verified to read: `VERIFIED_PROVIDERS`, today Light, Nebula and Polaris. `findStreams` never asks a provider the site lists that isn't on it: Sirius, which has never served a stream, or a new one, since nothing says the library reads its streams right. `StreamLookup.providers` lists the providers asked.

The live check (`just check-providers`) still probes every provider the site lists, and fails when a provider outside the list starts serving the reference titles, or when the site lists a provider it doesn't know (one in neither `VERIFIED_PROVIDERS` nor `KNOWN_UNVERIFIED_PROVIDERS`, in `scripts/provider-health.ts`). To add a provider, check its streams by hand (replies, playlists, segments, captions, thumbnails, chapters, as in the table below), add recorded fixtures and tests for anything new, then add its name to `VERIFIED_PROVIDERS` in `src/verified-providers.ts`.

### What they serve

What the providers serve, checked in December 2026. `just check-providers` warns when a provider starts encrypting or using byte ranges.

|                         | Light                                                                                                                                           | Nebula                                                                                                                      | Polaris                                                                                                                                                                                                          | Sirius                                      |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Qualities               | Master playlist, 360p to 2160p (4K HEVC HDR10 on some titles), `CODECS` declared                                                                | Master playlist, 720p and 1080p (480p on some, 2160p on a few recent ones although the site says it has no 4K), no `CODECS` | One media playlist, resolution not declared (the file is named `1080p.m3u8`, `720p.m3u8`…)                                                                                                                       | Fails every request (HTTP 500 or no answer) |
| Segments                | fMP4 (CMAF), init segment `init.png`, segments `seg-vN.png`: plain MP4 despite the names                                                        | fMP4, init segment `init.mp4`, segments named `.jpg`/`.png`: plain MP4                                                      | MPEG-TS hidden in PNG images (`tsDa` chunk): H.264, AAC (ADTS) and ID3 timed metadata                                                                                                                            |                                             |
| Audio                   | Separate renditions (`#EXT-X-MEDIA` with `URI`): fMP4, AAC-LC, own init segment; several tracks on some titles (commentaries)                   | In the video segments (AAC)                                                                                                 | In the video segments (AAC)                                                                                                                                                                                      |                                             |
| Encryption, byte ranges | None                                                                                                                                            | None                                                                                                                        | None                                                                                                                                                                                                             |                                             |
| Headers                 | Needs `Origin: https://cinejoy.pk` on every file; refuses others                                                                                | Serves without headers, but refuses a foreign `Origin`                                                                      | None needed; segments are on a separate CDN (`ttcdn-us.com`)                                                                                                                                                     |                                             |
| URLs                    | Stable path                                                                                                                                     | Stable path                                                                                                                 | Playlist carries a token valid about an hour; segment URLs don't                                                                                                                                                 |                                             |
| Captions                | WebVTT next to the playlist (`subtitles/sub-en.vtt`, `sub-en-sdh.vtt`): English on most titles, up to about 30 languages on some, none on a few | WebVTT next to the playlist (`subtitles/sub_eng_2.vtt`) on some recent titles (one or two languages), none on most          | WebVTT, about 30 to 40 languages on the titles tried, named by language (`english.vtt`, `portuguese_br.vtt`); a few marked `und`, whose language the library reads from the file name. Token valid about an hour |                                             |
| Thumbnails              | On every title tried: one JPEG sprite of 160 × 90 tiles, one every 10 s (11 s on a three-hour movie), 30 tiles a row                            | On some titles (recent ones, and the placeholder): same layout as Light's                                                   | None                                                                                                                                                                                                             |                                             |
| Chapters                | On every title tried; named on some movies, "Chapter N" on others                                                                               | None                                                                                                                        | None                                                                                                                                                                                                             |                                             |
| Placeholder             |                                                                                                                                                 | 60-second "not out until …" video for a few announced titles: reported `unreleased`                                         |                                                                                                                                                                                                                  |                                             |

**Camera recordings** can't be detected: copies filmed in cinemas (watermarks, burnt-in foreign subtitles) come with the same replies, playlists, resolutions and container metadata as proper releases, so they're reported `available`. Use the title's release dates (a digital, physical or TV release on TMDB) to decide whether a stream can be a proper release.

**Subtitle files** listed by `getSubtitles` are served from `subs2.wing.st`, which allows cross-origin requests and needs no headers.

## Headers and proxies

Stream hosts expect `PLAYBACK_HEADERS` (`Origin` and `Referer` of cinejoy.pk). A page can't set those, so pass a `fetch` (`StreamHostFetch`) that routes stream-host requests through something that can: Electron's `protocol.handle` or `webRequest`, a `WebViewClient.shouldInterceptRequest` on Android, or a server. In Node, the default `fetch` sends them itself. The stream API, subtitle and skip-time services allow cross-origin requests and are called with the global `fetch`.

## Polaris segments

Polaris hides each MPEG-TS segment in a PNG image (`segmentsWrappedInPng`). `unwrapSegment(bytes)` returns the playable data (any other segment comes back unchanged); its doc comment shows an hls.js loader that uses it.

## Development

Every command runs from the repository's root, through `just`:

| Command                          | What it does                                                                                         |
| -------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `just lint`                      | Prettier, ESLint and the convention checks, over this package like the rest                          |
| `just check`                     | `tsc` over `src`, `scripts` and `tests` (`packages/telescope/tsconfig.json`)                         |
| `just test`                      | The unit tests (Vitest, in Node), offline, from `tests/fixtures`                                     |
| `just check-providers`           | The live health check of every service (private recipe, run by Daily maintenance)                    |
| `just update-crush-wasm`         | Refreshes the bundled `crush.wasm` from the site (private recipe)                                    |
| `just update-crush-wasm --check` | Exits with code 1 when the site's `crush.wasm` differs from the bundled copy, or can't be downloaded |

The unit tests never call the live services: they read the recorded fixtures in `tests/fixtures/` (see its README) and fake the stream hosts and the APIs. Only the two live scripts call them, and nothing live runs on pull requests.

The stream API's requests are sealed by the site's `crush.wasm`, bundled as `src/crush-wasm.ts` so no code is downloaded at run time. Daily maintenance (`.github/workflows/maintenance.yml`, see [Daily maintenance](../../docs/architecture/maintenance.md)) runs `just update-crush-wasm` every day: when the site's copy changed, the regenerated file is committed to `main` once `just full` passes, and released at once. When the site's copy can't be downloaded, or the refreshed copy fails `just full`, the run fails, so GitHub emails the owner: a stale `crush.wasm` fails CI, it is never only a warning. When every provider turns `outdated` at once (the stream API's replies stop decrypting), run `just update-crush-wasm` by hand, then `just test` and `just check-providers`, and commit the regenerated file.

Daily maintenance also runs `just check-providers` every day, since the providers change without any commit here, and runs it a second time a few minutes after a failure so a short outage doesn't fail the run. The check fails on the provider verdicts of `scripts/provider-health.ts` (a verified provider `outdated`, `blocked`, missing every reference title or no longer listed, a reference title taken for a placeholder, an unverified provider serving the reference titles, a new provider), when a thumbnail index or chapter list can't be read, when PNG unwrapping breaks, when a placeholder candidate comes back `available` before its release date, or when subtitles or skip times stop coming back.

Placeholders are checked live on `PLACEHOLDER_CANDIDATES` in `scripts/check-providers.ts`: announced titles, each looked up on the verified providers until its release date. Providers make placeholders for only a few titles, so when none of the candidates gets one the check only adds a notice (the unit tests still cover detection, from a recorded placeholder). To refresh it, add announced titles to the list (the most awaited ones a few weeks out are the likeliest; Avengers: Doomsday was the only one with a placeholder in December 2026) with their TMDB id and US release date, and remove those whose date has passed.
