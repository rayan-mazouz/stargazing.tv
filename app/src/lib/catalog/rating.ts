/**
 * A title's or an episode's TMDB rating: the average of its votes, out of 10, shown only once
 * someone has voted.
 * @module
 */

/** TMDB's users' rating. */
export interface Rating {
	/** The average vote, from 0 to 10. */
	readonly average: number;
	/** How many votes the average is of (at least 1). */
	readonly voteCount: number;
}

/**
 * The rating from TMDB's `vote_average` and `vote_count`, or `undefined` when nobody has voted
 * or the average is out of range.
 */
export function ratingOf(
	average: number | undefined,
	voteCount: number | undefined
): Rating | undefined {
	if (average === undefined || voteCount === undefined || voteCount < 1 || average > 10) {
		return undefined;
	}
	return { average, voteCount };
}
