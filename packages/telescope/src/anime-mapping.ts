/**
 * Which MyAnimeList entry and episode a TMDB movie or episode is, for Vega, whose service knows
 * titles by their MyAnimeList id: read from `anime-mapping.json`, generated from the anime
 * community's lists by `just update-anime-mapping` (see `scripts/update-anime-mapping.ts`) and
 * refreshed by Daily maintenance. Bundled, so a lookup costs no request to a service; read by
 * Vega's module (`bundledAnimeMapping`), which a lookup imports on first use, so a bundler makes
 * both a chunk of their own.
 *
 * @module
 */
import * as v from 'valibot';
import type { Media } from './media.ts';

/** A MyAnimeList entry's episode (1 for a movie). */
export interface AnimeEpisode {
	readonly malId: number;
	readonly episode: number;
}

const IdSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(1));
const NumberSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(0));

/**
 * The mapping's rows. Every episode number is TMDB's within its season, MyAnimeList's within its
 * entry:
 * - `movies`: `[TMDB movie, MAL]`, the movie is the entry's episode 1;
 * - `seasons`: `[TMDB series, season, offset, MAL]`, the season's episode `n` is the entry's
 *   episode `n - offset` (several entries split a season at their offsets);
 * - `absolute`: `[TMDB series, offset, MAL]`, the same, counting the series' episodes across its
 *   numbered seasons (`LookupOptions.absoluteEpisode`);
 * - `episodes`: `[TMDB series, season, first, last, MAL, MAL episode of first]`, the episodes
 *   that don't follow their entry's season and offset.
 */
const MappingSchema = v.object({
	movies: v.array(v.tuple([IdSchema, IdSchema])),
	seasons: v.array(v.tuple([IdSchema, NumberSchema, NumberSchema, IdSchema])),
	absolute: v.array(v.tuple([IdSchema, NumberSchema, IdSchema])),
	episodes: v.array(v.tuple([IdSchema, NumberSchema, IdSchema, IdSchema, IdSchema, IdSchema]))
});

/** A run of a TMDB season's (or the whole series') episodes in one MyAnimeList entry. */
interface Run {
	/** The season, or `undefined` for the series' episodes counted across its seasons. */
	readonly season: number | undefined;
	/** The run's first TMDB episode. */
	readonly first: number;
	/** Its last, or `undefined` when it runs until the next run of the season starts. */
	readonly last: number | undefined;
	readonly malId: number;
	/** The entry's episode its first one is. */
	readonly malEpisode: number;
}

/** The mapping, by TMDB id, ready for lookups. */
export interface AnimeMapping {
	readonly movies: ReadonlyMap<number, number>;
	readonly series: ReadonlyMap<number, readonly Run[]>;
}

/**
 * Reads mapping rows (`anime-mapping.json`'s shape, see `MappingSchema`).
 *
 * @throws ValiError when they break the schema: the bundled file is generated here and checked by
 *   the tests, so that is a bug.
 */
export function createAnimeMapping(json: unknown): AnimeMapping {
	const rows = v.parse(MappingSchema, json);
	const series = new Map<number, Run[]>();
	const add = (id: number, run: Run): void => {
		const runs = series.get(id) ?? [];
		runs.push(run);
		series.set(id, runs);
	};
	for (const [id, season, offset, malId] of rows.seasons) {
		add(id, { season, first: offset + 1, last: undefined, malId, malEpisode: 1 });
	}
	for (const [id, offset, malId] of rows.absolute) {
		add(id, { season: undefined, first: offset + 1, last: undefined, malId, malEpisode: 1 });
	}
	for (const [id, season, first, last, malId, malEpisode] of rows.episodes) {
		add(id, { season, first, last, malId, malEpisode });
	}
	return { movies: new Map(rows.movies), series };
}

/** Whether `mapping` knows `media`'s movie or series, so Vega may have it. */
export function isMappedAnime(media: Media, mapping: AnimeMapping): boolean {
	return media.kind === 'movie'
		? mapping.movies.has(media.tmdbId)
		: mapping.series.has(media.tmdbId);
}

/**
 * The MyAnimeList entry and episode `media` is in `mapping`, or `undefined` when it doesn't know
 * it. An episode is looked up in the runs of its season: one
 * listed for it alone first, then the entry starting last at or before it; then, when given, by
 * its `absoluteEpisode` among the runs counted across the series.
 *
 * @example
 * animeEpisode({ kind: 'episode', tmdbId: 1429, season: 3, episode: 15 }, undefined, mapping);
 * // { malId: 38524, episode: 3 }: Attack on Titan season 3 part 2's third episode
 */
export function animeEpisode(
	media: Media,
	absoluteEpisode: number | undefined,
	mapping: AnimeMapping
): AnimeEpisode | undefined {
	if (media.kind === 'movie') {
		const malId = mapping.movies.get(media.tmdbId);
		return malId === undefined ? undefined : { malId, episode: 1 };
	}
	const runs = mapping.series.get(media.tmdbId) ?? [];
	const inSeason = runs.filter((run) => run.season === media.season);
	const counted = runs.filter((run) => run.season === undefined);
	return (
		episodeIn(inSeason, media.episode) ??
		(absoluteEpisode === undefined ? undefined : episodeIn(counted, absoluteEpisode))
	);
}

/**
 * The entry's episode `episode` is among `runs`: a closed run holding it, else the open one
 * starting last at or before it.
 */
function episodeIn(runs: readonly Run[], episode: number): AnimeEpisode | undefined {
	const closed = runs.find(
		(run) => run.last !== undefined && run.first <= episode && episode <= run.last
	);
	const open = runs
		.filter((run) => run.last === undefined && run.first <= episode)
		.reduce<Run | undefined>(
			(latest, run) => (latest === undefined || run.first > latest.first ? run : latest),
			undefined
		);
	const run = closed ?? open;
	return run === undefined
		? undefined
		: { malId: run.malId, episode: run.malEpisode + episode - run.first };
}
