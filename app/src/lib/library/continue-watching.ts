/**
 * What "continue watching" offers, and the history of watched titles, from the watch progress
 * alone (AGENTS.md, Library). Each title counts by its latest entry, the one changed last (among
 * a series' episodes changed at the same moment, as when a season is marked, the last episode):
 * a started movie resumes; a series resumes its latest episode when it is started, or goes on with
 * the episode after it once it is watched (the next aired one, which only the catalog knows, and
 * never from a special). A title the user removed from "continue watching" stays out of it until
 * its progress changes again. The most recent come first.
 * @module
 */

import type { TitleKey, TmdbId } from '#lib/catalog/ids.ts';
import type { EpisodeReference } from '#lib/player/next-episode.ts';
import { compareTimestamps } from './timestamp.ts';
import { isStarted, titleKey, titleOf, type ProgressEntry } from './watch-progress.ts';

/** The most titles "continue watching" offers. */
export const MAXIMUM_CONTINUE_WATCHING = 40;

/** A title "continue watching" offers, and what playing it plays. */
export type ContinueWatchingPick =
	/** A movie, resuming where it stopped. */
	| { readonly kind: 'movie'; readonly id: TmdbId; readonly entry: ProgressEntry }
	/** A series, resuming its started episode `episode`. */
	| {
			readonly kind: 'resumeEpisode';
			readonly seriesId: TmdbId;
			readonly episode: EpisodeReference;
			readonly entry: ProgressEntry;
	  }
	/** A series, going on with the aired episode after `after`, which is watched. */
	| {
			readonly kind: 'nextEpisode';
			readonly seriesId: TmdbId;
			readonly after: EpisodeReference;
			readonly entry: ProgressEntry;
	  };

/** Whether `first` counts as later than `second`, among the entries of one title. */
function isLater(first: ProgressEntry, second: ProgressEntry): boolean {
	const order = compareTimestamps(first.changedAt, second.changedAt);
	if (order !== 0) return order > 0;
	if (first.media.kind !== 'episode' || second.media.kind !== 'episode') return false;
	if (first.media.season !== second.media.season) return first.media.season > second.media.season;
	return first.media.episode > second.media.episode;
}

/** Each title's latest entry, by the title's key. */
export function latestByTitle(
	entries: Iterable<ProgressEntry>
): ReadonlyMap<string, ProgressEntry> {
	const latest = new Map<string, ProgressEntry>();
	for (const entry of entries) {
		const key = titleKey(titleOf(entry.media));
		const current = latest.get(key);
		if (current === undefined || isLater(entry, current)) latest.set(key, entry);
	}
	return latest;
}

/** What "continue watching" offers for a title whose latest entry is `latest`, if anything. */
export function pickOf(latest: ProgressEntry): ContinueWatchingPick | undefined {
	if (latest.removedFromContinueWatching) return undefined;
	const media = latest.media;
	if (media.kind === 'movie') {
		return isStarted(latest) ? { kind: 'movie', id: media.id, entry: latest } : undefined;
	}
	const episode = { season: media.season, episode: media.episode };
	if (isStarted(latest)) {
		return { kind: 'resumeEpisode', seriesId: media.seriesId, episode, entry: latest };
	}
	// After a special, no episode is next (see `nextEpisode`): the series has nothing to go on with.
	if (latest.watched && media.season !== 0) {
		return { kind: 'nextEpisode', seriesId: media.seriesId, after: episode, entry: latest };
	}
	return undefined;
}

/** The title a pick plays. */
export function pickTitle(pick: ContinueWatchingPick): TitleKey {
	return pick.kind === 'movie' ? { kind: 'movie', id: pick.id } : { kind: 'tv', id: pick.seriesId };
}

/** What "continue watching" offers, the most recent first, at most {@link MAXIMUM_CONTINUE_WATCHING}. */
export function continueWatching(
	latest: ReadonlyMap<string, ProgressEntry>
): readonly ContinueWatchingPick[] {
	return [...latest.values()]
		.toSorted((first, second) => compareTimestamps(second.changedAt, first.changedAt))
		.flatMap((entry) => {
			const pick = pickOf(entry);
			return pick === undefined ? [] : [pick];
		})
		.slice(0, MAXIMUM_CONTINUE_WATCHING);
}

/**
 * The titles with a watched movie or episode, the one watched most recently first (by the moment
 * its watched entry last changed).
 */
export function watchedTitles(entries: Iterable<ProgressEntry>): readonly TitleKey[] {
	const watched = [...entries].filter((entry) => entry.watched);
	return [...latestByTitle(watched).values()]
		.toSorted((first, second) => compareTimestamps(second.changedAt, first.changedAt))
		.map((entry) => titleOf(entry.media));
}
