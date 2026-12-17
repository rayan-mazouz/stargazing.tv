/**
 * The next episode: when its card appears (at the credits, or 30 s before the end without skip
 * times), which episode it offers (the next aired one of the season, then the first of the next
 * season, specials excluded), and what happens at the credits: the "Skip credits automatically" setting plays it
 * at once, otherwise the card counts down when "Autoplay next episode" is on. In a room, the card
 * shows for everyone without a countdown, and nothing starts on its own.
 * @module
 */

import type { EpisodeNumber, SeasonNumber } from '#lib/catalog/ids.ts';
import { seconds, type Seconds } from '#lib/seconds.ts';
import type { SkipRange } from '#lib/streams/skip-times.ts';

/** How long before the end the card appears when the credits' start is unknown. */
export const NEXT_EPISODE_LEAD = 30;

/** How long the card counts down before it plays the next episode. */
export const NEXT_EPISODE_COUNTDOWN = 10;

/** An episode of a series, by its numbers. */
export interface EpisodeReference {
	readonly season: SeasonNumber;
	readonly episode: EpisodeNumber;
}

/** A season's episodes, as the next-episode rule needs them. */
export interface SeasonEpisodes {
	readonly seasonNumber: SeasonNumber;
	readonly episodes: readonly { readonly episodeNumber: EpisodeNumber; readonly aired: boolean }[];
}

/**
 * Where the card appears: where the last outro starts (the end credits), or
 * {@link NEXT_EPISODE_LEAD} before the end without one.
 */
export function nextEpisodeCardStart(duration: Seconds, outro: readonly SkipRange[]): Seconds {
	const credits = outro.at(-1);
	// The credits never start at the very beginning: an unknown part read as 0 is no part.
	if (credits !== undefined && credits.start > 0 && credits.start < duration) {
		return credits.start;
	}
	return seconds(Math.max(0, duration - NEXT_EPISODE_LEAD));
}

/** The first aired episode of `season` after `after` (any number before 0 for its first). */
function firstAiredAfter(season: SeasonEpisodes, after: number): EpisodeReference | undefined {
	const next = season.episodes
		.filter((entry) => entry.aired && entry.episodeNumber > after)
		.toSorted((first, second) => first.episodeNumber - second.episodeNumber)[0];
	return next === undefined
		? undefined
		: { season: season.seasonNumber, episode: next.episodeNumber };
}

/**
 * The episode after `current`: the next aired one of its season, otherwise the first aired one
 * of the next numbered season (specials, season 0, are never next after a numbered season). From
 * a special, the next special. `undefined` after the last aired episode.
 */
export function nextEpisode(
	current: EpisodeReference,
	seasons: readonly SeasonEpisodes[]
): EpisodeReference | undefined {
	const season = seasons.find((each) => each.seasonNumber === current.season);
	const inSeason = season === undefined ? undefined : firstAiredAfter(season, current.episode);
	if (inSeason !== undefined || current.season === 0) return inSeason;
	const later = seasons
		.filter((each) => each.seasonNumber > current.season)
		.toSorted((first, second) => first.seasonNumber - second.seasonNumber);
	for (const each of later) {
		const first = firstAiredAfter(each, -1);
		if (first !== undefined) return first;
	}
	return undefined;
}

/** What the next-episode behaviour depends on. */
export interface NextEpisodeRules {
	/** The "Skip credits automatically" setting. */
	readonly skipOutros: boolean;
	/** The "Autoplay next episode" setting. */
	readonly autoplay: boolean;
	/** Whether the player is in a watch-together room. */
	readonly inRoom: boolean;
}

/**
 * What happens once the card's moment comes: `playNext` at once ("Skip credits automatically", outside a room),
 * a `countdown` that plays it, or an `offer` only (a press plays it).
 */
export function nextEpisodeBehaviour(rules: NextEpisodeRules): 'playNext' | 'countdown' | 'offer' {
	if (rules.inRoom) return 'offer';
	if (rules.skipOutros) return 'playNext';
	return rules.autoplay ? 'countdown' : 'offer';
}
