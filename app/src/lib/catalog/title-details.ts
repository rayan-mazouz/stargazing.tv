/**
 * What the page of any title shows, movie or series: the fields {@link MovieDetails} and
 * {@link SeriesDetails} share, their union, {@link TitleDetails}, and its summary for lists.
 * @module
 */

import type { ContentFlags } from './content-rules.ts';
import type { CastCredit, CrewCredit } from './credits.ts';
import type { Genre } from './genres.ts';
import type { TmdbId } from './ids.ts';
import type { ImagePath } from './images.ts';
import type { Logo } from './logo.ts';
import type { MovieDetails } from './movie-details.ts';
import type { Rating } from './rating.ts';
import type { SeriesDetails } from './series-details.ts';
import type { TitleSummary } from './title-summary.ts';
import type { Trailer } from './trailer.ts';

/** The fields every title's page has, with what TMDB says about its content. */
export interface TitleDetailsBase extends ContentFlags {
	readonly id: TmdbId;
	/** The title in English, or its original title. */
	readonly name: string;
	/** The original title, when it differs from {@link name}. */
	readonly originalName?: string | undefined;
	/** The language of its original version, as an ISO 639-1 code (`ko`, `ja`). */
	readonly originalLanguage?: string | undefined;
	/** The countries it comes from (ISO 3166-1 codes), as TMDB lists them; empty when unknown. */
	readonly originCountries: readonly string[];
	readonly tagline?: string | undefined;
	readonly overview?: string | undefined;
	readonly posterPath?: ImagePath | undefined;
	readonly backdropPath?: ImagePath | undefined;
	/** The title's logo, in English or without text. */
	readonly logo?: Logo | undefined;
	readonly genres: readonly Genre[];
	/** The content rating in the United States, the one the app shows to everyone. */
	readonly contentRating?: string | undefined;
	readonly rating?: Rating | undefined;
	readonly cast: readonly CastCredit[];
	readonly crew: readonly CrewCredit[];
	/** TMDB's recommendations, aired titles only. */
	readonly recommendations: readonly TitleSummary[];
	readonly trailer?: Trailer | undefined;
	/** Whether the title is an anime (see `anime.ts`). */
	readonly isAnime: boolean;
}

/** A title's page: a movie's or a series'. */
export type TitleDetails = MovieDetails | SeriesDetails;

/**
 * `details` as lists show the title, or `undefined` without a release date (only a room's title
 * can lack one).
 */
export function titleSummaryOf(details: TitleDetails): TitleSummary | undefined {
	const releaseDate = details.kind === 'movie' ? details.releaseDate : details.firstAirDate;
	if (releaseDate === undefined) return undefined;
	return {
		kind: details.kind,
		id: details.id,
		name: details.name,
		overview: details.overview,
		posterPath: details.posterPath,
		backdropPath: details.backdropPath,
		releaseDate,
		rating: details.rating,
		genreIds: details.genres.map((genre) => genre.id),
		originalLanguage: details.originalLanguage
	};
}
