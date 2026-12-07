/**
 * A title's content rating (`PG-13`, `TV-MA`): the United States' rating, the one TMDB fills most
 * often, the same for every user (AGENTS.md, Data). A movie's comes from its releases there, a
 * series' from its ratings there.
 * @module
 */

import * as v from 'valibot';
import { listOf, optionalTextField } from './tmdb-fields.ts';

/** The country (ISO 3166-1) whose ratings the app shows. */
const RATING_COUNTRY = 'US';

/**
 * The kinds of release TMDB lists for a movie: a premiere (1, a festival or a one-night event),
 * a limited theatrical release (2), a theatrical release (3), a digital release (4), a physical
 * release (5), a TV broadcast (6).
 */
type ReleaseType = 1 | 2 | 3 | 4 | 5 | 6;

/** One of a movie's releases in the United States, with its certification when TMDB has one. */
export interface CertifiedRelease {
	readonly type: ReleaseType;
	readonly certification?: string | undefined;
}

/** Releases whose certification is preferred, when several have one. */
const RELEASE_TYPE_PREFERENCE: readonly ReleaseType[] = [3, 2, 4, 5, 6, 1];

const countryReleasesSchema = v.object({
	iso_3166_1: v.string(),
	release_dates: listOf(
		v.object({
			type: v.picklist([1, 2, 3, 4, 5, 6] satisfies ReleaseType[]),
			certification: optionalTextField
		})
	)
});

/**
 * Validates the `release_dates` TMDB appends to a movie, and keeps the releases in the United
 * States: the ones its content rating comes from.
 */
export const releaseDatesSchema = v.pipe(
	v.object({ results: listOf(countryReleasesSchema) }),
	v.transform(
		(releaseDates): readonly CertifiedRelease[] =>
			releaseDates.results.find((country) => country.iso_3166_1 === RATING_COUNTRY)
				?.release_dates ?? []
	)
);

/**
 * A movie's content rating, from its `releases` in the United States: the theatrical release's
 * certification first, then the other releases', else `undefined`.
 */
export function movieContentRating(releases: readonly CertifiedRelease[]): string | undefined {
	for (const type of RELEASE_TYPE_PREFERENCE) {
		const certified = releases.find(
			(release) => release.type === type && release.certification !== undefined
		);
		if (certified !== undefined) return certified.certification;
	}
	return undefined;
}

const seriesRatingSchema = v.object({ iso_3166_1: v.string(), rating: optionalTextField });

/** Validates the `content_ratings` TMDB appends to a series. */
export const contentRatingsSchema = v.object({ results: listOf(seriesRatingSchema) });

/** A series' content ratings, as TMDB lists them, validated. */
export type ContentRatings = v.InferOutput<typeof contentRatingsSchema>;

/** A series' content rating in the United States, else `undefined`. */
export function seriesContentRating(ratings: ContentRatings | undefined): string | undefined {
	return ratings?.results.find((rating) => rating.iso_3166_1 === RATING_COUNTRY)?.rating;
}
