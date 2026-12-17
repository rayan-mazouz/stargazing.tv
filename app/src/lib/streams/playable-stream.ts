/**
 * A stream the player can play here: one provider's stream reduced to the variants this device
 * decodes, with the one to start with. The app's domain type for telescope's `Stream`; nothing
 * outside the streams module sees telescope's own types.
 * @module
 */

import {
	groupRendition,
	nominalHeight,
	type AudioRendition,
	type Stream,
	type Variant
} from '@stargazing/telescope';
import type { PlaybackHeaderSet } from '#lib/platform/stream-proxy.ts';
import { seconds, type Seconds } from '#lib/seconds.ts';
import type { ProgressiveFile } from './segments.ts';
import { SeekThumbnails } from './thumbnails.ts';
import { skipSegmentsOf, type SkipSegments } from './skip-times.ts';
import {
	DEFAULT_AUDIO_LANGUAGE,
	STREAM_AUDIO_LANGUAGES,
	type StreamAudio
} from './stream-audio.ts';

/** A provider's tier: 1 for those a player starts with, 2 for those that may take long. */
export type ProviderTier = 1 | 2;

/** A quality of a stream that this device decodes. */
export interface PlayableVariant {
	/** Its media playlist, as the master playlist names it (resolved): the key hls.js matches. */
	readonly url: string;
	/** Its picture's real width, once probed; as the playlist declares it otherwise. */
	readonly width: number | undefined;
	/** `undefined` when neither the playlist nor the media says. */
	readonly height: number | undefined;
	/**
	 * Its quality as the height of a 16:9 picture of the same width or height (telescope's
	 * `nominalHeight`: 1080 for a letterboxed 1920×802), which ranks and names it; `undefined`
	 * when its size is unknown.
	 */
	readonly nominalHeight: number | undefined;
	readonly bandwidth: number | undefined;
	readonly hdr: boolean;
	readonly frameRate: number | undefined;
	/**
	 * The media playlist of the audio it plays by default (the audio language's when the stream
	 * has it, else English's, except in Vega's original version: see `startRendition`), when its audio is separate (Light's
	 * always, Nebula's on a few titles, MegaPlay's recent episodes); `undefined` when the audio is
	 * in its own segments.
	 */
	readonly audioPlaylistUrl: string | undefined;
}

/** A caption file the provider serves with its stream, timed to its cut. */
export interface ProviderCaption {
	/** On the stream host: fetched through the stream proxy. */
	readonly url: string;
	/** The headers its host needs: its stream's. */
	readonly headerSet: PlaybackHeaderSet;
	/** ISO 639-1, when known. */
	readonly language: string | undefined;
	/** The provider's name for the file (`sub-en-sdh`). */
	readonly label: string;
	readonly format: 'srt' | 'vtt';
	readonly hearingImpaired: boolean;
}

/** An audio track the segments carry beside others (Rigel's: one per language). */
export interface MuxedAudio {
	/** Its place among the segments' audio tracks, from 0 (`segmentWithAudio`'s `track`). */
	readonly index: number;
	/** ISO 639-1, when the segments say. */
	readonly language: string | undefined;
}

/** A provider's stream, as this device can play it. */
export interface PlayableStream {
	/** The provider's name ("Light", "Nebula", "Polaris", "Vega", "Rigel", "Capella"). */
	readonly provider: string;
	/**
	 * Whether its provider plays first whenever it has a stream, whatever the others offer (Vega's
	 * versions, the owner's decision: see `isPreferredProvider`).
	 */
	readonly preferred: boolean;
	/**
	 * Its provider's tier (telescope's `Provider.tier`): a tier-two provider's stream (Rigel's,
	 * Capella's) plays only when no tier-one provider has one (the owner's decision).
	 */
	readonly tier: ProviderTier;
	/**
	 * The HLS playlist (master or media) on the stream host, or the MP4 file when
	 * `progressiveFile` is set.
	 */
	readonly playlistUrl: string;
	/**
	 * The index of the MP4 file `playlistUrl` is (Capella's on some episodes), which is played as
	 * HLS from it (`progressiveFilePlaylist` and the rest); `undefined` for an HLS playlist.
	 */
	readonly progressiveFile: ProgressiveFile | undefined;
	/** The headers every file of the stream needs, by their set: the stream proxy sends them. */
	readonly headerSet: PlaybackHeaderSet;
	/** The variants this device decodes, best first; never empty. */
	readonly variants: readonly PlayableVariant[];
	/**
	 * The variant to start with: the best one this device decodes, smoothly or not (the player
	 * never lowers the quality on its own; the user can pick a lower one).
	 */
	readonly startVariant: PlayableVariant;
	readonly duration: Seconds;
	/** Every segment is a PNG image to unwrap first (Polaris). */
	readonly segmentsWrappedInPng: boolean;
	readonly captions: readonly ProviderCaption[];
	/** The seek-preview thumbnail index, when the provider has one. */
	readonly thumbnailsUrl: string | undefined;
	/**
	 * The seek-preview thumbnails the provider listed itself (Rigel's), without an index to fetch;
	 * `undefined` otherwise.
	 */
	readonly thumbnails: SeekThumbnails | undefined;
	/** The audio in its segments, when the provider says (a separate track says its own). */
	readonly audio: StreamAudio | undefined;
	/**
	 * The audio tracks its segments carry, when several (Rigel's, one per language); empty
	 * otherwise. The player's audio menu lists them, and every segment then goes through
	 * `segmentWithAudio` with the one chosen.
	 */
	readonly muxedAudio: readonly MuxedAudio[];
	/**
	 * The track of `muxedAudio` to start on: the audio language's when the segments carry it, else
	 * English's (the owner's decision), otherwise their own first; `undefined` without `muxedAudio`.
	 */
	readonly startMuxedAudio: number | undefined;
	/**
	 * Whether the audio it starts on is in the audio language its lookup was made for (the "Audio
	 * language" setting): Vega's version is in its own (its original Japanese, its dub English);
	 * another provider's is in the language its provider, or the separate or muxed track it starts
	 * on, names. Audio that names no language counts as English (the owner's decision).
	 */
	readonly inAudioLanguage: boolean;
	/**
	 * The language of the audio it starts on (ISO 639-1), as `inAudioLanguage` reads it;
	 * `undefined` when it names none (counted as English).
	 */
	readonly startLanguage: string | undefined;
	/**
	 * The languages it can play (ISO 639-1), the one it starts on first: its provider's (Vega's
	 * versions, the French-dubbed providers), its separate tracks', its muxed tracks'; empty when
	 * none is named.
	 */
	readonly audioLanguages: readonly string[];
	/**
	 * The intro and outro of this provider's cut, when it gives them (Vega's): the player uses
	 * them while this stream plays, when TheIntroDB has none.
	 */
	readonly skipSegments: SkipSegments | undefined;
}

/** The usual resolutions, by picture height, which a quality's name rounds to. */
const USUAL_HEIGHTS: readonly number[] = [4320, 2160, 1440, 1080, 720, 576, 480, 360, 240, 144];

/**
 * The height a quality is named by: the usual resolution nearest its nominal height (the higher
 * on a tie), or `undefined` when its size is unknown.
 */
export function qualityHeight(variant: Pick<PlayableVariant, 'nominalHeight'>): number | undefined {
	const nominal = variant.nominalHeight;
	if (nominal === undefined) return undefined;
	return USUAL_HEIGHTS.reduce((nearest, height) =>
		Math.abs(height - nominal) < Math.abs(nearest - nominal) ? height : nearest
	);
}

/**
 * The separate audio track `variant` of `stream` starts on: its group's track in `language` (the
 * audio language) when it has one, else telescope's (`groupRendition`, English first), except in
 * Vega's versions, whose audio is their own: the original version starts on its group's track in
 * another language than English when it has one. MegaPlay serves its recent episodes as one file
 * for both versions, with a Japanese and an English track: the original version must play the
 * Japanese.
 */
function startRendition(
	stream: Stream,
	variant: Variant,
	language: string
): AudioRendition | undefined {
	const rendition = groupRendition(stream.audioRenditions, variant.audioGroup);
	const inGroup = stream.audioRenditions.filter(({ group }) => group === variant.audioGroup);
	if (stream.audio === 'englishDub') return rendition;
	if (stream.audio === 'original') {
		const original = inGroup.find(
			({ language: tag }) => tag !== undefined && isEnglish(tag) === false
		);
		return original ?? rendition;
	}
	return inGroup.find(({ language: tag }) => languageOf(tag) === language) ?? rendition;
}

/** `variant` of `stream` as a playable variant, starting on `language`'s audio when it has one. */
function playableVariant(stream: Stream, variant: Variant, language: string): PlayableVariant {
	const { url, width, height, bandwidth, hdr, frameRate } = variant;
	return {
		url,
		width,
		height,
		nominalHeight: nominalHeight(variant),
		bandwidth,
		hdr,
		frameRate,
		audioPlaylistUrl: startRendition(stream, variant, language)?.url
	};
}

/** ISO 639-2's codes that name no language: undetermined, several, none, uncoded. */
const NO_LANGUAGE_CODES: ReadonlySet<string> = new Set(['und', 'mul', 'zxx', 'mis']);

/**
 * Whether `language` (an RFC 5646 tag, or ISO 639-2 as some playlists write it) is English;
 * `undefined` for a code that names no language.
 */
function isEnglish(language: string): boolean | undefined {
	const primary = language.toLowerCase().split('-')[0] ?? '';
	if (NO_LANGUAGE_CODES.has(primary)) return undefined;
	return primary === 'en' || primary === 'eng';
}

/**
 * The track of `stream`'s muxed audio to start on, for the audio language `language`: see
 * `PlayableStream.startMuxedAudio`.
 */
function startMuxedAudio(stream: Stream, language: string): number | undefined {
	const [first] = stream.muxedAudio;
	if (first === undefined) return undefined;
	const wanted = stream.muxedAudio.find((track) => track.language === language);
	const english = stream.muxedAudio.find((track) => track.language === 'en');
	return (wanted ?? english ?? first).index;
}

/**
 * A language tag (RFC 5646, or ISO 639-2 as some playlists and segments write it: `eng`, `fre`) as
 * ISO 639-1; `undefined` for one that names no language (`und`) or isn't one.
 */
export function languageOf(tag: string | undefined): string | undefined {
	const primary = tag?.toLowerCase().split('-')[0] ?? '';
	if (!/^[a-z]{2,3}$/.test(primary) || NO_LANGUAGE_CODES.has(primary)) return undefined;
	try {
		const language = new Intl.Locale(primary).language;
		return /^[a-z]{2}$/.test(language) ? language : undefined;
	} catch {
		return undefined;
	}
}

/** See `PlayableStream.audioLanguages`: of `stream`, starting at `variant` on `muxedStart`. */
function audioLanguages(
	stream: Stream,
	variant: PlayableVariant,
	muxedStart: number | undefined
): readonly string[] {
	const start = stream.audioRenditions.find(({ url }) => url === variant.audioPlaylistUrl);
	const muxed = stream.muxedAudio.find(({ index }) => index === muxedStart);
	const named = [
		stream.audio === undefined ? undefined : STREAM_AUDIO_LANGUAGES[stream.audio],
		stream.language,
		languageOf(start?.language),
		muxed?.language,
		...stream.audioRenditions.map(({ language }) => languageOf(language)),
		...stream.muxedAudio.map(({ language }) => language)
	];
	return [...new Set(named.filter((language) => language !== undefined))];
}

/**
 * The language of the audio `stream` starts on at `variant` (on the muxed track `muxedStart`), as
 * ISO 639-1; `undefined` when it names none.
 */
function startLanguage(
	stream: Stream,
	variant: PlayableVariant,
	muxedStart: number | undefined
): string | undefined {
	if (stream.audio !== undefined) return STREAM_AUDIO_LANGUAGES[stream.audio];
	if (stream.language !== undefined) return stream.language;
	const muxed = stream.muxedAudio.find(({ index }) => index === muxedStart);
	if (muxed !== undefined) return muxed.language;
	const track = stream.audioRenditions.find(({ url }) => url === variant.audioPlaylistUrl);
	return languageOf(track?.language);
}

/**
 * Orders variants best first: higher nominal height, then higher bandwidth; an unknown size ranks
 * last.
 */
export function compareVariants(first: PlayableVariant, second: PlayableVariant): number {
	return (
		(second.nominalHeight ?? 0) - (first.nominalHeight ?? 0) ||
		(second.bandwidth ?? 0) - (first.bandwidth ?? 0)
	);
}

/**
 * `stream` as a playable stream, from its variants this device decodes (as probed: a probed
 * picture can rank a variant differently from its playlist's order), or `undefined` when there
 * are none; `preferred` when its provider plays first whenever it has a stream; starting on its
 * audio in `language` (the "Audio language" setting) when it has it.
 */
export function playableStream(
	stream: Stream,
	decodable: readonly Variant[],
	preferred = false,
	tier: ProviderTier = 1,
	language: string = DEFAULT_AUDIO_LANGUAGE
): PlayableStream | undefined {
	const variants = decodable
		.map((variant) => playableVariant(stream, variant, language))
		.toSorted(compareVariants);
	const [best] = variants;
	if (best === undefined) return undefined;
	const { headerSet, skipTimes } = stream;
	const muxedStart = startMuxedAudio(stream, language);
	const starts = startLanguage(stream, best, muxedStart);
	return {
		provider: stream.provider,
		preferred,
		tier,
		playlistUrl: stream.url,
		progressiveFile: stream.progressiveMp4,
		headerSet,
		variants,
		startVariant: best,
		duration: seconds(stream.duration),
		segmentsWrappedInPng: stream.segmentsWrappedInPng,
		captions: stream.captions.map((caption) => ({ ...caption, headerSet })),
		thumbnailsUrl: stream.thumbnailsUrl,
		thumbnails:
			stream.thumbnails.length === 0 ? undefined : new SeekThumbnails(stream.thumbnails, headerSet),
		audio: stream.audio,
		muxedAudio: stream.muxedAudio,
		startMuxedAudio: muxedStart,
		inAudioLanguage: (starts ?? 'en') === language,
		startLanguage: starts,
		audioLanguages: audioLanguages(stream, best, muxedStart),
		skipSegments: skipTimes === undefined ? undefined : skipSegmentsOf(skipTimes)
	};
}

/**
 * How a stream's audio ranks at a given quality, with `preferred` the audio the user picked for
 * Vega: a version in the other audio ranks after the rest (0 before 1). A stream whose provider
 * doesn't say ranks first either way.
 */
export function audioRank(audio: StreamAudio | undefined, preferred: StreamAudio): number {
	return audio === undefined || audio === preferred ? 0 : 1;
}

/**
 * How a stream's audio ranks for the audio language the user picked in the player (`language`):
 * one that plays it first (0 before 1).
 */
export function languageRank(
	stream: Pick<PlayableStream, 'audioLanguages'>,
	language: string
): number {
	return stream.audioLanguages.includes(language) ? 0 : 1;
}

/**
 * Orders playable streams best first. With an audio language the user picked in the player
 * (`language`), the streams that play it first, whatever else. Then a preferred provider's (Vega's,
 * the owner's decision) before any other, and between Vega's versions, the one in the audio the
 * user picked (`preferred`, the "Anime audio" setting, the original by default) first, whatever
 * their quality; then one starting in the "Audio language" setting's language (English by
 * default) before one that doesn't, so a dub in it plays first; then a tier-one provider's before
 * a tier-two one's (the owner's decision); then by the variant each starts with: higher quality
 * (the height its menu names it by), then higher nominal height and bandwidth; an unknown size
 * ranks last.
 */
export function comparePlayableStreams(
	first: PlayableStream,
	second: PlayableStream,
	preferred: StreamAudio,
	language?: string
): number {
	const quality = (stream: PlayableStream): number => qualityHeight(stream.startVariant) ?? 0;
	const picked =
		language === undefined ? 0 : languageRank(first, language) - languageRank(second, language);
	return (
		picked ||
		Number(second.preferred) - Number(first.preferred) ||
		audioRank(first.audio, preferred) - audioRank(second.audio, preferred) ||
		Number(second.inAudioLanguage) - Number(first.inAudioLanguage) ||
		first.tier - second.tier ||
		quality(second) - quality(first) ||
		compareVariants(first.startVariant, second.startVariant)
	);
}
