/**
 * A movie's page: the schema of TMDB's `/movie/{id}` with everything the page needs appended
 * (release dates, credits, videos, recommendations, external ids, keywords, logos), and its
 * mapping to {@link MovieDetails}, which applies the rule for movies: TMDB's status is `Released`
 * and its primary release date (its earliest release anywhere) has come, the date lists judge it
 * by too. A movie that isn't released, or
 * that the content filters hide, is `notFound`, like a missing one; a room's movie is shown
 * whatever its date and flags.
 * @module
 */

import * as v from 'valibot';
import { failure, success } from '#lib/result.ts';
import { releasedDate } from './aired.ts';
import { isAnime, keywordSchema } from './anime.ts';
import type { CalendarDate } from './calendar-date.ts';
import type { CatalogResult } from './catalog-error.ts';
import { passesFilters, type CatalogRules, type TitleAudience } from './content-rules.ts';
import { movieContentRating, releaseDatesSchema } from './content-rating.ts';
import { movieCreditsSchema, type PersonReference } from './credits.ts';
import { externalIdsSchema, imdbLink } from './external-links.ts';
import { genreSchema } from './genres.ts';
import { tmdbIdSchema, type TmdbId } from './ids.ts';
import type { ImagePath } from './images.ts';
import { chooseLogo, imagesSchema } from './logo.ts';
import { ratingOf } from './rating.ts';
import { movieItemSchema, movieSummary, nameField, type TitleSummary } from './title-summary.ts';
import type { TitleDetailsBase } from './title-details.ts';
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

/** The collection (a saga, a series of films) a movie belongs to. */
export interface Collection {
	readonly id: TmdbId;
	readonly name: string;
	readonly posterPath?: ImagePath | undefined;
	readonly backdropPath?: ImagePath | undefined;
}

/** Everything the page of a movie shows. */
export interface MovieDetails extends TitleDetailsBase {
	readonly kind: 'movie';
	/**
	 * TMDB's primary release date: today or earlier, except for a room's movie, which may have none
	 * or a later one.
	 */
	readonly releaseDate?: CalendarDate | undefined;
	readonly runtimeMinutes?: number | undefined;
	readonly directors: readonly PersonReference[];
	readonly collection?: Collection | undefined;
}

/** The request for a movie's page, with everything appended in one response. */
export function movieDetailsRequest(id: TmdbId): TmdbRequest {
	return {
		path: `/movie/${String(id)}`,
		parameters: {
			append_to_response:
				'release_dates,credits,videos,recommendations,external_ids,keywords,images',
			include_image_language: 'en,null',
			include_video_language: 'en,null'
		}
	};
}

const collectionSchema = v.object({
	id: tmdbIdSchema,
	name: nameField,
	poster_path: optionalImageField,
	backdrop_path: optionalImageField
});

/** Validates TMDB's response to {@link movieDetailsRequest}. */
export const movieDetailsSchema = v.object({
	id: tmdbIdSchema,
	title: nameField,
	original_title: optionalTextField,
	tagline: optionalTextField,
	overview: optionalTextField,
	poster_path: optionalImageField,
	backdrop_path: optionalImageField,
	release_date: optionalDateField,
	status: optionalTextField,
	runtime: optionalCountField,
	vote_average: optionalCountField,
	vote_count: optionalCountField,
	adult: flagField,
	softcore: flagField,
	genres: listOf(genreSchema),
	belongs_to_collection: v.fallback(v.nullish(collectionSchema), undefined),
	release_dates: v.fallback(releaseDatesSchema, []),
	credits: v.fallback(movieCreditsSchema, { cast: [], crew: [], directors: [] }),
	videos: v.fallback(v.optional(videosSchema), undefined),
	recommendations: v.fallback(
		v.optional(v.object({ results: listOf(movieItemSchema) })),
		undefined
	),
	external_ids: v.fallback(v.optional(externalIdsSchema), undefined),
	keywords: v.fallback(v.optional(v.object({ keywords: listOf(keywordSchema) })), undefined),
	images: v.fallback(v.optional(imagesSchema), undefined)
});

/** A movie's page as TMDB gives it, validated. */
export type MovieResponse = v.InferOutput<typeof movieDetailsSchema>;

/**
 * The movie's page, or `notFound` when the content filters hide it or it isn't released (see
 * {@link releasedDate}); for a room, the page whatever its date and flags.
 */
export function movieDetails(
	movie: MovieResponse,
	rules: CatalogRules,
	audience: TitleAudience
): CatalogResult<MovieDetails> {
	const releaseDate =
		audience === 'room'
			? movie.release_date
			: releasedDate(movie.status, movie.release_date, rules.today);
	const shown =
		audience === 'room' || (releaseDate !== undefined && passesFilters(movie, rules.filters));
	if (!shown) return failure({ kind: 'notFound' });
	const genreIds = movie.genres.map((genre) => genre.id);
	const collection = movie.belongs_to_collection ?? undefined;
	return success({
		kind: 'movie',
		id: movie.id,
		name: movie.title,
		originalName: movie.original_title === movie.title ? undefined : movie.original_title,
		tagline: movie.tagline,
		overview: movie.overview,
		posterPath: movie.poster_path,
		backdropPath: movie.backdrop_path,
		logoPath: chooseLogo(movie.images),
		releaseDate,
		runtimeMinutes: movie.runtime === 0 ? undefined : movie.runtime,
		genres: movie.genres,
		contentRating: movieContentRating(movie.release_dates),
		rating: ratingOf(movie.vote_average, movie.vote_count),
		directors: movie.credits.directors,
		cast: movie.credits.cast,
		crew: movie.credits.crew,
		collection:
			collection === undefined
				? undefined
				: {
						id: collection.id,
						name: collection.name,
						posterPath: collection.poster_path,
						backdropPath: collection.backdrop_path
					},
		recommendations: (movie.recommendations?.results ?? []).flatMap((item): TitleSummary[] => {
			const summary = movieSummary(item, rules);
			return summary === undefined ? [] : [summary];
		}),
		imdbLink: imdbLink(movie.external_ids?.imdb_id, 'title'),
		trailer: chooseTrailer(movie.videos),
		isAnime: isAnime(
			genreIds,
			(movie.keywords?.keywords ?? []).map((keyword) => keyword.id)
		)
	});
}
