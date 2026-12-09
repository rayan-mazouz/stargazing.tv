/**
 * What "continue watching" offers, and the history of watched titles, from the watch progress
 * alone (AGENTS.md, Library). Each title has a place: the entry playback saved last, or for a
 * title never played, the watched or started entry changed last (among a series' episodes marked at the same
 * moment, as when a season is marked, the last episode). Marking other episodes by hand never
 * moves a series' place; marking its place watched moves it on. A started movie resumes; a series
 * resumes its place's episode (or plays it, marked unwatched), or goes on with the episode after
 * it once it is watched (the next aired one, which only the catalog knows, and never from a
 * special). A title the user removed from "continue watching" only leaves the row, until it plays
 * again: playing it still goes on from its place. The most recent come first.
 * @module
 */

import type { TitleKey, TmdbId } from '#lib/catalog/ids.ts';
import type { EpisodeReference } from '#lib/player/next-episode.ts';
import { compareTimestamps } from './timestamp.ts';
import { isStarted, titleKey, titleOf, type ProgressEntry } from './watch-progress.ts';

/** The most titles "continue watching" offers. */
export const MAXIMUM_CONTINUE_WATCHING = 40;

/** What playing a title goes on with, from its place. */
export type ContinueWatchingPick =
	/** A movie, resuming where it stopped. */
	| { readonly kind: 'movie'; readonly id: TmdbId; readonly entry: ProgressEntry }
	/** A series, playing `episode`: resuming it when it is started. */
	| {
			readonly kind: 'episode';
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

/** Whether `first` counts as changed later than `second`, among the entries of one title. */
function isLater(first: ProgressEntry, second: ProgressEntry): boolean {
	const order = compareTimestamps(first.changedAt, second.changedAt);
	if (order !== 0) return order > 0;
	if (first.media.kind !== 'episode' || second.media.kind !== 'episode') return false;
	if (first.media.season !== second.media.season) return first.media.season > second.media.season;
	return first.media.episode > second.media.episode;
}

/** Whether `first` counts as played later than `second`, among the played entries of one title. */
function isPlayedLater(first: ProgressEntry, second: ProgressEntry): boolean {
	if (first.playedAt === undefined || second.playedAt === undefined) return isLater(first, second);
	const order = compareTimestamps(first.playedAt, second.playedAt);
	return order === 0 ? isLater(first, second) : order > 0;
}

/** Each title's place, by the title's key. */
export function placesByTitle(
	entries: Iterable<ProgressEntry>
): ReadonlyMap<string, ProgressEntry> {
	const played = new Map<string, ProgressEntry>();
	const places = new Map<string, ProgressEntry>();
	for (const entry of entries) {
		const key = titleKey(titleOf(entry.media));
		if (entry.playedAt !== undefined) {
			const current = played.get(key);
			if (current === undefined || isPlayedLater(entry, current)) {
				played.set(key, entry);
			}
			continue;
		}
		const current = places.get(key);
		const holdsPlace = entry.watched || isStarted(entry);
		if (holdsPlace && (current === undefined || isLater(entry, current))) {
			places.set(key, entry);
		}
	}
	for (const [key, entry] of played) places.set(key, entry);
	return places;
}

/** What playing a title whose place is `place` goes on with, if anything. */
export function pickOf(place: ProgressEntry): ContinueWatchingPick | undefined {
	const media = place.media;
	if (media.kind === 'movie') {
		return isStarted(place) ? { kind: 'movie', id: media.id, entry: place } : undefined;
	}
	const episode = { season: media.season, episode: media.episode };
	if (isStarted(place) || !place.watched) {
		return { kind: 'episode', seriesId: media.seriesId, episode, entry: place };
	}
	// After a special, no episode is next (see `nextEpisode`): the series has nothing to go on with.
	if (media.season === 0) return undefined;
	return { kind: 'nextEpisode', seriesId: media.seriesId, after: episode, entry: place };
}

/** The title a pick plays. */
export function pickTitle(pick: ContinueWatchingPick): TitleKey {
	return pick.kind === 'movie' ? { kind: 'movie', id: pick.id } : { kind: 'tv', id: pick.seriesId };
}

/**
 * What "continue watching" offers, from each title's place, the most recent first, at most
 * {@link MAXIMUM_CONTINUE_WATCHING}; without the titles removed from it.
 */
export function continueWatching(
	places: ReadonlyMap<string, ProgressEntry>
): readonly ContinueWatchingPick[] {
	return [...places.values()]
		.filter((place) => !place.removedFromContinueWatching)
		.toSorted((first, second) => compareTimestamps(second.changedAt, first.changedAt))
		.flatMap((place) => {
			const pick = pickOf(place);
			return pick === undefined ? [] : [pick];
		})
		.slice(0, MAXIMUM_CONTINUE_WATCHING);
}

/**
 * The titles with a watched movie or episode, the one watched most recently first (by the moment
 * its watched entry last changed).
 */
export function watchedTitles(entries: Iterable<ProgressEntry>): readonly TitleKey[] {
	const latest = new Map<string, ProgressEntry>();
	for (const entry of entries) {
		if (!entry.watched) continue;
		const key = titleKey(titleOf(entry.media));
		const current = latest.get(key);
		if (current === undefined || compareTimestamps(entry.changedAt, current.changedAt) > 0) {
			latest.set(key, entry);
		}
	}
	return [...latest.values()]
		.toSorted((first, second) => compareTimestamps(second.changedAt, first.changedAt))
		.map((entry) => titleOf(entry.media));
}
