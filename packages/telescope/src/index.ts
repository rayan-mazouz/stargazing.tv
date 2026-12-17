/**
 * telescope: looks up streams, subtitles and skip times of movies and
 * episodes by TMDB id, using the same services as cinejoy.pk.
 *
 * - `findStreams(media, options)`: asks every provider at once, and reports
 *   each one's answer as it arrives.
 * - `getSubtitles(media, options)`: the subtitle files available.
 * - `getSkipTimes(media, options)`: intro, recap, outro and preview times.
 * - `getThumbnails(url, options)`, `thumbnailAt(thumbnails, seconds)`: a
 *   stream's seek-preview thumbnail sprites, when its provider has them.
 * - `getChapters(url, options)`: a stream's chapters, when its provider has them.
 * - `probeVariant(stream, variant, options)`, `probeAudioRendition(rendition,
 *   options)`: the codecs, picture size and channels a playlist doesn't
 *   declare, read from the media itself.
 * - `unwrapSegment(bytes)`: the video inside a PNG-wrapped segment (Polaris).
 * - `selectMuxedAudio(bytes, index)`: a segment that plays another of the audio tracks it
 *   carries (Rigel).
 * - `getSegmentList(url, options)`: every segment of a media playlist, with the key and IV of
 *   each encrypted one, for a downloader.
 *
 * Expected failures come back as values (`Result`), never as exceptions; only
 * an invalid `Media` (a bug in the caller) throws.
 *
 * Where each answer comes from:
 * - Streams: the providers listed by `api2.wing.st/servers` (Light, Nebula,
 *   Sirius, Polaris in December 2026) that are in `VERIFIED_PROVIDERS` (all
 *   but Sirius). Each one is asked with `POST /g`, sealed by the site's own
 *   `crush.wasm` (bundled, see `crush-wasm.ts`). The reply holds an HLS
 *   playlist URL, and sometimes captions, a thumbnail index and chapters; the
 *   library reads that playlist and the start of its media (an init segment,
 *   or a segment) to describe the stream. A provider outside the verified list is never asked
 *   until its streams have been checked and it has been added.
 * - Anime streams also from Vega and Vega Dub (`vega.ts`, which a lookup imports on first use): MegaPlay
 *   (`megaplay.buzz`), by the MyAnimeList id and episode the bundled anime
 *   mapping gives (`anime-mapping.json`), read like the others' once its
 *   sources give the playlist.
 * - Streams also from Rigel (`rigel.ts`): Castle's film API (`api.hlowb.com`,
 *   `api.fstcy.com`), and Capella (`capella.ts`): KissKH's (`kisskh.co`), found
 *   by the title's name; Capella's MP4 files are read as HLS
 *   (`progressive-mp4.ts`).
 * - French-dubbed streams also from Betelgeuse (`betelgeuse.ts`): Moviez
 *   (`api.moviez.ac`), Uqload's files, and from Deneb and Spica
 *   (`miaw-providers.ts`): miaw.tv's API (`miaw.tv/api/watch`), BlinkFlux's MP4
 *   files and the Sharecloudy host's HLS, all by TMDB id.
 * - Subtitles: `subs2.wing.st/subtitles`.
 * - Skip times: TheIntroDB (`api.theintrodb.org`).
 *
 * Runtime: any environment with `fetch`, `WebAssembly`, `crypto.subtle`,
 * `Intl` and `atob`: Chromium 111 and later (Electron, Android WebView), Node
 * 20 and later. The APIs (the stream API, the subtitle service, TheIntroDB,
 * Castle's) allow cross-origin requests; stream hosts, MegaPlay's pages and
 * sources, KissKH's API, Moviez's pages and its one `POST`
 * (`MOVIEZ_STREAM_URL`), and miaw.tv's API need the headers of their set
 * (`PLAYBACK_HEADERS`), or go through the same proxy, which a page can't do
 * itself (see `StreamHostFetch`).
 *
 * @module
 */

export type { EpisodePlace, Media, TitleHints } from './media.ts';
export type { Result, TelescopeError, TelescopeErrorKind } from './result.ts';
export type { FailureStatus } from './provider-failure.ts';
export type { StreamAudio } from './provider-reply.ts';
export { CASTLE_API_URLS } from './castle.ts';
export { MOVIEZ_STREAM_URL } from './moviez.ts';
export { selectMuxedAudio, type MuxedAudioTrack } from './muxed-audio.ts';
export type { Provider } from './stream-api.ts';
export {
	groupRendition,
	nominalHeight,
	type AudioRendition,
	type ByteRange,
	type Encryption,
	type Variant
} from './playlist.ts';
export { probeAudioRendition, probeVariant } from './probe.ts';
export type { Caption } from './captions.ts';
export type { Container } from './segments.ts';
export {
	PLAYBACK_HEADER_SETS,
	PLAYBACK_HEADERS,
	type PlaybackHeaderSet,
	type StreamHostFetch,
	type StreamHostOptions
} from './stream-hosts.ts';
export {
	compareStreams,
	findStreams,
	isPlaceholder,
	PLACEHOLDER_MAX_DURATION,
	PLACEHOLDER_MAX_DURATION_WITHOUT_RUNTIME,
	PLACEHOLDER_MAX_SHARE_OF_RUNTIME,
	PROVIDER_TIMEOUT_MS,
	TIER_TWO_PROVIDER_TIMEOUT_MS,
	type LookupOptions,
	type ProviderReport,
	type Stream,
	type StreamLookup
} from './streams.ts';
export { unwrapSegment } from './segments.ts';
export {
	PROGRESSIVE_MP4_FRAGMENT_SECONDS,
	progressiveMp4Fragment,
	progressiveMp4InitSegment,
	progressiveMp4Playlist,
	readProgressiveMp4,
	type ProgressiveMp4,
	type ProgressiveMp4Fragment
} from './progressive-mp4.ts';
export {
	getSegmentList,
	parseSegmentList,
	sequenceNumberIv,
	type Segment,
	type SegmentFile,
	type SegmentKey,
	type SegmentList
} from './segment-list.ts';
export { VERIFIED_PROVIDERS } from './verified-providers.ts';
export { getThumbnails, thumbnailAt, type Rectangle, type Thumbnail } from './thumbnails.ts';
export { getChapters, type Chapter } from './chapters.ts';
export {
	getSubtitles,
	type Subtitle,
	type SubtitleFormat,
	type SubtitlesOptions
} from './subtitles.ts';
export {
	getSkipTimes,
	type SkipTimes,
	type SkipTimesOptions,
	type TimeRange
} from './skip-times.ts';
