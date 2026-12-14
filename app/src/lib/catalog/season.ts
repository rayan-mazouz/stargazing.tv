/**
 * A season's episodes: the schema of TMDB's `/tv/{id}/season/{number}` and its mapping to
 * {@link Season}, which keeps only the episodes that have aired (an episode without an air date
 * is hidden). A season none of whose episodes has aired is `notFound`, and so are the specials
 * (season 0) while the "Show specials" setting is off. A room's season keeps every episode.
 * @module
 */

import * as v from 'valibot';
import { failure, success } from '#lib/result.ts';
import { airedDate } from './aired.ts';
import type { CalendarDate } from './calendar-date.ts';
import type { CatalogResult } from './catalog-error.ts';
import type { CatalogRules, TitleAudience } from './content-rules.ts';
import {
	episodeNumberSchema,
	seasonNumberSchema,
	type EpisodeNumber,
	type SeasonNumber,
	type TmdbId
} from './ids.ts';
import type { ImagePath } from './images.ts';
import { ratingOf, type Rating } from './rating.ts';
import { nameField } from './title-summary.ts';
import {
	listOf,
	optionalCountField,
	optionalDateField,
	optionalImageField,
	optionalTextField
} from './tmdb-fields.ts';
import type { TmdbRequest } from './tmdb-request.ts';

/** An episode that has aired (in a room's season, any episode). */
export interface Episode {
	readonly seriesId: TmdbId;
	readonly seasonNumber: SeasonNumber;
	readonly episodeNumber: EpisodeNumber;
	readonly name: string;
	readonly overview?: string | undefined;
	readonly stillPath?: ImagePath | undefined;
	/** Today or earlier, except in a room's season, which may have none or a later one. */
	readonly airDate?: CalendarDate | undefined;
	readonly runtimeMinutes?: number | undefined;
	readonly rating?: Rating | undefined;
	/** Whether it has aired, by the day it loaded. Always, except in a room's season. */
	readonly aired: boolean;
	/**
	 * Whether it shows to the user browsing on their own: it has aired, and its season shows (the
	 * specials only while "Show specials" is on). Always, except in a room's season.
	 */
	readonly browsable: boolean;
}

/** A season with its aired episodes. */
export interface Season {
	readonly seriesId: TmdbId;
	readonly seasonNumber: SeasonNumber;
	readonly name: string;
	readonly overview?: string | undefined;
	readonly posterPath?: ImagePath | undefined;
	/** The aired episodes (in a room's season, every episode), by number; never empty. */
	readonly episodes: readonly Episode[];
	/**
	 * The number TMDB gives the season's first episode (episode 0 left out), from its full list,
	 * the episodes hidden here included: an episode's place is counted from it (`episodePlace`).
	 * Usually 1; One Piece's season 15 starts at 581.
	 */
	readonly firstEpisodeNumber: EpisodeNumber | undefined;
}

/**
 * Whether an episode of season `seasonNumber` that aired on `airDate` shows to the user browsing
 * on their own under `rules`: it has aired, and its season shows (the specials only while "Show
 * specials" is on).
 */
export function episodeBrowsable(
	episode: Pick<Episode, 'seasonNumber' | 'airDate'>,
	rules: CatalogRules
): boolean {
	const seasonShown = episode.seasonNumber !== 0 || rules.filters.showSpecials;
	return seasonShown && airedDate(episode.airDate, rules.today) !== undefined;
}

/** The request for a season's episodes. */
export function seasonRequest(seriesId: TmdbId, seasonNumber: SeasonNumber): TmdbRequest {
	return { path: `/tv/${String(seriesId)}/season/${String(seasonNumber)}` };
}

const episodeSchema = v.object({
	episode_number: episodeNumberSchema,
	name: nameField,
	overview: optionalTextField,
	still_path: optionalImageField,
	air_date: optionalDateField,
	runtime: optionalCountField,
	vote_average: optionalCountField,
	vote_count: optionalCountField
});

/** Validates TMDB's response to {@link seasonRequest}. */
export const seasonSchema = v.object({
	season_number: seasonNumberSchema,
	name: nameField,
	overview: optionalTextField,
	poster_path: optionalImageField,
	episodes: listOf(episodeSchema)
});

/** A season as TMDB gives it, validated. */
export type SeasonResponse = v.InferOutput<typeof seasonSchema>;

/**
 * The season of the series `seriesId` under `rules`, or `notFound` when none of its episodes has
 * aired or it holds the specials and they are hidden; for a room, the season with every episode.
 */
export function season(
	response: SeasonResponse,
	seriesId: TmdbId,
	rules: CatalogRules,
	audience: TitleAudience
): CatalogResult<Season> {
	const forRoom = audience === 'room';
	const seasonShown = response.season_number !== 0 || rules.filters.showSpecials;
	if (!forRoom && !seasonShown) return failure({ kind: 'notFound' });
	const episodes = response.episodes
		.flatMap((episode): Episode[] => {
			const browsable = episodeBrowsable(
				{ seasonNumber: response.season_number, airDate: episode.air_date },
				rules
			);
			if (!forRoom && !browsable) return [];
			return [
				{
					seriesId,
					seasonNumber: response.season_number,
					episodeNumber: episode.episode_number,
					name: episode.name,
					overview: episode.overview,
					stillPath: episode.still_path,
					airDate: episode.air_date,
					runtimeMinutes: episode.runtime === 0 ? undefined : episode.runtime,
					rating: ratingOf(episode.vote_average, episode.vote_count),
					aired: airedDate(episode.air_date, rules.today) !== undefined,
					browsable
				}
			];
		})
		.sort((first, second) => first.episodeNumber - second.episodeNumber);
	if (episodes.length === 0) return failure({ kind: 'notFound' });
	return success({
		seriesId,
		seasonNumber: response.season_number,
		name: response.name,
		overview: response.overview,
		posterPath: response.poster_path,
		episodes,
		firstEpisodeNumber: response.episodes
			.map(({ episode_number: number }) => number)
			.filter((number) => number >= 1)
			.reduce<EpisodeNumber | undefined>(
				(first, number) => (first === undefined || number < first ? number : first),
				undefined
			)
	});
}
