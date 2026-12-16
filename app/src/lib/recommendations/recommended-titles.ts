/**
 * The titles the home page's recommendations list, from each source's recommendations (TMDB's,
 * in its order) and genres: "Top picks for you", every source's recommendations scored together,
 * and "Because you watched", one source's alone (see `docs/architecture/recommendations.md`).
 * Both are deterministic: the same sources always give the same list.
 * @module
 */

import type { GenreId } from '#lib/catalog/ids.ts';
import type { TitleSummary } from '#lib/catalog/title-summary.ts';
import { titleKey } from '#lib/library/watch-progress.ts';

/**
 * How much the user's taste in genres can raise a candidate's score: a candidate entirely in the
 * user's favourite genre scores half again as much, so genres reorder close candidates without
 * outweighing what several sources agree on.
 */
export const GENRE_AFFINITY_WEIGHT = 0.5;

/** The most titles "Top picks for you" offers: a page of TMDB's recommendations, about twice. */
export const MAXIMUM_TOP_PICKS = 40;

/**
 * The fewest titles a "Because you watched" list needs to show: fewer, once the library's titles
 * are left out, make a row too thin to be worth its place.
 */
export const MINIMUM_BECAUSE_TITLES = 4;

/** A source, loaded: what its recommendations count for. */
export interface LoadedSource {
	/** How much its recommendations count (see `RecommendationSource`). */
	readonly weight: number;
	/** Its own genres. */
	readonly genreIds: readonly GenreId[];
	/** TMDB's recommendations for it, in TMDB's order. */
	readonly recommendations: readonly TitleSummary[];
}

/** A candidate, as scoring sees it. */
interface Candidate {
	readonly title: TitleSummary;
	/** Its place among the candidates as the sources list them, for ties. */
	readonly order: number;
	score: number;
}

/** How much each genre counts for the user: the sum of the weights of the sources in it. */
function genreProfile(sources: readonly LoadedSource[]): ReadonlyMap<GenreId, number> {
	const profile = new Map<GenreId, number>();
	for (const source of sources) {
		for (const genre of source.genreIds) {
			profile.set(genre, (profile.get(genre) ?? 0) + source.weight);
		}
	}
	return profile;
}

/**
 * How close `genres` are to the user's: the mean, over `genres`, of each one's share of the
 * profile's highest; 0 without genres, or with an empty profile.
 */
function genreAffinity(genres: readonly GenreId[], profile: ReadonlyMap<GenreId, number>): number {
	const highest = Math.max(0, ...profile.values());
	if (genres.length === 0 || highest === 0) return 0;
	const total = genres.reduce((sum, genre) => sum + (profile.get(genre) ?? 0) / highest, 0);
	return total / genres.length;
}

/**
 * "Top picks for you": every title the sources recommend, except the `excluded` keys (see
 * `titleKey`). A source of weight `w` adds `w × (1 − p / (n + 1))` to the title at index `p` of
 * its `n` recommendations, so its first counts fully and its last still counts; the sum is then
 * multiplied by `1 + GENRE_AFFINITY_WEIGHT × affinity` (see {@link genreAffinity}). The highest
 * score first, then the highest rating, then the first one the sources list; at most
 * {@link MAXIMUM_TOP_PICKS}.
 */
export function topPicks(
	sources: readonly LoadedSource[],
	excluded: ReadonlySet<string>
): readonly TitleSummary[] {
	const candidates = new Map<string, Candidate>();
	for (const source of sources) {
		const count = source.recommendations.length;
		source.recommendations.forEach((title, index) => {
			const key = titleKey(title);
			if (excluded.has(key)) return;
			const points = source.weight * (1 - index / (count + 1));
			const candidate = candidates.get(key);
			if (candidate === undefined) {
				candidates.set(key, { title, order: candidates.size, score: points });
			} else {
				candidate.score += points;
			}
		});
	}
	const profile = genreProfile(sources);
	return [...candidates.values()]
		.map((candidate) => ({
			...candidate,
			score:
				candidate.score *
				(1 + GENRE_AFFINITY_WEIGHT * genreAffinity(candidate.title.genreIds, profile))
		}))
		.toSorted(
			(first, second) =>
				second.score - first.score ||
				(second.title.rating?.average ?? 0) - (first.title.rating?.average ?? 0) ||
				first.order - second.order
		)
		.slice(0, MAXIMUM_TOP_PICKS)
		.map((candidate) => candidate.title);
}

/**
 * "Because you watched" a source: its `recommendations` in TMDB's order, except the `excluded`
 * keys; none when fewer than {@link MINIMUM_BECAUSE_TITLES} remain.
 */
export function becauseYouWatched(
	recommendations: readonly TitleSummary[],
	excluded: ReadonlySet<string>
): readonly TitleSummary[] {
	const titles = recommendations.filter((title) => !excluded.has(titleKey(title)));
	return titles.length < MINIMUM_BECAUSE_TITLES ? [] : titles;
}
