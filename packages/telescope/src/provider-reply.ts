/**
 * What a provider answers for a movie or episode it has, whichever service it comes from (the
 * stream API's providers, `stream-api.ts`, or telescope's own, `own-providers.ts`): the stream the
 * lookup then reads, the headers its hosts need, and the files and facts that come with it.
 *
 * @module
 */
import type { Caption } from './captions.ts';
import type { Media } from './media.ts';
import type { ProviderResult } from './provider-failure.ts';
import type { SkipTimes } from './skip-times.ts';
import type { PlaybackHeaderSet } from './stream-hosts.ts';
import type { Thumbnail } from './thumbnails.ts';

/**
 * The audio carried in a stream's segments, when its provider says: `original`, the title's own
 * language (Vega, whose sub streams play the Japanese, Chinese or Korean the anime was made in),
 * or `englishDub` (Vega Dub). The others don't say: a separate rendition names its own language.
 */
export type StreamAudio = 'original' | 'englishDub';

/**
 * What a provider's `url` holds: an HLS playlist (master or media), or one MP4 file with its
 * index first, which the library reads as HLS (Capella's on some episodes; see
 * `progressive-mp4.ts`).
 */
export type StreamFormat = 'hls' | 'progressiveMp4';

/** A provider's answer for a movie or episode it has. */
export interface ProviderReply {
	/** The stream: an HLS playlist, or an MP4 file (`format`). */
	readonly url: string;
	readonly format: StreamFormat;
	/** The headers its hosts need on every request. */
	readonly headerSet: PlaybackHeaderSet;
	readonly captions: readonly Caption[];
	/** WebVTT index of seek-preview thumbnails, when the provider has one. */
	readonly thumbnailsUrl: string | undefined;
	/** Seek-preview thumbnails the reply lists itself (Rigel's); empty otherwise. */
	readonly thumbnails: readonly Thumbnail[];
	/** WebVTT chapter list, when the provider has one. */
	readonly chaptersUrl: string | undefined;
	readonly audio: StreamAudio | undefined;
	/**
	 * The language of the audio in the segments (ISO 639-1), when the provider says (Betelgeuse's
	 * VF, miaw.tv's: French); `undefined` otherwise.
	 */
	readonly language: string | undefined;
	/** The intro and outro, timed to this provider's cut, when it gives them (Vega). */
	readonly skipTimes: SkipTimes | undefined;
	/**
	 * True when the provider found the title by its name (Rigel, Capella), not its id: its
	 * stream's duration must then agree with the runtime on TMDB too (see `runtimesAgree`), the
	 * last check against another title of the same name.
	 */
	readonly matchedByName: boolean;
}

/**
 * Asks the provider named `provider` for `media`. Fails with the provider's status (see
 * `ProviderReport`); rejects like `fetch` when a request itself fails.
 */
export type RequestReply = (
	provider: string,
	media: Media,
	signal: AbortSignal
) => Promise<ProviderResult<ProviderReply>>;
