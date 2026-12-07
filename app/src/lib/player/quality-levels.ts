/**
 * The qualities the player offers, matched with hls.js's levels. hls.js parses the master
 * playlist itself; each of the stream's playable variants is found among its levels by URL (or,
 * failing that, by the bandwidth the master playlist declares, when one level alone has it), so
 * the quality menu lists exactly the variants this device decodes that hls.js can play. Never by
 * picture size: a variant's is probed from its media, a level's is the playlist's label.
 * @module
 */

import type { PlayableVariant } from '#lib/streams/playable-stream.ts';

/** What the matching reads of an hls.js level. */
export interface LevelDescription {
	/** The level's media playlist URL (`Level.uri`). */
	readonly url: string;
	/** Its bandwidth, as the master playlist declares it (`Level.bitrate`). */
	readonly bitrate: number;
}

/** A quality of the menu: the variant, and the index of its hls.js level. */
export interface QualityOption {
	readonly variant: PlayableVariant;
	readonly level: number;
}

/** The index of `variant`'s level among `levels`, or `undefined` when hls.js has none for it. */
export function levelOf(
	levels: readonly LevelDescription[],
	variant: PlayableVariant
): number | undefined {
	const byUrl = levels.findIndex((level) => level.url === variant.url);
	if (byUrl >= 0) return byUrl;
	const byBandwidth = levels.flatMap((level, index) =>
		level.bitrate === variant.bandwidth ? [index] : []
	);
	return byBandwidth.length === 1 ? byBandwidth[0] : undefined;
}

/** The menu's qualities: the playable variants hls.js has a level for, best first. */
export function qualityOptions(
	levels: readonly LevelDescription[],
	variants: readonly PlayableVariant[]
): readonly QualityOption[] {
	return variants.flatMap((variant) => {
		const level = levelOf(levels, variant);
		return level === undefined ? [] : [{ variant, level }];
	});
}
