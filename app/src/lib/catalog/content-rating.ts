/**
 * A title's content rating (`PG-13`, `TV-MA`, `12`) for the user's region: a movie's from its
 * releases there, a series' from its ratings there. When TMDB has none for the region, the
 * United States' rating is shown, the one TMDB fills most often.
 * @module
 */

import * as v from 'valibot';
import type { RegionalRelease } from './aired.ts';
import { DEFAULT_REGION, regionCodeSchema, type RegionCode } from './region.ts';
import { listOf, optionalTextField } from './tmdb-fields.ts';

/** Releases whose certification is preferred, when several in a region have one. */
const RELEASE_TYPE_PREFERENCE = [3, 2, 4, 5, 6, 1] as const;

function movieRating(releases: readonly RegionalRelease[], region: RegionCode): string | undefined {
	for (const type of RELEASE_TYPE_PREFERENCE) {
		const certified = releases.find(
			(release) =>
				release.region === region && release.type === type && release.certification !== undefined
		);
		if (certified !== undefined) return certified.certification;
	}
	return undefined;
}

/**
 * A movie's content rating in `region` (its theatrical release's first, then the other
 * releases'), else in the United States, else `undefined`.
 */
export function movieContentRating(
	releases: readonly RegionalRelease[],
	region: RegionCode
): string | undefined {
	return movieRating(releases, region) ?? movieRating(releases, DEFAULT_REGION);
}

const seriesRatingSchema = v.object({ iso_3166_1: regionCodeSchema, rating: optionalTextField });

/** Validates the `content_ratings` TMDB appends to a series. */
export const contentRatingsSchema = v.object({ results: listOf(seriesRatingSchema) });

/** A series' content ratings, as TMDB lists them, validated. */
export type ContentRatings = v.InferOutput<typeof contentRatingsSchema>;

/** A series' content rating in `region`, else in the United States, else `undefined`. */
export function seriesContentRating(
	ratings: ContentRatings | undefined,
	region: RegionCode
): string | undefined {
	const ratingIn = (wanted: RegionCode): string | undefined =>
		ratings?.results.find((rating) => rating.iso_3166_1 === wanted)?.rating;
	return ratingIn(region) ?? ratingIn(DEFAULT_REGION);
}
