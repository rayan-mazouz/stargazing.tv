/**
 * The titles the home page's recommendations start from, from the library alone: the viewed
 * titles (watched, or in "continue watching") that weigh most, by how recently and how much the
 * user watched them, then the watchlist (see `docs/architecture/recommendations.md`). Also the
 * titles recommendations never offer: those already in the library.
 * @module
 */

import type { TitleKey } from '#lib/catalog/ids.ts';
import { pickTitle, type ContinueWatchingPick } from '#lib/library/continue-watching.ts';
import { compareTimestamps, type Timestamp } from '#lib/library/timestamp.ts';
import { titleKey, titleOf, type ProgressEntry } from '#lib/library/watch-progress.ts';

/**
 * The most titles recommendations start from: each costs a details request, so the cost of the
 * recommendations stays bounded however large the library grows.
 */
export const MAXIMUM_SOURCES = 50;

/**
 * The most viewed titles among the sources (the owner's decision: recommendations from much of
 * what the user watched, not only the latest): the watchlist then fills the places left, always at
 * least ten, since a title the user meant to watch says something about their taste too.
 */
export const MAXIMUM_VIEWING_SOURCES = 40;

/**
 * How much each title counts relative to the one before it, the most recent first: gently, so
 * older viewing still counts (the fortieth title about 45 % as much as the first, 0.98³⁹).
 */
export const RECENCY_DECAY = 0.98;

/**
 * How much a title the user only started (nothing of it watched) counts against one they watched
 * through: a few minutes of a title say less about their taste than all of it.
 */
export const STARTED_ENGAGEMENT = 0.5;

/** How many watched episodes make a series count fully: one or two may be a try. */
export const EPISODES_FOR_FULL_ENGAGEMENT = 4;

/**
 * How much a watchlist title counts against a viewed one of the same rank: a title the user only
 * meant to watch says less about their taste than one they watched.
 */
export const WATCHLIST_WEIGHT = 0.5;

/** A title recommendations start from. */
export interface RecommendationSource {
	readonly title: TitleKey;
	/** How much its recommendations count, at most 1. */
	readonly weight: number;
	/** Whether the user viewed it (watched or in "continue watching"), rather than listed it. */
	readonly viewed: boolean;
}

/** What the sources are drawn from: the library as its state class gives it. */
export interface SourceLibrary {
	/** Every progress entry. */
	readonly progress: readonly ProgressEntry[];
	/** What "continue watching" offers, the most recent first. */
	readonly continueWatching: readonly ContinueWatchingPick[];
	/** The watchlist's titles, the last added first. */
	readonly watchlist: readonly TitleKey[];
}

/**
 * The titles with something watched or in "continue watching", the most recently viewed first:
 * a title's moment is the latest of its watched entries' and its "continue watching" place's. On
 * a tie, "continue watching" comes first, in its order.
 */
export function recentlyViewed(
	progress: Iterable<ProgressEntry>,
	continueWatching: readonly ContinueWatchingPick[]
): readonly TitleKey[] {
	const latest = new Map<string, { readonly title: TitleKey; readonly at: Timestamp }>();
	const consider = (title: TitleKey, at: Timestamp): void => {
		const key = titleKey(title);
		const current = latest.get(key);
		if (current === undefined || compareTimestamps(at, current.at) > 0) {
			latest.set(key, { title, at });
		}
	};
	for (const pick of continueWatching) consider(pickTitle(pick), pick.entry.changedAt);
	for (const entry of progress) {
		if (entry.watched) consider(titleOf(entry.media), entry.changedAt);
	}
	return [...latest.values()]
		.toSorted((first, second) => compareTimestamps(second.at, first.at))
		.map((viewed) => viewed.title);
}

/** How many entries of each title (see `titleKey`) are watched. */
function watchedCounts(progress: readonly ProgressEntry[]): ReadonlyMap<string, number> {
	const counts = new Map<string, number>();
	for (const entry of progress) {
		if (!entry.watched) continue;
		const key = titleKey(titleOf(entry.media));
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	return counts;
}

/**
 * How much the user watched `title`, from {@link STARTED_ENGAGEMENT} (started, nothing watched)
 * to 1 (a watched movie, a series with {@link EPISODES_FOR_FULL_ENGAGEMENT} watched episodes or
 * more), in proportion between.
 */
export function engagement(title: TitleKey, watched: number): number {
	const full = title.kind === 'movie' ? 1 : EPISODES_FOR_FULL_ENGAGEMENT;
	return STARTED_ENGAGEMENT + (1 - STARTED_ENGAGEMENT) * Math.min(1, watched / full);
}

/**
 * The sources of `library`'s recommendations, the heaviest first: every viewed title weighs
 * {@link RECENCY_DECAY} to the power of its rank among them (see {@link recentlyViewed}) times its
 * {@link engagement}, and the {@link MAXIMUM_VIEWING_SOURCES} heaviest are taken (on a tie, the
 * most recent); then watchlist titles that aren't sources already, the last added first, weighing
 * {@link WATCHLIST_WEIGHT} times the decay to the power of their rank, up to
 * {@link MAXIMUM_SOURCES} in all. None for an empty library.
 */
export function recommendationSources(library: SourceLibrary): readonly RecommendationSource[] {
	const counts = watchedCounts(library.progress);
	const viewed = recentlyViewed(library.progress, library.continueWatching)
		.map((title, index) => ({
			title,
			weight: RECENCY_DECAY ** index * engagement(title, counts.get(titleKey(title)) ?? 0),
			viewed: true
		}))
		.toSorted((first, second) => second.weight - first.weight)
		.slice(0, MAXIMUM_VIEWING_SOURCES);
	const taken = new Set(viewed.map((source) => titleKey(source.title)));
	const listed = library.watchlist
		.filter((title) => !taken.has(titleKey(title)))
		.slice(0, MAXIMUM_SOURCES - viewed.length)
		.map((title, index) => ({
			title,
			weight: WATCHLIST_WEIGHT * RECENCY_DECAY ** index,
			viewed: false
		}));
	return [...viewed, ...listed];
}

/** The library's titles as `excludedTitles` reads them. */
export interface LibraryTitles {
	/** The titles with something watched. */
	readonly history: readonly TitleKey[];
	readonly continueWatching: readonly ContinueWatchingPick[];
	readonly watchlist: readonly TitleKey[];
}

/**
 * The keys (see `titleKey`) of the titles recommendations never offer: every title of the
 * history, "continue watching" and the watchlist, which hold every source too.
 */
export function excludedTitles(library: LibraryTitles): ReadonlySet<string> {
	return new Set([
		...library.history.map(titleKey),
		...library.continueWatching.map((pick) => titleKey(pickTitle(pick))),
		...library.watchlist.map(titleKey)
	]);
}
