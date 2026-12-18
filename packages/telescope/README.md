# telescope

Looks up HLS streams (with their real codecs and picture sizes, and the captions, seek-preview thumbnails and chapters their providers serve), subtitles and skip times (intro, recap, outro, preview) of movies and episodes by TMDB id, using the same services as cinejoy.pk, for anime MegaPlay's (the library anisuge.tv plays) as the providers Vega and Vega Dub, two of dramahq.tv's sources, Castle and KissKH, as the providers Rigel and Capella, and French dubs from Moviez and miaw.tv as Betelgeuse, Deneb and Spica. TypeScript, with Valibot as its only runtime dependency (every reply is validated by a schema), runs in Chromium 111+ (Electron, Android WebView), bundlers such as Vite, and Node.

It lives in the stargazing.tv repository as the workspace package `@stargazing/telescope` (`packages/telescope/`); its earlier history is in its archived repository. The app's streams module (`app/src/lib/streams/`) is the only code that imports it, and the app bundles its TypeScript sources directly: there is no build step and nothing is published.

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
	probeVariant,
	thumbnailAt,
	type StreamHostFetch
} from '@stargazing/telescope';

// In a page, route stream-host requests through a proxy that adds the headers of their set
// (and forwards Betelgeuse's one POST, see Headers and proxies).
const proxyFetch: StreamHostFetch = (url, { headerSet, signal, body }) =>
	fetch(
		`/stream?url=${encodeURIComponent(url)}&headers=${headerSet}`,
		body === undefined ? { signal } : { method: 'POST', body, signal }
	);

const media = { kind: 'episode', tmdbId: 1396, season: 1, episode: 1 } as const;
// The runtime on TMDB, when known, tells short content from a placeholder.
const lookup = await findStreams(media, {
	fetch: proxyFetch,
	signal,
	runtimeSeconds: 58 * 60,
	// Where the episode stands among the series' numbered seasons, for Vega (see below).
	episodePlace: { inSeason: 1, acrossSeasons: 1 },
	// The title's names, year and countries on TMDB, for Rigel and Capella (see below).
	title: { name: 'Breaking Bad', originalName: undefined, year: 2008, countries: ['US'] }
});
if (lookup.ok) {
	console.log(lookup.value.providers); // [{ name: "Light", supports4k: true, siteStatus: "ok", audio: undefined }, …]
	for await (const report of lookup.value) {
		// One report per provider, as soon as it is known, fastest first.
		if (report.status === 'available') play(report.stream);
	}
}

// Codecs a playlist doesn't declare are read from the media: the lookup does it for the best
// variant; probe another one before falling back to it.
const fallback = await probeVariant(stream, stream.variants[1], { fetch: proxyFetch, signal }); // Result<Variant>

// Files that come with a playing stream, when its provider has them.
if (stream.thumbnailsUrl) {
	const thumbnails = await getThumbnails(stream.thumbnailsUrl, {
		headerSet: stream.headerSet,
		fetch: proxyFetch,
		signal
	}); // Result<Thumbnail[]>
	const preview = thumbnails.ok ? thumbnailAt(thumbnails.value, 754.2) : undefined; // { imageUrl, rectangle }
}
if (stream.chaptersUrl) {
	const chapters = await getChapters(stream.chaptersUrl, {
		headerSet: stream.headerSet,
		fetch: proxyFetch,
		signal
	}); // Result<Chapter[]>
}

const subtitles = await getSubtitles(media, { signal }); // Result<Subtitle[]>
const skipTimes = await getSkipTimes(media, { signal }); // Result<SkipTimes>, in seconds
```

A `Media` is `{ kind: "movie", tmdbId }` or `{ kind: "episode", tmdbId, season, episode }`, numbered as on TMDB (anime included). An invalid id or number, a `runtimeSeconds` that isn't a non-negative number, an `episodePlace` holding a place that isn't a positive whole number, or a `title` with an empty or overlong name, an impossible year or a country that isn't an ISO 3166-1 code, throws a `RangeError`; every other failure is a value:

```ts
type Result<Value> = { ok: true; value: Value } | { ok: false; error: TelescopeError };
// error.kind: "network" | "timeout" | "aborted" | "notFound" | "upstream" (with error.status) | "invalidResponse"
```

`findStreams` only fails when the stream API's provider list can't be fetched or names none of the [verified providers](#verified-providers), and none of telescope's own ([Vega's](#vega), [Rigel](#rigel), [Capella](#capella), [Betelgeuse](#betelgeuse), [Deneb and Spica](#deneb-and-spica)) is asked (the French ones are asked for anything but a special); each provider's own outcome is in its report. When the list can't be fetched, or names none of the verified providers, but own providers are asked, they are asked alone and `StreamLookup.providerListFailure` says why the others weren't.

### Provider reports

| Status       | Meaning                                                                                                                                                                |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `available`  | Has the title; `stream` describes it                                                                                                                                   |
| `notFound`   | Doesn't have it                                                                                                                                                        |
| `unreleased` | Answered with a "not out until …" placeholder video instead of the title (see [Placeholders](#placeholders))                                                           |
| `failed`     | The provider or its host failed, or didn't answer within 15 s (`PROVIDER_TIMEOUT_MS`; 60 s for a tier-two provider, `TIER_TWO_PROVIDER_TIMEOUT_MS`); usually temporary |
| `blocked`    | The host refused the playlist or a segment: the playback headers didn't reach it                                                                                       |
| `outdated`   | The site changed something this library doesn't understand yet                                                                                                         |

To start playing before the slowest provider answers, compare the streams received so far (`compareStreams`, best first) with the providers still pending: one without `supports4k` won't beat a 1080p stream.

Leaving the `for await` loop early, or aborting the signal, aborts the pending requests.

### Stream

| Field                  |                                                                                                                                                                                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `url`, `headerSet`     | The HLS playlist (master or media), or an MP4 file (`progressiveMp4`), and the set of headers every playlist, key, segment, caption and thumbnail request needs (`PLAYBACK_HEADERS[headerSet]`; see [Headers and proxies](#headers-and-proxies)) |
| `progressiveMp4`       | When `url` is one MP4 file (Deneb's, Capella's on some episodes), its index, to play it as HLS; `undefined` for a playlist (see [MP4 files](#mp4-files))                                                                                         |
| `variants`             | Qualities, best first (by `nominalHeight`, then bandwidth): `url`, `width`, `height`, `bandwidth`, `codecs` (RFC 6381, the separate audio's included), `hdr`, `frameRate`, `audioGroup`; see [Codecs](#codecs)                                   |
| `probedVariantUrl`     | The variant the lookup probed (the best, when its playlist declares no codecs), read or not: never worth probing again; `undefined` when every codec is declared                                                                                 |
| `audioRenditions`      | Audio served separately from the video: `url`, `name`, `language`, `group`, `isDefault`, `channels` (a number), `codec` (once probed)                                                                                                            |
| `duration`             | Seconds                                                                                                                                                                                                                                          |
| `container`            | `mpegTs` or `fragmentedMp4` (with an `#EXT-X-MAP` init segment), read from the best variant's init segment, or its first segment without one                                                                                                     |
| `segmentsWrappedInPng` | Pass every segment through `unwrapSegment` first                                                                                                                                                                                                 |
| `encryption`           | `{ method, keyUrl, iv }` from `#EXT-X-KEY`, or `undefined`                                                                                                                                                                                       |
| `byteRangeSegments`    | Segments are `#EXT-X-BYTERANGE`s of larger files                                                                                                                                                                                                 |
| `captions`             | Caption files the provider serves with the stream: `url`, `language` (ISO 639-1, when known), `label` (the provider's file name, e.g. `sub-en-sdh`, `portuguese_br`), `format` (`vtt` or `srt`), `hearingImpaired`                               |
| `thumbnailsUrl`        | WebVTT index of seek-preview thumbnail sprites, read with `getThumbnails`; `undefined` when the provider has none                                                                                                                                |
| `chaptersUrl`          | WebVTT chapter list, read with `getChapters`; `undefined` when the provider has none                                                                                                                                                             |
| `audio`                | The audio in the segments, when the provider says: `original` (Vega: the anime's own language) or `englishDub` (Vega Dub); `undefined` for the others                                                                                            |
| `language`             | The language of the audio in the segments (ISO 639-1), when the provider says: `fr` for the French dubs (Betelgeuse, Deneb, Spica); `undefined` otherwise (a separate rendition or a muxed track names its own)                                  |
| `muxedAudio`           | The audio tracks MPEG-TS segments carry when several (Rigel's): `index`, `language` (ISO 639-1, from the segments' language descriptors); empty otherwise (see [Audio tracks in the segments](#audio-tracks-in-the-segments))                    |
| `skipTimes`            | The intro and outro of this provider's cut, when it gives them (Vega's); prefer TheIntroDB's (`getSkipTimes`) when it has them                                                                                                                   |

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

### Codecs

A player checks each variant with `MediaSource.isTypeSupported` and `navigator.mediaCapabilities`, so it needs the exact codecs (profile and level included) and the real picture size. When a master playlist declares `CODECS` (Light, whose declarations are right), the variant is described as declared. When it doesn't (Nebula, Polaris), telescope reads them from the media itself:

- The lookup reads the first `MEDIA_HEAD_LENGTH` bytes (8 KiB) of the best variant's init segment (Nebula) or first segment (Polaris), the same request that tells its container. Like every request to a stream host, it sends no `Range`: it reads those bytes and cancels the rest, since a stream proxy refuses a whole file sent in answer to a range. From an init segment: the `avcC` box's H.264 sequence parameter set, or for HEVC the `hvcC` box's profile, tier and level with the sample entry's picture size and colour box (see [MP4 files](#mp4-files)), and the `esds` box's AAC configuration. From MPEG-TS: the program tables, then the video's sequence parameter set (reassembled across packets) and the audio's first ADTS header; when that header lies past the bytes read, the audio is taken for AAC-LC (`mp4a.40.2`), the only audio the providers were seen to serve.
- The sequence parameter set gives the codec (`avc1.4d4032`: profile, constraint flags and level), the picture size after cropping, the frame rate (from its timing, only when it declares a fixed frame rate, and at most 240: otherwise the timing is just a clock, as Polaris's is, and the playlist's `FRAME-RATE` stands) and whether the transfer function is HDR (PQ or HLG).
- When the best variant's audio is a separate rendition, the lookup also probes the rendition its group plays by default (two more requests, in parallel), so `codecs` lists the audio too, as Light's declarations do.
- `probedVariantUrl` names the variant the lookup probed, whether its media could be read or not: `probeVariant` on it would cost the same requests for the same answer. The other variants keep `codecs: undefined` until `probeVariant(stream, variant, options)` reads them (two requests, two more for a separate audio not probed yet); `probeAudioRendition(rendition, options)` does the same for one audio track. Both return what is already known without a request.
- An init segment given as a byte range of a larger file (`#EXT-X-MAP` with a `BYTERANGE`) is read when the range starts the file (`@0`, as single-file streams write it), up to the range's end, without a `Range` like every other read. One further in would need a `Range` from its offset, which telescope never sends, and no provider serves one: the file's start still gives the container, and `codecs` stay undefined.
- Media that can't be read (malformed, or a codec the library can't describe, such as HEVC in MPEG-TS segments, or AV1) leaves `codecs` undefined; the stream stays `available`, and `probeVariant` says why.

Nebula's declared `RESOLUTION` is only a label: its "1080p" pictures measure from 1920×802 to 2592×1080 (the 1080p of a 2.39:1 movie is often 2592 wide, which needs H.264 level 5.0). A probed variant's `width` and `height` are the real ones; `nominalHeight(variant)` gives the height of the 16:9 picture of the same width or height (1080 for 1920×802 or 1440×1080, 1458 for 2592×1080), which `compareVariants` and `compareStreams` rank by, and a quality menu can name.

Audio rendition names aren't channel counts: Light's "ENGLISH 5.1" declares `CHANNELS="2"`, and Nebula's "English (5.1)" declares nothing and is stereo, like every track surveyed in December 2026. `channels` comes from the media once probed, otherwise from `CHANNELS`.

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

### Vega

Vega and Vega Dub (`VEGA_PROVIDERS`, in `src/vega.ts`, which a lookup imports on first use, so a bundler makes it and the mapping a chunk of their own) are telescope's own anime providers, beside the stream API's: both are [MegaPlay](https://megaplay.buzz/api), which hosts the library HiAnime served and which anisuge.tv and others play. Vega serves an episode's original version (the anime's own audio, with subtitles), Vega Dub its English dub, each `notFound` when MegaPlay doesn't have that version. Vega Dub's `Provider.versionOf` is `"Vega"`: an interface can show the two as one provider with a choice of audio. They stay separate streams, since their cuts differ by a few seconds (the dub's intro ending 3 s later on One Piece, its episodes up to 9 s longer). They are asked only for a title the anime mapping knows, and held to the verified providers' standard by the live check.

MegaPlay knows titles by their MyAnimeList id and episode, which the bundled anime mapping (`src/anime-mapping.json`) gives for a TMDB movie or episode. `just update-anime-mapping` generates it from [Anime-Lists](https://github.com/Anime-Lists/anime-lists) (AniDB entries to TMDB series, seasons and episode offsets, or movies) and [Kometa's Anime-IDs](https://github.com/Kometa-Team/Anime-IDs) (AniDB entries to MyAnimeList ids), with the episode ranges Anime-Lists lists where an entry doesn't follow its season; a title two entries claim the same way is left out. Anime-Lists counts episodes by place, while TMDB keeps some series' numbers across seasons (One Piece's season 15 runs from episode 581 to 642), so Vega finds an episode by `episodePlace` (`EpisodePlace`): `inSeason`, its place in its season, and `acrossSeasons`, its place counting every episode of the numbered seasons before it, by which some long series are numbered there (Naruto, Detective Conan, Gintama, One Piece's latest season).

A lookup on Vega costs one more request than on the others: MegaPlay's embed page (`/stream/mal/{id}/{episode}/{sub|dub}`), a stream host's file asked with the `megaplay` headers, names the episode's file; its sources (`/stream/getSources?id=…`, asked the same way: they need `X-Requested-With`, which the `megaplay` headers carry and MegaPlay's CORS answer lets no page send) give the playlist, sealed with AES-CBC by keys of MegaPlay's player (in `src/megaplay.ts`), its captions, thumbnail index, and intro and outro (`Stream.skipTimes`). When MegaPlay changes those keys, Vega turns `outdated` and the live check fails: the new ones are in its player's `lib/e1-player.min.js`.

### Rigel

Rigel (`src/rigel.ts`) is Castle (`src/castle.ts`), the film API of the Castle Android app, which dramahq.tv's player calls from the page in December 2026 (`api.hlowb.com`, `api.fstcy.com`, tried in turn; they allow any origin, so the API is asked with the global `fetch`). Its replies' `data` is sealed with AES-128-CBC, key and IV both the security key `/v0.1/system/getSecurityKey/1` hands out with six fixed bytes appended (as the app does); ids are 16 or 17 digits, read as text so they keep every digit. Castle knows titles by its own ids, so Rigel is asked only with the title's names (`LookupOptions.title`, a `TitleHints`): it searches the name and the original name (`searchByKeyword`), and takes a result only when its name, kind (Castle's `movieType` 2 is a movie), countries and year agree with TMDB's (`src/title-match.ts`). Castle dates some titles by when it added them (Train to Busan, from 2016, by 2025), so a later year is allowed, one that agrees preferred; the episode's runtime in Castle's details must agree with TMDB's too, and several results still agreeing are a doubt, left out. A series' details list its seasons, each a title of its own (`seasons[].movieId`); an episode is found by its number in its season. `getVideo2` (a `POST`, from the app's package names and signing digests, tried until one isn't refused as too old) gives the episode's playlist at 720p (`resolution` 2; 480p when that is all; 1080p is for paying members, and a title only they may watch is `notFound`), signed for a few hours. Its captions are WebVTT, machine-translated ones left out, named by their file (Castle's titles are sometimes wrong: its Arabic file is "Albanian"). Specials aren't asked.

### Capella

Capella (`src/capella.ts`) is KissKH (`src/kisskh.ts`, `kisskh.co/api`), a catalogue of Asian dramas and movies. Its API sends no CORS headers, so every request goes through the `StreamHostFetch` with the `kisskh` headers, like a stream host's files. A search (`DramaList/Search`) finds titles by name, each season a title of its own, named "Sweet Home Season 2", "Hospital Playlist 2 (2021)", "Alchemy of Souls Season 2: Light and Shadow", or "English name - Romanized name"; a result is taken only when its name and season, kind (`type`: "Movie" or a series), country and year (from its name only: KissKH's dates are when it added the title) agree, and two agreeing are a doubt, left out. The title's details (`DramaList/Drama/{id}`) list its episodes by number. An episode's sources (`DramaList/Episode/{id}.png`) and subtitles (`Sub/{id}`) are asked with a `kkey`, which KissKH's player makes: the episode's id among its constants (version, platform, name, and an id for video, another for subtitles), joined with `|` behind a hash of them, sealed with AES-128-CBC by a key and IV of its `common.js`, in upper-case hexadecimal. When KissKH changes them, its sources refuse the key (403), Capella turns `blocked`, and the live check fails: the new ones are in its player's chunk that calls `cryptoService.key`, and in `common.js`. The video is an HLS playlist (byte ranges of one MPEG-TS file per episode), or one MP4 file (see [MP4 files](#mp4-files)); its subtitles are SRT (its `.txt` files are encrypted for its own player and left out). KissKH's API fails now and then (HTTP 522 from its CDN for a few minutes); Capella is then `blocked` or `failed` for that lookup.

dramahq.tv's third source, MovieBox, was checked in December 2026 and left out: its web API lists nothing to European addresses, its other API needs an app's signed token, and it serves DASH (H.265) or MP4, mostly at 480p.

### Betelgeuse

Betelgeuse (`src/betelgeuse.ts`) is Moviez (`src/moviez.ts`, `api.moviez.ac`), a player for sites to embed by TMDB id, which miaw.tv offers among its players and which plays French-dubbed files hosted on Uqload. It is asked for every movie and episode but specials, as a French (`Provider.language` `fr`) tier-two provider. Its player page (`/{tmdb}?lang=multi`, `/serie/{tmdb}/{season}/{episode}?lang=multi`, asked through the `StreamHostFetch` with the `moviez` headers, since it sends no CORS headers a page could use) carries a token valid about 15 minutes and the version it plays (`window.P2 = {"lang": "vf", "subs": 0, "t": "…"}`): it plays `multi` (the French dub with the original audio as a second rendition) when Moviez has it, otherwise the French dub (`vf`) on its own. A page playing another version (`vostfr`, `vo`, `en`, its subtitled or original ones) is `notFound`: Betelgeuse plays only the French dub. A title Moviez doesn't have answers 404 (`notFound`); one it is still preparing answers a page saying so ("Encodage en cours", `failed`; Intouchables stayed in that state for hours in December 2026). `POST MOVIEZ_STREAM_URL` with `{"t": token}` then answers `{ duration, expires, hls, thumbs }`: the Uqload playlist, signed for 4 hours and not tied to the viewer's address. It answers 401 `{"error":"expired"}` for an expired token, and for a body not sent as `application/json` (`failed`), 403 `{"error":"forbidden"}` without Moviez's `Origin` or `Referer` (`blocked`). The reply's thumbnail index is left out: one sprite tile every few minutes (every 5 min 48 s on a 2 h 25 movie) shows nothing of where a seek lands. Moviez's `/api/check/{tmdb}` isn't asked: it takes no kind (TMDB's movie 1396 hides series 1396) and its languages disagree with what the pages play.

### Deneb and Spica

Deneb and Spica (`src/miaw-providers.ts`) are two of the players miaw.tv (`src/miaw.ts`), a French streaming site, offers, read from its API by TMDB id: `GET miaw.tv/api/watch/movie/{tmdb}` or `/api/watch/series/{tmdb}?season={season}&episode={episode}`, through the `StreamHostFetch` with the `miaw` headers (it answers 403 without miaw.tv's `Referer`, and sends no CORS headers). One request per lookup serves both (`sharedRequest`, aborted only once both have given up). Its reply lists every player, `{ choiceKey, language, src, … }`; only the French dub's (`language` `vf`) are read, and only these two hosts: miaw.tv's other players are Uqload embeds (Betelgeuse's files), Moviez, a player gated behind an advertising link (Fluxora), one that refuses requests (Vidzy), Vidmoly's for anime, and English embeds. Both are asked for every movie and episode but specials, French and tier two.

- **Deneb** is BlinkFlux's (`choiceKey` `blink`): `src` is a link of miaw.tv's, `https://miaw.tv/api/blink/v/{token}`, a token miaw.tv signs (`{ kind, tmdbId, language, expiresAt, nonce, net }` and its signature, valid about 2 hours) that redirects to a file on one of BlinkFlux's hosts (`goliath.website`, `logistilla.website`, `zen-*.store`…, `/series/VF/{Name}/S01/{Name}-S01-E01.mp4`, movies included), which redirects to its signing step (`falzey.lol/api/video_proxy.php`, which answers only a `Referer` of miaw.tv's or BlinkFlux's, and otherwise redirects elsewhere), which redirects to the signed file (`?ff={expiry}.{signature}&fk=…`, about 4 hours). The link stays the stream's URL, so every request of the player follows the redirects (see [Headers and proxies](#headers-and-proxies)). The file is one MP4 with its index first (see [MP4 files](#mp4-files)).
- **Spica** is the Sharecloudy and miwav host's (`choiceKey` `miwav`, `/api/miwav/hd/{id}.m3u8`, or `source:sharecloudy`, `sharecloudy.com/iframe/{id}`): the file's player page (`miwav.net/iframe/{id}`) names its HLS playlist (`file: "https://miNNN.miwav.net/files/…m3u8"`). Those hosts lose files (Inception's `mi86131.miwav.net` no longer resolved in December 2026), so when the playlist named can't be fetched, Spica plays miaw.tv's copy (`miaw.tv/api/miwav/hd/{id}.m3u8`, which redirects to `sha.miaw.life`), whose URIs are all absolute; a copy naming relative ones is refused (`failed`), since a player would resolve them against the link. A page saying the file is no longer there ("File Unavailable") is `notFound`.

A miaw.tv reply without the player is `notFound`; a 404 (a title miaw.tv doesn't list, or a special) too.

### Audio tracks in the segments

Rigel's streams carry several languages' audio in the same MPEG-TS segments, one stream each in the program map table, with its ISO 639 language descriptor (Squid Game: English, Hindi, Korean, Tamil, Telugu). The lookup reads them from the best variant's first segment (`Stream.muxedAudio`). Demuxers play the first audio stream a program map table lists (hls.js does, and FFmpeg's first audio), so `selectMuxedAudio(bytes, index)` returns a copy of a segment whose every program map table lists audio stream `index` first, the others after it in their order, its CRC made again; nothing else changes, so a downloaded file keeps every track. A player passes each segment through it once another track is chosen, and reloads from the current position.

### MP4 files

Deneb's files, and some of Capella's episodes, are one MP4 file with its index (`moov`) first, from a host that answers `Range`. The lookup reads the index (`readProgressiveMp4`: no `Range`, the boxes up to the end of `moov`, then the rest cancelled; at most `PROGRESSIVE_MP4_MAX_INDEX_BYTES`), and describes the file as HLS would: one variant, its codecs and picture size from the index, fragmented MP4 in byte ranges (`Stream.progressiveMp4`). `progressiveMp4Playlist(file)` is its media playlist: an `#EXT-X-MAP` of the index's bytes, then a fragment of at least `PROGRESSIVE_MP4_FRAGMENT_SECONDS` from each video keyframe, as a byte range of the file covering its samples. A player answers the playlist and the map itself (`progressiveMp4InitSegment`, an fMP4 init segment made from the index), fetches each fragment's range, and passes it through `progressiveMp4Fragment(file, offset, bytes)`, which rebuilds it as `moof` and `mdat`, the video's edit list applied (the first frame shows at 0; the audio's priming, about 21 ms, is left in). A three-hour movie's index is about 10 MiB (a 2 h 25 movie's, 8.3 MiB; a 54-minute episode's, 2.9 MiB), parsed in about 70 ms; it must be downloaded within `PROGRESSIVE_MP4_INDEX_TIMEOUT_MS` (40 s) and the provider's timeout, so a slow connection may leave such a stream `failed`.

The video track may be H.264 (`avc1`, `avc3`) or HEVC (`hvc1`, `hev1`: most of Deneb's files are HEVC Main at 1080p). An HEVC track's codec comes from its `hvcC` box (ISO/IEC 14496-15, E.3: `hvc1.1.6.L120.90` is Main profile, Main tier, level 4.0), its picture size from its sample entry, and HDR from its colour box (`colr` with a PQ or HLG transfer) when it has one; its frame rate stays unknown (it is only in the parameter sets, which telescope doesn't read for HEVC). Whether the device can decode it is the player's to check, as for any codec. Other tracks (Deneb's French text subtitles, a data track) are skipped.

### What they serve

What the providers serve, checked in December 2026. `just check-providers` warns when a provider starts encrypting or using byte ranges.

|                         | Light                                                                                                                                           | Nebula                                                                                                                                                                                           | Polaris                                                                                                                                                                                                          | Sirius                                      |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Qualities               | Master playlist, 360p to 2160p (4K HEVC HDR10 on some titles), `CODECS` declared                                                                | Master playlist, 720p and 1080p (480p on some, 2160p on a few recent ones although the site says it has no 4K), no `CODECS`; `RESOLUTION` is nominal (1080p pictures from 1920×802 to 2592×1080) | One media playlist, resolution not declared (the file is named `1080p.m3u8`, `720p.m3u8`…): pictures from 1920×800 to 1920×1080, one 968×720                                                                     | Fails every request (HTTP 500 or no answer) |
| Codecs                  | As declared: H.264 High or Main, HEVC Main 10; the declared levels are sometimes off                                                            | H.264 Main (most) or High, levels 3.1 to 5.0; AAC-LC stereo                                                                                                                                      | H.264 Main (most, level 4.0 or 5.1) or High (3.1 to 4.1), 23.976 fps (60 on one title); AAC-LC stereo                                                                                                            |                                             |
| Segments                | fMP4 (CMAF), init segment `init.png`, segments `seg-vN.png`: plain MP4 despite the names                                                        | fMP4, init segment `init.mp4`, segments named `.jpg`/`.png`: plain MP4                                                                                                                           | MPEG-TS hidden in PNG images (`tsDa` chunk): H.264, AAC (ADTS) and ID3 timed metadata                                                                                                                            |                                             |
| Audio                   | Separate renditions (`#EXT-X-MEDIA` with `URI`): fMP4, AAC-LC, own init segment; several tracks on some titles (commentaries)                   | In the video segments (AAC); separate renditions on a few titles (Squid Game, Money Heist): one per language, named "(5.1)" but stereo, no `CHANNELS`                                            | In the video segments (AAC)                                                                                                                                                                                      |                                             |
| Encryption, byte ranges | None                                                                                                                                            | None                                                                                                                                                                                             | None                                                                                                                                                                                                             |                                             |
| Headers                 | Needs `Origin: https://cinejoy.pk` on every file; refuses others                                                                                | Serves without headers, but refuses a foreign `Origin`                                                                                                                                           | None needed; segments are on a separate CDN (`ttcdn-us.com`)                                                                                                                                                     |                                             |
| URLs                    | Stable path                                                                                                                                     | Stable path                                                                                                                                                                                      | Playlist carries a token valid about an hour; segment URLs don't                                                                                                                                                 |                                             |
| Captions                | WebVTT next to the playlist (`subtitles/sub-en.vtt`, `sub-en-sdh.vtt`): English on most titles, up to about 30 languages on some, none on a few | WebVTT next to the playlist (`subtitles/sub_eng_2.vtt`) on some recent titles (one or two languages), none on most                                                                               | WebVTT, about 30 to 40 languages on the titles tried, named by language (`english.vtt`, `portuguese_br.vtt`); a few marked `und`, whose language the library reads from the file name. Token valid about an hour |                                             |
| Thumbnails              | On every title tried: one JPEG sprite of 160 × 90 tiles, one every 10 s (11 s on a three-hour movie), 30 tiles a row                            | On some titles (recent ones, and the placeholder): same layout as Light's                                                                                                                        | None                                                                                                                                                                                                             |                                             |
| Chapters                | On every title tried; named on some movies, "Chapter N" on others                                                                               | None                                                                                                                                                                                             | None                                                                                                                                                                                                             |                                             |
| Placeholder             |                                                                                                                                                 | 60-second "not out until …" video for a few announced titles: reported `unreleased`                                                                                                              |                                                                                                                                                                                                                  |                                             |

Vega and Vega Dub (MegaPlay), on the anime tried: one 1080p variant, `CODECS` declared (H.264 High, AAC-LC), and an I-frame playlist the library leaves out; MPEG-TS segments named `.css`, `.webp`, `.jpg` and the like, with a Content-Type to match the name, plain MPEG-TS inside; audio in the segments, the original or the English dub, except on recent episodes (One Piece's from 2025), one file for both versions, with three variants (1080p, 720p, 360p) and separate Japanese and English tracks (`audioRenditions`), the Japanese marked as default: the version (`Stream.audio`) then says which track it is; no encryption or byte ranges; every file (the embed page, playlists, segments, captions, thumbnails) only with MegaPlay's `Referer`, refused with cinejoy's; host domains that change; WebVTT captions in one to five languages, labelled by language ("English", "Portuguese (Portuguese - (Brazilian))"); a WebP sprite of 160 × 90 thumbnails, one every 5 s; the intro and outro on most episodes; no chapters.

Rigel (Castle), on the titles tried (Squid Game, Inception, Parasite, Queen of Tears): one media playlist at 720p (1280×720, H.264 High, `CODECS` not declared), signed for a few hours; MPEG-TS segments named `.jpg` on `img*.hscow.com` (or `fcxmb.com`), plain MPEG-TS inside, with several AAC-LC stereo tracks on many titles (`muxedAudio`: five on Squid Game, two or three on others) and a language descriptor each; no encryption or byte ranges; every file served without headers to any origin; WebVTT captions in about 25 languages on series, one on most movies; no chapters; seek-preview sprites listed in its own format (not read).

Capella (KissKH), on the dramas tried: either one media playlist (720p, H.264 High and AAC-LC stereo in MPEG-TS, the episode as byte ranges of one `.ts` file on `streamingvideofaster1.site` or the like) or one MP4 file on a signed Cloudflare R2 link (H.264 High at 1280×544 and AAC-LC, index first); no encryption; files served with or without KissKH's headers; SRT subtitles in a few languages (English, Indonesian, Malay, Arabic, Khmer, French on Queen of Tears); no thumbnails or chapters.

Betelgeuse (Moviez, Uqload's files), on the titles tried (Inception, The Dark Knight, Spider-Man: Brand New Day, Dune: Part Two, Oppenheimer, Parasite, Anatomie d'une chute, Le Comte de Monte-Cristo, Breaking Bad, Lupin, Frieren): a master playlist, `CODECS` declared (H.264 High, AAC-LC), and an I-frame playlist the library leaves out; most files only 864×360 to 864×488, some 720p, recent ones up to 1080p (360p, 720p and 1080p variants); MPEG-TS segments of 5 s with timed ID3, the audio in them; on `multi` files, the French and the original audio also as separate renditions (MPEG-TS, mono AAC on the one probed), the French one marked default; no encryption or byte ranges; signed for 4 hours, not tied to an address; every file served to any origin, without headers, with `Range`; no captions (its player's subtitle link answered 404), a thumbnail index too sparse to use, no chapters.

Deneb (BlinkFlux), on the titles tried (Spider-Man: Brand New Day, Inception, Dune: Part Two, Interstellar, Intouchables, Le Comte de Monte-Cristo, Breaking Bad, Lupin, Squid Game, Sweet Home): one MP4 file of 0.5 to 7.3 GB, index first (2 to 9 MiB), HEVC Main (level 4.0, 1920×800 to 1920×1080) or H.264 High (1920×800 to 1920×1076), AAC-LC stereo in French, with French text subtitles or a data track the library leaves out; signed links (see [Deneb and Spica](#deneb-and-spica)); `Range` answered with 206, though now and then with a 200 and the whole file. No captions, thumbnails or chapters.

Spica (Sharecloudy, miwav), on the titles tried (Spider-Man: Brand New Day, Inception, Dune: Part Two, Intouchables): one media playlist at 1080p (1918×802 to 1920×1040, H.264 High, AAC-LC stereo tagged French, `CODECS` not declared); MPEG-TS segments of 1 to 10 s, named by the file's id, unsigned, relative URIs on the host's playlist; miaw.tv's copies (`sha.miaw.life`) cut in segments of 16 to 129 s, absolute URIs. No headers needed, any origin, `Range` answered. No captions, thumbnails or chapters. Few titles have one, and the hosts lose files (Le Comte de Monte-Cristo's: "File Unavailable", its copy gone too).

**Polaris's lost segments**: Polaris's segments are on TikTok's CDN (`ttcdn-us.com`), which answers a file it no longer has with a 72-byte, 1×1 WebP image and a 200, not an error. In December 2026 about half of the segments sampled were lost, on every title tried (all of Parasite's, the first ones of Queen of Tears' and Train to Busan's, a few hundred of Inception's 1,111). The lookup reads the start of five segments spread over the stream besides the first (`SAMPLE_SEGMENT_COUNT`, at once, for PNG-wrapped streams only: other hosts answer a lost file with an error) and reports a stream whose host lost one `failed` ("its host no longer has some of its segments"); a player meeting one anyway can't unwrap it, and moves on to the next provider.

**Camera recordings** can't be detected: copies filmed in cinemas (watermarks, burnt-in foreign subtitles) come with the same replies, playlists, resolutions and container metadata as proper releases, so they're reported `available`. Use the title's release dates (a digital, physical or TV release on TMDB) to decide whether a stream can be a proper release.

**Subtitle files** listed by `getSubtitles` are served from `subs2.wing.st`, which allows cross-origin requests and needs no headers.

## Headers and proxies

Stream hosts expect the `Origin` and `Referer` of the site they serve, each family its own: `PLAYBACK_HEADERS.cinejoy` (cinejoy.pk's) for the stream API's hosts, `PLAYBACK_HEADERS.megaplay` for Vega's, which refuse cinejoy's, with the `X-Requested-With` MegaPlay's sources require, `PLAYBACK_HEADERS.kisskh` for Capella's hosts and KissKH's API, `PLAYBACK_HEADERS.moviez` for Betelgeuse's (Moviez's pages and stream request, and the Uqload files, which serve anyone), `PLAYBACK_HEADERS.miaw` for Deneb's and Spica's (miaw.tv's API, which answers only its own `Referer`, and the hosts it leads to: BlinkFlux's signing step refuses other referrers), and `PLAYBACK_HEADERS.castle`, empty, for Rigel's hosts, which serve anyone but change domains, so a page reaches them through the same proxy (`playback-headers.json`). Every stream names its set (`Stream.headerSet`), and every request for its files carries it (`StreamHostFetch`'s `headerSet`, beside the set's `headers`). A page can't set those headers, so pass a `fetch` that routes stream-host requests through something that can, naming the set: Electron's `protocol.handle` or `webRequest`, a `WebViewClient.shouldInterceptRequest` on Android, or a server. In Node, the default `fetch` sends the headers itself. The stream API, subtitle and skip-time services, and Castle's API (Rigel's), allow cross-origin requests and are called with the global `fetch`; MegaPlay (Vega's pages and sources), KissKH's API (Capella's), Moviez (Betelgeuse's) and miaw.tv's API (Deneb's and Spica's) are asked through the `fetch` given, like a stream host, so the French providers add no origin a page connects to.

Every request is a `GET` but one: Betelgeuse's stream request, a `POST` of JSON to `MOVIEZ_STREAM_URL` with the `moviez` headers (`StreamHostFetch`'s `body`; Moviez refuses it unless it comes as `application/json` with its own `Origin` or `Referer`, which no page can send, and its CORS answer allows neither). A proxy forwards that one `POST` and refuses any other. A proxy must also follow redirects with the same set's headers: Deneb's link (`miaw.tv/api/blink/v/…`) redirects to a host of BlinkFlux's, which redirects to its signing step, which redirects to the signed file; Spica's copy link (`miaw.tv/api/miwav/hd/{id}.m3u8`) redirects to `sha.miaw.life`.

## Polaris segments

Polaris hides each MPEG-TS segment in a PNG image (`segmentsWrappedInPng`). `unwrapSegment(bytes)` returns the playable data (any other segment comes back unchanged); its doc comment shows an hls.js loader that uses it.

## Downloading

`getSegmentList(url, options)` reads every segment of a variant's (or an audio track's) media playlist, in order: its URL and byte range, its duration, the init segment before them, and for AES-128 the key's URL and the IV of each segment (the declared one, or the media sequence number's). `groupRendition(stream.audioRenditions, variant.audioGroup)` names the audio track a variant plays by default. Fetching, unwrapping, decrypting, putting a muxed audio track first (`selectMuxedAudio`) and writing the file are the downloader's. An MP4 file (`Stream.progressiveMp4`) has no playlist to read: its index's fragments are the segments, the init segment `progressiveMp4InitSegment`, each range rebuilt by `progressiveMp4Fragment`.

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
| `just update-anime-mapping`      | Regenerates the bundled anime mapping from its two lists (private recipe)                            |

The unit tests never call the live services: they read the recorded fixtures in `tests/fixtures/` (see its README) and fake the stream hosts and the APIs. Only the live scripts call them, and nothing live runs on pull requests.

The stream API's requests are sealed by the site's `crush.wasm`, bundled as `src/crush-wasm.ts` so no code is downloaded at run time. Daily maintenance ([Tooling](../../docs/architecture/tooling.md)) runs `just update-crush-wasm` every day: when the site's copy changed, the new one is taken only if every verified provider serving the reference titles with the bundled copy still serves them with it, and committed to `main` once `just test` passes; `just full` runs before its hotfix release. When the site's copy can't be downloaded or fails that check, the run fails, so GitHub emails the owner. When every provider turns `outdated` at once (the stream API's replies stop decrypting), nothing serves with the bundled copy, so the check passes: run `just update-crush-wasm` by hand, then `just test` and `just check-providers`, and commit the regenerated file.

Daily maintenance also runs `just update-anime-mapping` every day: the output depends only on the lists' content, in a stable order, so it changes only when a mapping does, and a change is committed to `main` once `just test` passes, then shipped as a hotfix like a `crush.wasm` refresh (`just full` runs before it). When a list can't be downloaded or read, the run fails.

Daily maintenance also runs `just check-providers` every day, since the providers change without any commit here, and runs it a second time a few minutes after a failure so a short outage doesn't fail the run. The check fails on the provider verdicts of `scripts/provider-health.ts` (a verified provider or one of Vega's `outdated`, `blocked` or missing every reference title, a verified provider no longer listed, a provider the site lists under one of Vega's names, a reference title taken for a placeholder, an unverified provider serving the reference titles, a new provider), when a thumbnail index or chapter list can't be read, when a stream's codecs can't be read from its media, when a first segment isn't in the format its init segment says or PNG unwrapping breaks, when a placeholder candidate comes back `available` before its release date, or when subtitles or skip times stop coming back.

Placeholders are checked live on `PLACEHOLDER_CANDIDATES` in `scripts/check-providers.ts`: announced titles, each looked up on the verified providers until its release date. Providers make placeholders for only a few titles, so when none of the candidates gets one the check only adds a notice (the unit tests still cover detection, from a recorded placeholder). To refresh it, add announced titles to the list (the most awaited ones a few weeks out are the likeliest; Avengers: Doomsday was the only one with a placeholder in December 2026) with their TMDB id and primary release date (the first anywhere, from which the app shows a movie: a copy filmed in a cinema abroad is a real stream, not a placeholder the library missed), and remove those whose date has passed.
