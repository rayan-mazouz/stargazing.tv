/**
 * A series' page: the schema of TMDB's `/tv/{id}` with everything the page needs appended
 * (content ratings, aggregate credits, videos, recommendations, keywords, logos), and its mapping
 * to {@link SeriesDetails}, which applies the rules for series and seasons: a
 * series is shown once its first episode has aired and if the content filters allow it, a season
 * shows when TMDB lists it (a season without a date shows, its episodes judged by their own
 * dates, since TMDB's season dates are unreliable), and the specials (season 0) come apart from
 * the numbered seasons, only when the "Show specials" setting is on. A room's series is shown
 * whole, whatever its dates, flags and the setting.
 * @module
 */

import * as v from 'valibot';
import { failure, success } from '#lib/result.ts';
import { airedDate } from './aired.ts';
import { isAnime, keywordSchema } from './anime.ts';
import type { CalendarDate } from './calendar-date.ts';
import type { CatalogResult } from './catalog-error.ts';
import { shownWhileBrowsing, type CatalogRules, type TitleAudience } from './content-rules.ts';
import { contentRatingsSchema, seriesContentRating } from './content-rating.ts';
import { personReferenceSchema, seriesCreditsSchema, type PersonReference } from './credits.ts';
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
import type { TitleDetailsBase } from './title-details.ts';
import { nameField, seriesItemSchema, seriesSummary, type TitleSummary } from './title-summary.ts';
import {
	countryCodeField,
	flagField,
	listOf,
	optionalCountField,
	optionalDateField,
	optionalImageField,
	optionalLanguageField,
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
	/** The air date of its first episode: today or earlier, except in a room's series. */
	readonly airDate?: CalendarDate | undefined;
	/**
	 * How many of its episodes have aired (in a room's series, are announced), counted as if they
	 * were numbered from 1: in the season of TMDB's latest episode, the number of its last aired
	 * one, so an aired episode 0 adds nothing to it.
	 */
	readonly episodeCount: number;
	/**
	 * Whether it shows to the user browsing on their own: it counts as aired (see
	 * `airedEpisodes`). Always, except in a room's series.
	 */
	readonly browsable: boolean;
}

/** Everything the page of a series shows. */
export interface SeriesDetails extends TitleDetailsBase {
	readonly kind: 'tv';
	/**
	 * Whether the series' page shows to the user browsing on their own, under the rules it loaded
	 * with (see `shownWhileBrowsing`): always, except for a room's series, which may be unaired or
	 * hidden by their content filters.
	 */
	readonly browsable: boolean;
	/** The air date of its first episode: today or earlier, except for a room's series. */
	readonly firstAirDate?: CalendarDate | undefined;
	/** The air date of its latest aired episode. */
	readonly lastAirDate?: CalendarDate | undefined;
	readonly status?: SeriesStatus | undefined;
	/** The usual runtime of an episode. */
	readonly episodeRuntimeMinutes?: number | undefined;
	readonly creators: readonly PersonReference[];
	/** The numbered seasons that have aired, in order. */
	readonly seasons: readonly SeasonSummary[];
	/** The season of specials (season 0), when one of its episodes has aired and they are shown. */
	readonly specials?: SeasonSummary | undefined;
}

/** The request for a series' page, with everything appended in one response. */
export function seriesDetailsRequest(id: TmdbId): TmdbRequest {
	return {
		path: `/tv/${String(id)}`,
		parameters: {
			append_to_response:
				'content_ratings,aggregate_credits,videos,recommendations,keywords,images',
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
	original_language: optionalLanguageField,
	origin_country: listOf(countryCodeField),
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
	softcore: flagField,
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
	keywords: v.fallback(v.optional(v.object({ results: listOf(keywordSchema) })), undefined),
	images: v.fallback(v.optional(imagesSchema), undefined)
});

/** A series' page as TMDB gives it, validated. */
export type SeriesResponse = v.InferOutput<typeof seriesDetailsSchema>;

type SeasonResponse = SeriesResponse['seasons'][number];

type LastEpisode = v.InferOutput<typeof lastEpisodeSchema>;

/** How far the season of TMDB's latest episode has aired. */
interface AiredEpisodes {
	/** The number of its last aired episode, 0 when none after an episode 0 has. */
	readonly lastNumber: number;
	/**
	 * Whether it counts as aired: false when its unaired latest is its episode 0 or 1, even after
	 * an aired episode 0 (see `airedEpisodes`).
	 */
	readonly hasAired: boolean;
}

/**
 * How far the season of TMDB's `latest` episode has aired by `today`. TMDB picks its latest
 * episode by its own date, which may be a day ahead of the user's: an episode after `today` caps
 * its season just before it, and leaves it unaired when it is its episode 0 or 1, since TMDB's
 * season dates are too unreliable to tell an aired episode 0 before it (such a season is hidden
 * only while TMDB lists that episode 1 as its latest and `today` hasn't reached its date).
 */
function airedEpisodes(latest: LastEpisode, today: CalendarDate): AiredEpisodes {
	const number = latest.episode_number;
	if (airedDate(latest.air_date, today) !== undefined)
		return { lastNumber: number, hasAired: true };
	return { lastNumber: Math.max(0, number - 1), hasAired: number > 1 };
}

/**
 * The season's summary (for a room's series (`forRoom`), every season). A season shows whenever
 * TMDB lists it: better to show a season before anything in it has aired than to hide one whose
 * episodes have, and TMDB's season dates are unreliable (One Piece's numbered seasons have
 * none). TMDB counts a season's announced episodes too, so the season of TMDB's `latest` episode
 * counts only up to its last aired one, and counts as unaired while none of its episodes has.
 */
function seasonSummary(
	season: SeasonResponse,
	latest: LastEpisode | undefined,
	today: CalendarDate,
	forRoom: boolean
): SeasonSummary | undefined {
	const aired =
		latest?.season_number === season.season_number ? airedEpisodes(latest, today) : undefined;
	// The season's `browsable` says what a user browsing on their own would see, a room's included:
	// the season of TMDB's latest episode counts as unaired while none of its episodes has.
	const browsable = aired?.hasAired !== false;
	if (!forRoom && !browsable) return undefined;
	const announced = season.episode_count ?? 0;
	return {
		seasonNumber: season.season_number,
		name: season.name,
		overview: season.overview,
		posterPath: season.poster_path,
		airDate: season.air_date,
		episodeCount:
			!forRoom && aired !== undefined ? Math.min(announced, aired.lastNumber) : announced,
		browsable
	};
}

/**
 * The series' page, or `notFound` when the content filters hide it or its
 * first episode hasn't aired; for a room, the whole series, whatever its dates and flags.
 */
export function seriesDetails(
	series: SeriesResponse,
	rules: CatalogRules,
	audience: TitleAudience
): CatalogResult<SeriesDetails> {
	const forRoom = audience === 'room';
	const day = forRoom ? undefined : rules.today;
	const browsable = shownWhileBrowsing(series.first_air_date, series, rules);
	if (!forRoom && !browsable) return failure({ kind: 'notFound' });
	const latestEpisode = series.last_episode_to_air ?? undefined;
	const lastAired =
		airedDate(latestEpisode?.air_date, rules.today) === undefined ? undefined : latestEpisode;
	const seasons = series.seasons
		.flatMap((season) => {
			const summary = seasonSummary(season, latestEpisode, rules.today, forRoom);
			return summary === undefined ? [] : [summary];
		})
		.sort((first, second) => first.seasonNumber - second.seasonNumber);
	const showSpecials = forRoom || rules.filters.showSpecials;
	const genreIds = series.genres.map((genre) => genre.id);
	return success({
		kind: 'tv',
		id: series.id,
		name: series.name,
		originalName: series.original_name === series.name ? undefined : series.original_name,
		originalLanguage: series.original_language,
		originCountries: series.origin_country,
		tagline: series.tagline,
		overview: series.overview,
		posterPath: series.poster_path,
		backdropPath: series.backdrop_path,
		logo: chooseLogo(series.images),
		firstAirDate: series.first_air_date,
		lastAirDate: day === undefined ? series.last_air_date : airedDate(series.last_air_date, day),
		status: series.status === undefined ? undefined : STATUSES.get(series.status),
		episodeRuntimeMinutes: series.episode_run_time[0] ?? lastAired?.runtime,
		genres: series.genres,
		contentRating: seriesContentRating(series.content_ratings),
		rating: ratingOf(series.vote_average, series.vote_count),
		creators: series.created_by,
		cast: series.aggregate_credits.cast,
		crew: series.aggregate_credits.crew,
		seasons: seasons.filter((season) => season.seasonNumber > 0),
		specials: showSpecials ? seasons.find((season) => season.seasonNumber === 0) : undefined,
		recommendations: (series.recommendations?.results ?? []).flatMap((item): TitleSummary[] => {
			const summary = seriesSummary(item, rules);
			return summary === undefined ? [] : [summary];
		}),
		trailer: chooseTrailer(series.videos),
		browsable,
		adult: series.adult,
		softcore: series.softcore,
		isAnime: isAnime(
			genreIds,
			(series.keywords?.results ?? []).map((keyword) => keyword.id)
		)
	});
}
