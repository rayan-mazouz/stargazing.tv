/**
 * What a provider answers for a movie or episode it has, whichever service it comes from (the
 * stream API's providers, `stream-api.ts`, or Vega's, `vega.ts`): the playlist the lookup then
 * reads, the headers its hosts need, and the files and facts that come with it.
 *
 * @module
 */
import type { Caption } from './captions.ts';
import type { Media } from './media.ts';
import type { ProviderResult } from './provider-failure.ts';
import type { SkipTimes } from './skip-times.ts';
import type { PlaybackHeaderSet } from './stream-hosts.ts';

/**
 * The audio carried in a stream's segments, when its provider says: `original`, the title's own
 * language (Vega, whose sub streams play the Japanese, Chinese or Korean the anime was made in),
 * or `englishDub` (Vega Dub). The others don't say: a separate rendition names its own language.
 */
export type StreamAudio = 'original' | 'englishDub';

/** A provider's answer for a movie or episode it has. */
export interface ProviderReply {
	/** The HLS playlist, master or media. */
	readonly playlistUrl: string;
	/** The headers its hosts need on every request. */
	readonly headerSet: PlaybackHeaderSet;
	readonly captions: readonly Caption[];
	/** WebVTT index of seek-preview thumbnails, when the provider has one. */
	readonly thumbnailsUrl: string | undefined;
	/** WebVTT chapter list, when the provider has one. */
	readonly chaptersUrl: string | undefined;
	readonly audio: StreamAudio | undefined;
	/** The intro and outro, timed to this provider's cut, when it gives them (Vega). */
	readonly skipTimes: SkipTimes | undefined;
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
