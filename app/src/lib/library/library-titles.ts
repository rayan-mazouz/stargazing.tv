/**
 * The library's titles as lists show them: the library keeps ids only, and the catalog gives
 * each title's name, artwork and facts (cached), and applies its rules, so a title the user's
 * content filters hide drops out of the lists. A list loads {@link LIBRARY_PAGE_SIZE} titles at a
 * time, as catalog lists do. For a series, "continue watching" also says which episode plays:
 * its place's, or the aired episode after it once it is watched, which needs its season.
 * Marking a whole series needs its episodes, a few seasons at a time.
 * @module
 */

import type { CatalogClient } from '#lib/catalog/catalog-client.ts';
import type { CatalogResult } from '#lib/catalog/catalog-error.ts';
import type { TitleKey, TmdbId } from '#lib/catalog/ids.ts';
import type { SeriesDetails } from '#lib/catalog/series-details.ts';
import { firstPage, type Page, type PageSource } from '#lib/catalog/list-cursor.ts';
import { titleSummaryOf } from '#lib/catalog/title-details.ts';
import type { TitleSummary } from '#lib/catalog/title-summary.ts';
import type { CatalogContext } from '#lib/catalog/tmdb-endpoint.ts';
import { loadEpisodeWatchItem } from '#lib/player/load-watch-item.ts';
import type { EpisodeReference } from '#lib/player/next-episode.ts';
import { failure, success } from '#lib/result.ts';
import type { StreamMedia } from '#lib/streams/stream-media.ts';
import { pickTitle, type ContinueWatchingPick } from './continue-watching.ts';
import { titleKey } from './watch-progress.ts';

/** How many of the library's titles a list loads at a time. */
export const LIBRARY_PAGE_SIZE = 20;

/** The catalog calls the library's lists make. */
export type LibraryCatalog = Pick<CatalogClient, 'movie' | 'series' | 'season'>;

/** `title`'s summary, or `undefined` when the catalog hides it (not found, or filtered out). */
export async function titleSummary(
	catalog: LibraryCatalog,
	title: TitleKey,
	context: CatalogContext
): Promise<CatalogResult<TitleSummary | undefined>> {
	const details =
		title.kind === 'movie'
			? await catalog.movie(title.id, context)
			: await catalog.series(title.id, context);
	if (details.ok) return success(titleSummaryOf(details.value));
	return details.error.kind === 'notFound' ? success(undefined) : details;
}

/**
 * The episode of `seriesId` that follows `after`, aired and shown, or `undefined` when there is
 * none (after the last aired episode, or when `after` itself is no longer shown).
 */
export async function episodeAfter(
	catalog: LibraryCatalog,
	seriesId: TmdbId,
	after: EpisodeReference,
	context: CatalogContext
): Promise<CatalogResult<EpisodeReference | undefined>> {
	const item = await loadEpisodeWatchItem(catalog, seriesId, after.season, after.episode, context);
	if (!item.ok) return item.error.kind === 'notFound' ? success(undefined) : item;
	const next = item.value.next;
	return success(
		next === undefined ? undefined : { season: next.seasonNumber, episode: next.episodeNumber }
	);
}

/** The episode a series' pick plays, or `undefined` when there is none to go on with. */
export async function pickedEpisode(
	catalog: LibraryCatalog,
	pick: ContinueWatchingPick,
	context: CatalogContext
): Promise<CatalogResult<EpisodeReference | undefined>> {
	switch (pick.kind) {
		case 'movie':
			return success(undefined);
		case 'episode':
			return success(pick.episode);
		case 'nextEpisode':
			return episodeAfter(catalog, pick.seriesId, pick.after, context);
		default: {
			const unknownPick: never = pick;
			return unknownPick;
		}
	}
}

/**
 * The pages of a list of `items`, each turned into a title by `resolve` (`undefined` drops it),
 * all of a page at once. A page fails when any of its titles fails for another reason than being
 * hidden, so trying again loads it whole.
 */
function libraryPages<Item>(
	items: readonly Item[],
	resolve: (item: Item, context: CatalogContext) => Promise<CatalogResult<TitleSummary | undefined>>
): PageSource<TitleSummary> {
	return async (page, context) => {
		const start = (page - 1) * LIBRARY_PAGE_SIZE;
		const results = await Promise.all(
			items.slice(start, start + LIBRARY_PAGE_SIZE).map((item) => resolve(item, context))
		);
		const titles: TitleSummary[] = [];
		for (const result of results) {
			if (!result.ok) return failure(result.error);
			if (result.value !== undefined) titles.push(result.value);
		}
		return success({
			items: titles,
			totalPages: Math.max(1, Math.ceil(items.length / LIBRARY_PAGE_SIZE))
		});
	};
}

/** Loads the first page of the titles `titles`, in their order. */
export function libraryTitles(
	catalog: LibraryCatalog,
	titles: readonly TitleKey[]
): (context: CatalogContext) => Promise<CatalogResult<Page<TitleSummary>>> {
	const source = libraryPages(titles, (title, context) => titleSummary(catalog, title, context));
	return (context) => firstPage(source, context);
}

/**
 * Loads the first page of "continue watching": the titles of `picks`, in their order, without a
 * series that has no episode to go on with. `episodes` receives, by title key, the episode each
 * series plays, before its title joins the list.
 */
export function continueWatchingTitles(
	catalog: LibraryCatalog,
	picks: readonly ContinueWatchingPick[],
	episodes: Map<string, EpisodeReference>
): (context: CatalogContext) => Promise<CatalogResult<Page<TitleSummary>>> {
	const source = libraryPages(picks, async (pick, context) => {
		const title = pickTitle(pick);
		const [summary, episode] = await Promise.all([
			titleSummary(catalog, title, context),
			pickedEpisode(catalog, pick, context)
		]);
		if (!summary.ok) return summary;
		if (!episode.ok) return episode;
		if (pick.kind !== 'movie' && episode.value === undefined) return success(undefined);
		if (episode.value !== undefined) episodes.set(titleKey(title), episode.value);
		return success(summary.value);
	});
	return (context) => firstPage(source, context);
}

/**
 * Whether `series` may have an aired episode after `after`, judged from its seasons' counts of
 * aired episodes alone (without loading the season): enough to name the Play button, while the
 * player's page finds the episode itself.
 */
export function mayHaveEpisodeAfter(series: SeriesDetails, after: EpisodeReference): boolean {
	const season = series.seasons.find((each) => each.seasonNumber === after.season);
	if (season !== undefined && after.episode < season.episodeCount) return true;
	return series.seasons.some((each) => each.seasonNumber > after.season);
}

/** How many seasons marking a whole series loads at once. */
export const SEASONS_LOADED_AT_ONCE = 4;

/**
 * Every aired episode of `series` the user sees (the specials when shown), to mark them all: its
 * seasons load {@link SEASONS_LOADED_AT_ONCE} at a time, so a long series never sends every
 * request at once, and none is sent once `context`'s signal aborts.
 */
export async function seriesEpisodes(
	catalog: Pick<LibraryCatalog, 'season'>,
	series: SeriesDetails,
	context: CatalogContext
): Promise<CatalogResult<readonly StreamMedia[]>> {
	const seasons =
		series.specials === undefined ? series.seasons : [...series.seasons, series.specials];
	const episodes: StreamMedia[] = [];
	for (let start = 0; start < seasons.length; start += SEASONS_LOADED_AT_ONCE) {
		if (context.signal.aborted) return failure({ kind: 'aborted' });
		const results = await Promise.all(
			seasons
				.slice(start, start + SEASONS_LOADED_AT_ONCE)
				.map((season) => catalog.season(series.id, season.seasonNumber, context))
		);
		for (const result of results) {
			// A season the catalog no longer shows has nothing to mark.
			if (!result.ok && result.error.kind === 'notFound') continue;
			if (!result.ok) return failure(result.error);
			for (const episode of result.value.episodes) {
				episodes.push({
					kind: 'episode',
					seriesId: series.id,
					season: episode.seasonNumber,
					episode: episode.episodeNumber
				});
			}
		}
	}
	return success(episodes);
}
