/**
 * A series' page: the schema of TMDB's `/tv/{id}` with everything the page needs appended
 * (content ratings, aggregate credits, videos, recommendations, external ids, keywords, logos),
 * and its mapping to {@link SeriesDetails}, which applies the rules for series and seasons: a
 * series is shown once its first episode has aired, a season once one of its episodes has; the
 * specials (season 0) come apart from the numbered seasons, for the page to show per the
 * "Show specials" setting.
 * @module
 */

import * as v from 'valibot';
import { failure, success } from '#lib/result.ts';
import { airedDate } from './aired.ts';
import { isAnime, keywordSchema } from './anime.ts';
import type { CalendarDate } from './calendar-date.ts';
import type { CatalogResult } from './catalog-error.ts';
import { contentRatingsSchema, seriesContentRating } from './content-rating.ts';
import { personReferenceSchema, seriesCreditsSchema, type PersonReference } from './credits.ts';
import { externalIdsSchema, imdbLink } from './external-links.ts';
import { genreSchema } from './genres.ts';
import {
	episodeNumberSchema,
	seasonNumberSchema,
	tmdbIdSchema,
	type SeasonNumber,
	type TmdbId
} from './ids.ts';
import type { ImagePath } from './images.ts';
import { chooseLogo, imagesSchema } from './logo.ts';
import { ratingOf } from './rating.ts';
import type { RegionCode } from './region.ts';
import type { TitleDetailsBase } from './title-details.ts';
import { nameField, seriesItemSchema, seriesSummary, type TitleSummary } from './title-summary.ts';
import {
	flagField,
	listOf,
	optionalCountField,
	optionalDateField,
	optionalImageField,
	optionalTextField
} from './tmdb-fields.ts';
import type { TmdbRequest } from './tmdb-request.ts';
import { chooseTrailer, videosSchema } from './trailer.ts';

/** Where a series stands. */
export type SeriesStatus = 'returning' | 'ended' | 'canceled';

/** A season as a series' page lists it. */
export interface SeasonSummary {
	readonly seasonNumber: SeasonNumber;
	readonly name: string;
	readonly overview?: string | undefined;
	readonly posterPath?: ImagePath | undefined;
	/** The air date of its first episode: always today or earlier. */
	readonly airDate: CalendarDate;
	/** How many of its episodes have aired, as far as the series' page tells. */
	readonly episodeCount: number;
}

/** Everything the page of a series shows. */
export interface SeriesDetails extends TitleDetailsBase {
	readonly kind: 'tv';
	/** The air date of its first episode: always today or earlier. */
	readonly firstAirDate: CalendarDate;
	/** The air date of its latest aired episode. */
	readonly lastAirDate?: CalendarDate | undefined;
	readonly status?: SeriesStatus | undefined;
	/** The usual runtime of an episode. */
	readonly episodeRuntimeMinutes?: number | undefined;
	readonly creators: readonly PersonReference[];
	/** The numbered seasons that have aired, in order. */
	readonly seasons: readonly SeasonSummary[];
	/** The season of specials (season 0), when one of its episodes has aired. */
	readonly specials?: SeasonSummary | undefined;
}

/** The request for a series' page, with everything appended in one response. */
export function seriesDetailsRequest(id: TmdbId): TmdbRequest {
	return {
		path: `/tv/${String(id)}`,
		parameters: {
			append_to_response:
				'content_ratings,aggregate_credits,videos,recommendations,external_ids,keywords,images',
			include_image_language: 'en,null',
			include_video_language: 'en,null'
		}
	};
}

/** TMDB's statuses we show; the others (`In Production`, `Planned`, `Pilot`) aren't shown. */
const STATUSES: ReadonlyMap<string, SeriesStatus> = new Map([
	['Returning Series', 'returning'],
	['Ended', 'ended'],
	['Canceled', 'canceled']
]);

const seasonSchema = v.object({
	season_number: seasonNumberSchema,
	name: nameField,
	overview: optionalTextField,
	poster_path: optionalImageField,
	air_date: optionalDateField,
	episode_count: optionalCountField
});

const lastEpisodeSchema = v.object({
	season_number: seasonNumberSchema,
	episode_number: episodeNumberSchema,
	air_date: optionalDateField,
	runtime: optionalCountField
});

/** Validates TMDB's response to {@link seriesDetailsRequest}. */
export const seriesDetailsSchema = v.object({
	id: tmdbIdSchema,
	name: nameField,
	original_name: optionalTextField,
	tagline: optionalTextField,
	overview: optionalTextField,
	poster_path: optionalImageField,
	backdrop_path: optionalImageField,
	first_air_date: optionalDateField,
	last_air_date: optionalDateField,
	status: optionalTextField,
	episode_run_time: listOf(v.pipe(v.number(), v.minValue(1))),
	vote_average: optionalCountField,
	vote_count: optionalCountField,
	adult: flagField,
	genres: listOf(genreSchema),
	created_by: listOf(personReferenceSchema),
	seasons: listOf(seasonSchema),
	last_episode_to_air: v.fallback(v.nullish(lastEpisodeSchema), undefined),
	content_ratings: v.fallback(v.optional(contentRatingsSchema), undefined),
	aggregate_credits: v.fallback(seriesCreditsSchema, { cast: [], crew: [] }),
	videos: v.fallback(v.optional(videosSchema), undefined),
	recommendations: v.fallback(
		v.optional(v.object({ results: listOf(seriesItemSchema) })),
		undefined
	),
	external_ids: v.fallback(v.optional(externalIdsSchema), undefined),
	keywords: v.fallback(v.optional(v.object({ results: listOf(keywordSchema) })), undefined),
	images: v.fallback(v.optional(imagesSchema), undefined)
});

/** A series' page as TMDB gives it, validated. */
export type SeriesResponse = v.InferOutput<typeof seriesDetailsSchema>;

type SeasonResponse = SeriesResponse['seasons'][number];

type LastEpisode = v.InferOutput<typeof lastEpisodeSchema>;

/**
 * The season's summary, or `undefined` when it hasn't aired by `today`. TMDB counts a season's
 * announced episodes too, so the season of the latest aired episode counts only up to it.
 */
function seasonSummary(
	season: SeasonResponse,
	lastAired: LastEpisode | undefined,
	today: CalendarDate
): SeasonSummary | undefined {
	const airDate = airedDate(season.air_date, today);
	if (airDate === undefined) return undefined;
	const announced = season.episode_count ?? 0;
	const episodeCount =
		lastAired?.season_number === season.season_number
			? Math.min(announced, lastAired.episode_number)
			: announced;
	return {
		seasonNumber: season.season_number,
		name: season.name,
		overview: season.overview,
		posterPath: season.poster_path,
		airDate,
		episodeCount
	};
}

/**
 * The series' page on `today` for a user in `region`, or `notFound` when the series is an adult
 * title or its first episode hasn't aired.
 */
export function seriesDetails(
	series: SeriesResponse,
	region: RegionCode,
	today: CalendarDate
): CatalogResult<SeriesDetails> {
	const firstAirDate = airedDate(series.first_air_date, today);
	if (series.adult || firstAirDate === undefined) return failure({ kind: 'notFound' });
	const latestEpisode = series.last_episode_to_air ?? undefined;
	const lastAired =
		airedDate(latestEpisode?.air_date, today) === undefined ? undefined : latestEpisode;
	const seasons = series.seasons
		.flatMap((season) => {
			const summary = seasonSummary(season, lastAired, today);
			return summary === undefined ? [] : [summary];
		})
		.sort((first, second) => first.seasonNumber - second.seasonNumber);
	const genreIds = series.genres.map((genre) => genre.id);
	return success({
		kind: 'tv',
		id: series.id,
		name: series.name,
		originalName: series.original_name === series.name ? undefined : series.original_name,
		tagline: series.tagline,
		overview: series.overview,
		posterPath: series.poster_path,
		backdropPath: series.backdrop_path,
		logoPath: chooseLogo(series.images),
		firstAirDate,
		lastAirDate: airedDate(series.last_air_date, today),
		status: series.status === undefined ? undefined : STATUSES.get(series.status),
		episodeRuntimeMinutes: series.episode_run_time[0] ?? lastAired?.runtime,
		genres: series.genres,
		contentRating: seriesContentRating(series.content_ratings, region),
		rating: ratingOf(series.vote_average, series.vote_count),
		creators: series.created_by,
		cast: series.aggregate_credits.cast,
		crew: series.aggregate_credits.crew,
		seasons: seasons.filter((season) => season.seasonNumber > 0),
		specials: seasons.find((season) => season.seasonNumber === 0),
		recommendations: (series.recommendations?.results ?? []).flatMap((item): TitleSummary[] => {
			const summary = seriesSummary(item, today);
			return summary === undefined ? [] : [summary];
		}),
		imdbLink: imdbLink(series.external_ids?.imdb_id, 'title'),
		trailer: chooseTrailer(series.videos),
		isAnime: isAnime(
			genreIds,
			(series.keywords?.results ?? []).map((keyword) => keyword.id)
		)
	});
}
