/**
 * The library's titles as lists show them: the library keeps ids only, and the catalog gives
 * each title's name, artwork and facts (cached), and applies its rules, so a title the user's
 * content filters hide drops out of the lists. A list loads {@link LIBRARY_PAGE_SIZE} titles at a
 * time, as catalog lists do. For a series, "continue watching" also says which episode plays:
 * its place's, judged from the series alone, or the aired episode after it once it is watched (or
 * when the user can't open its place's on their own, as after a room), which needs its season.
 * Marking a whole series needs its episodes, a few seasons at a time.
 * @module
 */

import type { CatalogClient } from '#lib/catalog/catalog-client.ts';
import type { CatalogError, CatalogResult } from '#lib/catalog/catalog-error.ts';
import type { SeasonNumber, TitleKey, TmdbId } from '#lib/catalog/ids.ts';
import type { SeasonSummary, SeriesDetails } from '#lib/catalog/series-details.ts';
import { firstPage, type Page, type PageSource } from '#lib/catalog/list-cursor.ts';
import { titleSummaryOf } from '#lib/catalog/title-details.ts';
import type { TitleSummary } from '#lib/catalog/title-summary.ts';
import type { CatalogContext } from '#lib/catalog/tmdb-endpoint.ts';
import {
	catalogAudience,
	loadEpisodeWatchItem,
	type WatchAudience
} from '#lib/player/load-watch-item.ts';
import { nextEpisode, type EpisodeReference } from '#lib/player/next-episode.ts';
import { seasonAfter } from '#lib/player/watch-item.ts';
import { failure, success, type Failure } from '#lib/result.ts';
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

/** Whom each episode of a series loads for on its player's page (see `RoomAudience`). */
export type EpisodeAudience = (episode: EpisodeReference) => WatchAudience;

/** Every episode loads as the user browses. */
const browsing: EpisodeAudience = () => 'browsing';

/** `result`'s failure, or nothing when it is `notFound`. */
function noneIfNotFound(result: Failure<CatalogError>): CatalogResult<undefined> {
	return result.error.kind === 'notFound' ? success(undefined) : result;
}

/**
 * The first episode of `seriesId` after `after` whose player's page loads for `audience` (aired,
 * and for the user browsing, shown: see `nextEpisode`), or `undefined` when there is none. `after`
 * itself may no longer load (an episode watched in a room, which the user can't open on their
 * own).
 */
export async function episodeAfter(
	catalog: LibraryCatalog,
	seriesId: TmdbId,
	after: EpisodeReference,
	context: CatalogContext,
	audience: WatchAudience = 'browsing'
): Promise<CatalogResult<EpisodeReference | undefined>> {
	const titleAudience = catalogAudience(audience);
	const [seriesResult, seasonResult] = await Promise.all([
		catalog.series(seriesId, context, titleAudience),
		catalog.season(seriesId, after.season, context, titleAudience)
	]);
	if (!seriesResult.ok) return noneIfNotFound(seriesResult);
	if (!seasonResult.ok && seasonResult.error.kind !== 'notFound') return seasonResult;
	// A season the catalog hides (the specials, or none of it aired) has no episode to go on with.
	const inSeason = seasonResult.ok ? nextEpisode(after, [seasonResult.value]) : undefined;
	if (inSeason !== undefined) return success(inSeason);
	const followingNumber = seasonAfter(seriesResult.value, after.season);
	if (followingNumber === undefined) return success(undefined);
	const following = await catalog.season(seriesId, followingNumber, context, titleAudience);
	if (!following.ok) return noneIfNotFound(following);
	return success(nextEpisode(after, [following.value]));
}

/**
 * The episode a series' pick plays, or `undefined` when there is none to go on with: the pick's
 * own when its player's page loads for `audienceOf` it, otherwise the first one after it that
 * does (see {@link episodeAfter}), so a pick never leads to the not-found page.
 */
export async function pickedEpisode(
	catalog: LibraryCatalog,
	pick: ContinueWatchingPick,
	context: CatalogContext,
	audienceOf: EpisodeAudience = browsing
): Promise<CatalogResult<EpisodeReference | undefined>> {
	switch (pick.kind) {
		case 'movie':
			return success(undefined);
		case 'episode': {
			const audience = audienceOf(pick.episode);
			const { season, episode } = pick.episode;
			const item = await loadEpisodeWatchItem(
				catalog,
				pick.seriesId,
				season,
				episode,
				context,
				audience
			);
			if (item.ok) return success(pick.episode);
			if (item.error.kind !== 'notFound') return item;
			return episodeAfter(catalog, pick.seriesId, pick.episode, context, audience);
		}
		case 'nextEpisode':
			return episodeAfter(catalog, pick.seriesId, pick.after, context, audienceOf(pick.after));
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
 * The episode a series' card in "continue watching" names for `pick`, its place's episode, from
 * `series` alone when it may open (see {@link episodeMayOpen}), so a usual card loads no season;
 * otherwise the episode after it (see {@link episodeAfter}). The player's page checks the episode
 * itself (see {@link pickedEpisode}).
 */
async function cardEpisode(
	catalog: LibraryCatalog,
	series: SeriesDetails,
	pick: Extract<ContinueWatchingPick, { kind: 'episode' }>,
	context: CatalogContext
): Promise<CatalogResult<EpisodeReference | undefined>> {
	if (episodeMayOpen(series, pick.episode)) return success(pick.episode);
	return episodeAfter(catalog, pick.seriesId, pick.episode, context);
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
		if (pick.kind === 'movie') return titleSummary(catalog, pickTitle(pick), context);
		const seriesLoad = catalog.series(pick.seriesId, context);
		// The episode after a watched one needs its season: it loads with the series.
		const episodeLoad =
			pick.kind === 'nextEpisode'
				? episodeAfter(catalog, pick.seriesId, pick.after, context)
				: seriesLoad.then((series) =>
						series.ok ? cardEpisode(catalog, series.value, pick, context) : success(undefined)
					);
		const [series, episode] = await Promise.all([seriesLoad, episodeLoad]);
		if (!series.ok) return noneIfNotFound(series);
		if (!episode.ok) return episode;
		if (episode.value === undefined) return success(undefined);
		episodes.set(titleKey(pickTitle(pick)), episode.value);
		return success(titleSummaryOf(series.value));
	});
	return (context) => firstPage(source, context);
}

/** The season `number` of `series` the user browsing sees, if any: the specials for season 0. */
function shownSeason(series: SeriesDetails, number: SeasonNumber): SeasonSummary | undefined {
	if (!series.browsable) return undefined;
	const season =
		number === 0 ? series.specials : series.seasons.find((each) => each.seasonNumber === number);
	return season?.browsable === true ? season : undefined;
}

/**
 * Whether the player's page of `episode` of `series` may load for the user browsing, judged from
 * its seasons' counts of aired episodes alone (without loading the season): its season is shown
 * and its number is at most the count. Assumes a season's episodes are numbered 1 to its count,
 * after an episode 0 if it has one (a shown season has aired its episode 0 when it starts there);
 * for a season numbered otherwise the guess may be wrong, and the player's page, which checks the
 * episode itself, decides. Enough to name a card's episode or the Play button.
 */
export function episodeMayOpen(series: SeriesDetails, episode: EpisodeReference): boolean {
	const season = shownSeason(series, episode.season);
	return season !== undefined && episode.episode <= season.episodeCount;
}

/**
 * Whether `series` may have an aired episode after `after`, judged from its seasons' counts of
 * aired episodes alone (without loading the season), assuming a season's episodes are numbered 1
 * to its count, after an episode 0 if it has one (so a count of 0 leaves nothing after episode 0):
 * enough to name the Play button, while the player's page finds the episode itself, which also
 * settles a season numbered otherwise. After a special, only another special (see `nextEpisode`).
 */
export function mayHaveEpisodeAfter(series: SeriesDetails, after: EpisodeReference): boolean {
	const season = shownSeason(series, after.season);
	if (season !== undefined && after.episode < season.episodeCount) return true;
	if (after.season === 0) return false;
	return series.seasons.some((each) => each.seasonNumber > after.season && each.browsable);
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
