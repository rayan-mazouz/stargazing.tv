/**
 * The player's audio menu (AGENTS.md, Player): the languages the video can play in, whichever
 * provider plays them (the owner's decision). First the stream playing's own (Vega's versions, or
 * its tracks), then each language only another playable provider has, with its quality when it
 * differs from the one playing (the provider isn't named: the owner's decision): picking one
 * switches to that provider at the same position, on its track in that language.
 * @module
 */

import { formatLanguage } from '#lib/i18n/format.ts';
import { m } from '#lib/i18n/messages/messages.js';
import {
	comparePlayableStreams,
	languageOf,
	qualityHeight,
	type PlayableStream,
	type PlayableVariant
} from '#lib/streams/playable-stream.ts';
import { shownProvider, type PlayableProvider } from '#lib/streams/provider-versions.ts';
import { STREAM_AUDIO_LANGUAGES, type StreamAudio } from '#lib/streams/stream-audio.ts';
import type { ProviderState } from '#lib/streams/stream-lookup.ts';
import type { AudioTrack } from './playback-engine.ts';
import { audioTrackLabels, qualityLabel } from './track-labels.ts';

/** What picking an entry does. */
export type AudioChoice =
	/** A track of the stream playing. */
	| { readonly kind: 'track'; readonly id: number; readonly language: string | undefined }
	/** Another version of the provider playing (Vega's). */
	| { readonly kind: 'version'; readonly audio: StreamAudio }
	/** The stream playing's own audio, when it has a single one. */
	| { readonly kind: 'current' }
	/** Another provider, which plays `language`. */
	| { readonly kind: 'provider'; readonly provider: string; readonly language: string };

/** An entry of the menu: its value (unique in the menu), its label and what it does. */
export interface AudioMenuEntry {
	readonly value: string;
	readonly label: string;
	readonly choice: AudioChoice;
}

/** The menu, and the value of the entry playing (`null` when none is). */
export interface AudioMenu {
	readonly entries: readonly AudioMenuEntry[];
	readonly selected: string | null;
}

/** What the menu is built from: the player's state. */
export interface AudioMenuInput {
	readonly providers: readonly ProviderState[];
	readonly stream: PlayableStream | undefined;
	/** The versions of the provider playing that play here, when several (Vega's). */
	readonly versions: readonly PlayableProvider[];
	/** The stream playing's tracks, and the one playing. */
	readonly tracks: readonly AudioTrack[];
	readonly track: number | undefined;
	/** The quality playing, once known. */
	readonly quality: PlayableVariant | undefined;
	/** The audio picked for Vega (`comparePlayableStreams`' `preferred`). */
	readonly audio: StreamAudio;
}

/** The stream playing's own entries, each with the language it plays (when it names one). */
function ownEntries(
	input: AudioMenuInput,
	stream: PlayableStream
): { entries: readonly (AudioMenuEntry & { language: string | undefined })[]; selected: string } {
	if (input.versions.length > 1) {
		return {
			entries: input.versions.flatMap(({ audio }) => {
				if (audio === undefined) return [];
				const language = STREAM_AUDIO_LANGUAGES[audio];
				const choice = { kind: 'version', audio } as const;
				return [{ value: `version:${audio}`, label: formatLanguage(language), choice, language }];
			}),
			selected: `version:${stream.audio ?? ''}`
		};
	}
	if (input.tracks.length > 0) {
		const labels = audioTrackLabels(input.tracks);
		return {
			entries: input.tracks.map((track) => {
				const language = languageOf(track.language);
				return {
					value: `track:${String(track.id)}`,
					label: labels.get(track.id) ?? '',
					choice: { kind: 'track', id: track.id, language },
					language
				};
			}),
			selected: `track:${String(input.track ?? -1)}`
		};
	}
	// Audio that names no language counts as English (the owner's decision).
	const language = stream.startLanguage ?? 'en';
	return {
		entries: [
			{
				value: 'current',
				label: formatLanguage(language),
				choice: { kind: 'current' },
				language
			}
		],
		selected: 'current'
	};
}

/**
 * The audio menu: shown when it has two entries or more (`entries` is empty otherwise). A language
 * the stream playing plays isn't offered again from another provider; of the providers playing one
 * it doesn't, the best for that language (`comparePlayableStreams`) is offered, with the quality
 * it starts on when that isn't the one playing.
 */
export function audioMenu(input: AudioMenuInput): AudioMenu {
	const stream = input.stream;
	if (stream === undefined) return { entries: [], selected: null };
	const own = ownEntries(input, stream);
	const covered = new Set(own.entries.flatMap(({ language }) => language ?? []));
	const playing = input.providers.find(({ name }) => name === stream.provider);
	const playingShown = playing === undefined ? stream.provider : shownProvider(playing);
	const height = qualityHeight(input.quality ?? stream.startVariant);
	const others = input.providers.filter(
		(state): state is PlayableProvider =>
			state.status === 'playable' && shownProvider(state) !== playingShown
	);
	const languages = [
		...new Set(others.flatMap(({ stream: other }) => other.audioLanguages))
	].filter((language) => !covered.has(language));
	const elsewhere = languages.flatMap((language): AudioMenuEntry[] => {
		const [best] = others
			.filter(({ stream: other }) => other.audioLanguages.includes(language))
			.toSorted((first, second) =>
				comparePlayableStreams(first.stream, second.stream, input.audio, language)
			);
		if (best === undefined) return [];
		const start = best.stream.startVariant;
		const name = formatLanguage(language);
		return [
			{
				value: `provider:${best.name}:${language}`,
				label:
					qualityHeight(start) === height
						? name
						: m.player_audio_quality({ language: name, quality: qualityLabel(start, [start]) }),
				choice: { kind: 'provider', provider: best.name, language }
			}
		];
	});
	const entries = [
		...own.entries.map(({ value, label, choice }) => ({ value, label, choice })),
		...elsewhere.toSorted((first, second) => first.label.localeCompare(second.label))
	];
	return entries.length > 1 ? { entries, selected: own.selected } : { entries: [], selected: null };
}
