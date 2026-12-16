/**
 * The titles the home page's recommendations start from, from the library alone: the titles the
 * user viewed most recently (watched, or in "continue watching"), then a few of the watchlist,
 * each with a weight that falls with its distance from the most recent (see
 * `docs/architecture/recommendations.md`). Also the titles recommendations never offer: those
 * already in the library.
 * @module
 */

import type { TitleKey } from '#lib/catalog/ids.ts';
import { pickTitle, type ContinueWatchingPick } from '#lib/library/continue-watching.ts';
import { compareTimestamps, type Timestamp } from '#lib/library/timestamp.ts';
import { titleKey, titleOf, type ProgressEntry } from '#lib/library/watch-progress.ts';

/**
 * The most viewed titles recommendations start from: each costs a details request, and taste
 * shows in the last few titles more than in older ones.
 */
export const MAXIMUM_VIEWING_SOURCES = 6;

/** The most watchlist titles recommendations start from, after the viewed ones. */
export const MAXIMUM_WATCHLIST_SOURCES = 3;

/**
 * How much each source counts relative to the one before it in its group: the most recent counts
 * most, and the sixth still counts about half as much as the first (0.85⁵ ≈ 0.44).
 */
export const RECENCY_DECAY = 0.85;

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
	readonly progress: Iterable<ProgressEntry>;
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

/**
 * The sources of `library`'s recommendations: up to {@link MAXIMUM_VIEWING_SOURCES} recently
 * viewed titles, weighing {@link RECENCY_DECAY} to the power of their rank, then up to
 * {@link MAXIMUM_WATCHLIST_SOURCES} watchlist titles that aren't sources already, weighing
 * {@link WATCHLIST_WEIGHT} times that. None for an empty library.
 */
export function recommendationSources(library: SourceLibrary): readonly RecommendationSource[] {
	const viewed = recentlyViewed(library.progress, library.continueWatching)
		.slice(0, MAXIMUM_VIEWING_SOURCES)
		.map((title, index) => ({ title, weight: RECENCY_DECAY ** index, viewed: true }));
	const taken = new Set(viewed.map((source) => titleKey(source.title)));
	const listed = library.watchlist
		.filter((title) => !taken.has(titleKey(title)))
		.slice(0, MAXIMUM_WATCHLIST_SOURCES)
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
