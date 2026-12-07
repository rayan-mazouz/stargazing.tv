/**
 * A season's episodes: the schema of TMDB's `/tv/{id}/season/{number}` and its mapping to
 * {@link Season}, which keeps only the episodes that have aired (an episode without an air date
 * is hidden). A season none of whose episodes has aired is `notFound`.
 * @module
 */

import * as v from 'valibot';
import { failure, success } from '#lib/result.ts';
import { airedDate } from './aired.ts';
import type { CalendarDate } from './calendar-date.ts';
import type { CatalogResult } from './catalog-error.ts';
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

/** An episode that has aired. */
export interface Episode {
	readonly seriesId: TmdbId;
	readonly seasonNumber: SeasonNumber;
	readonly episodeNumber: EpisodeNumber;
	readonly name: string;
	readonly overview?: string | undefined;
	readonly stillPath?: ImagePath | undefined;
	/** Always today or earlier. */
	readonly airDate: CalendarDate;
	readonly runtimeMinutes?: number | undefined;
	readonly rating?: Rating | undefined;
}

/** A season with its aired episodes. */
export interface Season {
	readonly seriesId: TmdbId;
	readonly seasonNumber: SeasonNumber;
	readonly name: string;
	readonly overview?: string | undefined;
	readonly posterPath?: ImagePath | undefined;
	/** The aired episodes, by number; never empty. */
	readonly episodes: readonly Episode[];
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

/** The season of the series `seriesId` on `today`, or `notFound` when none of its episodes has aired. */
export function season(
	response: SeasonResponse,
	seriesId: TmdbId,
	today: CalendarDate
): CatalogResult<Season> {
	const episodes = response.episodes
		.flatMap((episode): Episode[] => {
			const airDate = airedDate(episode.air_date, today);
			if (airDate === undefined) return [];
			return [
				{
					seriesId,
					seasonNumber: response.season_number,
					episodeNumber: episode.episode_number,
					name: episode.name,
					overview: episode.overview,
					stillPath: episode.still_path,
					airDate,
					runtimeMinutes: episode.runtime === 0 ? undefined : episode.runtime,
					rating: ratingOf(episode.vote_average, episode.vote_count)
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
		episodes
	});
}
