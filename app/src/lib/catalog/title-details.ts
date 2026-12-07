/**
 * What the page of any title shows, movie or series: the fields {@link MovieDetails} and
 * {@link SeriesDetails} share, and their union, {@link TitleDetails}.
 * @module
 */

import type { CastCredit, CrewCredit } from './credits.ts';
import type { ExternalLink } from './external-links.ts';
import type { Genre } from './genres.ts';
import type { TmdbId } from './ids.ts';
import type { ImagePath } from './images.ts';
import type { MovieDetails } from './movie-details.ts';
import type { Rating } from './rating.ts';
import type { SeriesDetails } from './series-details.ts';
import type { TitleSummary } from './title-summary.ts';
import type { Trailer } from './trailer.ts';

/** The fields every title's page has. */
export interface TitleDetailsBase {
	readonly id: TmdbId;
	/** The title in English, or its original title. */
	readonly name: string;
	/** The original title, when it differs from {@link name}. */
	readonly originalName?: string | undefined;
	readonly tagline?: string | undefined;
	readonly overview?: string | undefined;
	readonly posterPath?: ImagePath | undefined;
	readonly backdropPath?: ImagePath | undefined;
	/** The title's logo, in English or without text. */
	readonly logoPath?: ImagePath | undefined;
	readonly genres: readonly Genre[];
	/** The content rating in the United States, the one the app shows to everyone. */
	readonly contentRating?: string | undefined;
	readonly rating?: Rating | undefined;
	readonly cast: readonly CastCredit[];
	readonly crew: readonly CrewCredit[];
	/** TMDB's recommendations, aired titles only. */
	readonly recommendations: readonly TitleSummary[];
	readonly imdbLink?: ExternalLink | undefined;
	readonly trailer?: Trailer | undefined;
	/** Whether the title is an anime (see `anime.ts`). */
	readonly isAnime: boolean;
}

/** A title's page: a movie's or a series'. */
export type TitleDetails = MovieDetails | SeriesDetails;
