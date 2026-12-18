/**
 * The player's quality menu (AGENTS.md, Player): the qualities the stream playing offers here,
 * then each quality only another playable provider offers (the owner's decision, like the audio
 * menu's languages), with the language it would play in when that isn't the one playing ("1080p
 * (English)" while French plays). Picking one of those switches to that provider at the same
 * position, on that quality.
 * @module
 */

import { formatLanguage } from '#lib/i18n/format.ts';
import { m } from '#lib/i18n/messages/messages.js';
import {
	comparePlayableStreams,
	compareVariants,
	qualityHeight,
	type PlayableStream,
	type PlayableVariant
} from '#lib/streams/playable-stream.ts';
import { shownProvider, type PlayableProvider } from '#lib/streams/provider-versions.ts';
import type { StreamAudio } from '#lib/streams/stream-audio.ts';
import type { ProviderState } from '#lib/streams/stream-lookup.ts';
import type { AudioTrack } from './playback-engine.ts';
import { playingLanguage, startingLanguage } from './playing-language.ts';
import { qualityLabel } from './track-labels.ts';

/** What picking an entry does. */
export type QualityChoice =
	/** A quality of the stream playing. */
	| { readonly kind: 'variant'; readonly variant: PlayableVariant }
	/** A quality of another provider's stream: its media playlist's `url`. */
	| { readonly kind: 'provider'; readonly provider: string; readonly url: string };

/** An entry of the menu: its value (unique in the menu), its label and what it does. */
export interface QualityMenuEntry {
	readonly value: string;
	readonly label: string;
	readonly choice: QualityChoice;
}

/** The menu, and the value of the entry playing (`null` when none is). */
export interface QualityMenu {
	readonly entries: readonly QualityMenuEntry[];
	readonly selected: string | null;
}

/** What the menu is built from: the player's state. */
export interface QualityMenuInput {
	readonly providers: readonly ProviderState[];
	readonly stream: PlayableStream | undefined;
	/** The qualities of the stream playing, best first, and the one playing. */
	readonly qualities: readonly PlayableVariant[];
	readonly quality: PlayableVariant | undefined;
	/** The stream playing's audio tracks, and the one playing. */
	readonly tracks: readonly AudioTrack[];
	readonly track: number | undefined;
	/** The audio picked for Vega (`comparePlayableStreams`' `preferred`). */
	readonly audio: StreamAudio;
	/** The audio language the user picked in the player, if any. */
	readonly language: string | undefined;
}

/** A quality another provider offers, with the language its stream would play in. */
interface Offer {
	readonly provider: PlayableProvider;
	readonly variant: PlayableVariant;
	readonly language: string;
}

/** What tells qualities apart in the menu: the height it is named by, and HDR. */
function qualityKey(variant: PlayableVariant): string | undefined {
	const height = qualityHeight(variant);
	return height === undefined ? undefined : `${String(height)}${variant.hdr ? ' HDR' : ''}`;
}

/**
 * The quality menu: the stream playing's qualities, and each quality (a height, with or without
 * HDR) none of them has that another provider offers, from the provider that would play it in the
 * language playing when one does, otherwise the best (`comparePlayableStreams`); best first.
 */
export function qualityMenu(input: QualityMenuInput): QualityMenu {
	const stream = input.stream;
	if (stream === undefined || input.qualities.length === 0) return { entries: [], selected: null };
	const own = new Set(input.qualities.map(qualityKey));
	const language = playingLanguage(stream, input.tracks, input.track, input.language);
	const playing = input.providers.find(({ name }) => name === stream.provider);
	const playingShown = playing === undefined ? stream.provider : shownProvider(playing);
	const others = input.providers
		.filter(
			(state): state is PlayableProvider =>
				state.status === 'playable' && shownProvider(state) !== playingShown
		)
		.toSorted((first, second) =>
			comparePlayableStreams(first.stream, second.stream, input.audio, input.language)
		);
	const offers = new Map<string, Offer>();
	for (const provider of others) {
		const starts = startingLanguage(provider.stream, input.language);
		for (const variant of provider.stream.variants) {
			const key = qualityKey(variant);
			if (key === undefined || own.has(key)) continue;
			const offered = offers.get(key);
			// The first provider in the order wins, unless a later one plays the language playing.
			if (offered === undefined || (offered.language !== language && starts === language)) {
				offers.set(key, { provider, variant, language: starts });
			}
		}
	}
	const entries = [
		...input.qualities.map((variant) => ({
			variant,
			entry: {
				value: variant.url,
				label: qualityLabel(variant, input.qualities),
				choice: { kind: 'variant', variant }
			} satisfies QualityMenuEntry
		})),
		...[...offers.values()].map(({ provider, variant, language: offered }) => {
			const quality = qualityLabel(variant, [variant]);
			return {
				variant,
				entry: {
					value: `provider:${provider.name}:${variant.url}`,
					label:
						offered === language
							? quality
							: m.player_quality_language({ quality, language: formatLanguage(offered) }),
					choice: { kind: 'provider', provider: provider.name, url: variant.url }
				} satisfies QualityMenuEntry
			};
		})
	]
		.toSorted((first, second) => compareVariants(first.variant, second.variant))
		.map(({ entry }) => entry);
	return { entries, selected: input.quality?.url ?? null };
}
