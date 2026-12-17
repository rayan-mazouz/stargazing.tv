/**
 * The titles the home page's recommendations list, from each source's recommendations (TMDB's,
 * in its order), genres and taste: the top picks of each kind, every source's recommendations
 * scored together and then interleaved across the user's tastes so no taste drowns the others,
 * and "Because you watched", one source's alone, the sources taken across tastes (see
 * `docs/architecture/recommendations.md`). All are deterministic: the same sources always give
 * the same lists.
 * @module
 */

import type { GenreId, TitleKind } from '#lib/catalog/ids.ts';
import type { TitleSummary } from '#lib/catalog/title-summary.ts';
import { titleKey } from '#lib/library/watch-progress.ts';

/**
 * How much the user's taste in genres can raise a candidate's score: a candidate entirely in the
 * user's favourite genre scores half again as much, so genres reorder close candidates without
 * outweighing what several sources agree on.
 */
export const GENRE_AFFINITY_WEIGHT = 0.5;

/**
 * The most titles each top picks list offers (the owner's decision: far more than a row's first
 * screen), shown a page at a time (`TOP_PICKS_PAGE_SIZE`).
 */
export const MAXIMUM_TOP_PICKS = 300;

/**
 * The fewest titles a "Because you watched" list needs to show: fewer, once the library's titles
 * are left out, make a row too thin to be worth its place.
 */
export const MINIMUM_BECAUSE_TITLES = 4;

/** What a title's taste is read from: its details. */
export interface TasteTraits {
	readonly kind: TitleKind;
	readonly isAnime: boolean;
	/** The language of its original version, when TMDB gives it. */
	readonly originalLanguage?: string | undefined;
	/** Its genres, in TMDB's order, its main genre first. */
	readonly genreIds: readonly GenreId[];
}

/** A source, loaded: what its recommendations count for. */
export interface LoadedSource {
	/** Its name, for the heading of its "Because you watched" list. */
	readonly name: string;
	/** How much its recommendations count (see `RecommendationSource`). */
	readonly weight: number;
	/** Whether the user viewed it, rather than listed it (see `RecommendationSource`). */
	readonly viewed: boolean;
	/** The kind of title it is, as {@link tasteOf} names it. */
	readonly taste: string;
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
	/** The taste of the source that gives it the most points: the taste it answers. */
	taste: string;
	/** The points that source gives it. */
	strongest: number;
}

/**
 * The kind of title `traits` describe, for telling the user's tastes apart: anime of a kind, or
 * a kind of title in one original language and main genre (Korean drama series, English horror
 * movies). Titles of the same taste share the key.
 */
export function tasteOf(traits: TasteTraits): string {
	if (traits.isAnime) return `${traits.kind}:anime`;
	const genre = traits.genreIds[0];
	return `${traits.kind}:${traits.originalLanguage ?? ''}:${genre === undefined ? '' : String(genre)}`;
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

/** How much each taste counts for the user: the sum of the weights of its sources. */
function tasteWeights(sources: readonly LoadedSource[]): ReadonlyMap<string, number> {
	const weights = new Map<string, number>();
	for (const source of sources) {
		weights.set(source.taste, (weights.get(source.taste) ?? 0) + source.weight);
	}
	return weights;
}

/**
 * The candidates of `kind` the sources recommend, except the `excluded` keys, scored: a source of
 * weight `w` adds `w × (1 − p / (n + 1))` to the title at index `p` of its `n` recommendations,
 * so its first counts fully and its last still counts, and several sources add up.
 */
function scoredCandidates(
	sources: readonly LoadedSource[],
	excluded: ReadonlySet<string>,
	kind: TitleKind
): readonly Candidate[] {
	const candidates = new Map<string, Candidate>();
	for (const source of sources) {
		const count = source.recommendations.length;
		source.recommendations.forEach((title, index) => {
			const key = titleKey(title);
			if (title.kind !== kind || excluded.has(key)) return;
			const points = source.weight * (1 - index / (count + 1));
			const candidate = candidates.get(key);
			if (candidate === undefined) {
				candidates.set(key, {
					title,
					order: candidates.size,
					score: points,
					taste: source.taste,
					strongest: points
				});
				return;
			}
			candidate.score += points;
			if (points > candidate.strongest) {
				candidate.strongest = points;
				candidate.taste = source.taste;
			}
		});
	}
	return [...candidates.values()];
}

/**
 * The titles of `ranked` (the best first) interleaved across tastes, at most `limit`: each place
 * goes to the taste with titles left whose weight divided by `2 × places it has + 1` is the
 * highest (Sainte-Laguë's apportionment), which takes its best title left; on a tie, the taste
 * whose next title ranks first. Every taste gets places in proportion to its weight, and a light
 * one gets its first place early instead of after every title of the heavy ones.
 */
function interleaved(
	ranked: readonly Candidate[],
	weights: ReadonlyMap<string, number>,
	limit: number
): readonly TitleSummary[] {
	const queues = new Map<string, { rank: number; title: TitleSummary }[]>();
	ranked.forEach((candidate, rank) => {
		const queue = queues.get(candidate.taste) ?? [];
		queue.push({ rank, title: candidate.title });
		queues.set(candidate.taste, queue);
	});
	const taken = new Map<string, number>();
	const picks: TitleSummary[] = [];
	while (picks.length < limit) {
		let best: { taste: string; quotient: number; rank: number; title: TitleSummary } | undefined;
		for (const [taste, queue] of queues) {
			const places = taken.get(taste) ?? 0;
			const next = queue[places];
			if (next === undefined) continue;
			const quotient = (weights.get(taste) ?? 0) / (2 * places + 1);
			if (
				best === undefined ||
				quotient > best.quotient ||
				(quotient === best.quotient && next.rank < best.rank)
			) {
				best = { taste, quotient, rank: next.rank, title: next.title };
			}
		}
		if (best === undefined) break;
		picks.push(best.title);
		taken.set(best.taste, (taken.get(best.taste) ?? 0) + 1);
	}
	return picks;
}

/**
 * The top picks of `kind`: every title of that kind the sources recommend, except the `excluded`
 * keys (see `titleKey`). Each is scored (see {@link scoredCandidates}), the score multiplied by
 * `1 + GENRE_AFFINITY_WEIGHT × affinity` (see {@link genreAffinity}), and ranked by score, then
 * rating, then the first one the sources list. The ranked titles are then interleaved across the
 * tastes they answer (see {@link interleaved}), each taste weighing the sum of its sources'
 * weights; at most {@link MAXIMUM_TOP_PICKS}.
 */
export function topPicks(
	sources: readonly LoadedSource[],
	excluded: ReadonlySet<string>,
	kind: TitleKind
): readonly TitleSummary[] {
	const profile = genreProfile(sources);
	const ranked = scoredCandidates(sources, excluded, kind)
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
		);
	return interleaved(ranked, tasteWeights(sources), MAXIMUM_TOP_PICKS);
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

/**
 * The sources of the "Because you watched" lists, in the order the lists show them: the viewed
 * sources with a list to show (see {@link becauseYouWatched}), the heaviest of each taste first
 * (the tastes in the order of their heaviest source), then the second heaviest of each, and so
 * on, so the first lists cover as many of the user's tastes as there are. On a tie of weight, the
 * first one given.
 */
export function becauseSources(
	sources: readonly LoadedSource[],
	excluded: ReadonlySet<string>
): readonly LoadedSource[] {
	const byTaste = new Map<string, LoadedSource[]>();
	const shown = sources
		.filter(
			(source) => source.viewed && becauseYouWatched(source.recommendations, excluded).length > 0
		)
		.toSorted((first, second) => second.weight - first.weight);
	for (const source of shown) {
		const group = byTaste.get(source.taste) ?? [];
		group.push(source);
		byTaste.set(source.taste, group);
	}
	const groups = [...byTaste.values()];
	const rounds = Math.max(0, ...groups.map((group) => group.length));
	return Array.from({ length: rounds }, (_, round) =>
		groups.flatMap((group) => group[round] ?? [])
	).flat();
}
