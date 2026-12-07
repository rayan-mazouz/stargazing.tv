/**
 * What makes a title an anime: TMDB's Animation genre and its "anime" keyword together. Anime are
 * titles like any other; the rule only decides which titles the Anime section lists.
 * @module
 */

import * as v from 'valibot';
import { genreIdSchema, type GenreId } from './ids.ts';

/** TMDB's Animation genre, the same id for movies and series. */
export const ANIMATION_GENRE_ID: GenreId = v.parse(genreIdSchema, 16);

/** TMDB's "anime" keyword (`https://www.themoviedb.org/keyword/210024`). */
export const ANIME_KEYWORD_ID = 210024;

/** Validates a keyword TMDB tags a title with (only its id is used). */
export const keywordSchema = v.object({ id: v.pipe(v.number(), v.safeInteger()) });

/** Whether a title with these genres and keywords is an anime. */
export function isAnime(genreIds: readonly GenreId[], keywordIds: readonly number[]): boolean {
	return genreIds.includes(ANIMATION_GENRE_ID) && keywordIds.includes(ANIME_KEYWORD_ID);
}
