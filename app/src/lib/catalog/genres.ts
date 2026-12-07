/**
 * TMDB's genres: the schema of its genre lists and of the genres a title carries. Movies and
 * series have separate lists.
 * @module
 */

import * as v from 'valibot';
import { genreIdSchema, type GenreId } from './ids.ts';
import { nameField } from './title-summary.ts';
import { listOf } from './tmdb-fields.ts';

/** A genre, with its name in English. */
export interface Genre {
	readonly id: GenreId;
	readonly name: string;
}

/** Validates one genre. */
export const genreSchema = v.object({ id: genreIdSchema, name: nameField });

/** Validates a genre list (`/genre/movie/list`, `/genre/tv/list`). */
export const genreListSchema = v.object({ genres: listOf(genreSchema) });
