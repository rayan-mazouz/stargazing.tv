/**
 * A concept the search understands: what a phrase of a query means for the titles it lists
 * ("k drama": Korean drama series; "scary": horror; "train": TMDB's "train" keyword). A query's
 * concepts add up to the topic of the titles it lists (see `query-reading`).
 * @module
 */

import type { TitleKind } from '#lib/catalog/ids.ts';
import type { ReleasePeriod, TopicGenre } from '#lib/catalog/topic-lists.ts';

/** What a concept narrows a topic to. Each part is optional; a concept has at least one. */
export interface Concept {
	/** Every one of these genres. */
	readonly genres?: readonly TopicGenre[] | undefined;
	/** Made in one of these countries (ISO 3166-1 codes). */
	readonly originCountries?: readonly string[] | undefined;
	/** Originally in one of these languages (ISO 639-1 codes). */
	readonly originalLanguages?: readonly string[] | undefined;
	/** Only anime. */
	readonly anime?: boolean | undefined;
	/** At least one of these TMDB keywords. */
	readonly keywords?: readonly number[] | undefined;
	/** Released in this period. */
	readonly released?: ReleasePeriod | undefined;
	/**
	 * The kind of title the concept names by itself ("k drama" names series, "bollywood"
	 * movies), which the query's own kind words and the search's scope override.
	 */
	readonly impliedKind?: TitleKind | undefined;
}

/** A concept and the phrases that name it, normalized (see `query-words`). */
export interface NamedConcept {
	readonly phrases: readonly string[];
	readonly concept: Concept;
}
