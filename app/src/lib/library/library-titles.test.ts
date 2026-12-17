/**
 * Tests of the library's titles as lists show them, through the catalog client serving the
 * recorded fixtures: hidden titles drop out, a series names the episode it goes on with (or
 * drops out without one), and a failure other than a hidden title fails the page. Of the
 * episode a series' card names, from the series alone unless its place's can't open. Of the
 * episode a series' pick plays, through a catalog applying the rules by hand: never one whose
 * player's page wouldn't load for the user browsing, or for the room they are in.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { CatalogClient } from '#lib/catalog/catalog-client.ts';
import type { CatalogResult } from '#lib/catalog/catalog-error.ts';
import { DEFAULT_CONTENT_FILTERS, type TitleAudience } from '#lib/catalog/content-rules.ts';
import { fakeFetch, jsonResponse, tmdbFixtureFetch } from '#lib/catalog/fixtures/fake-fetch.ts';
import { recordedFixture } from '#lib/catalog/fixtures/recorded-fixtures.ts';
import { date, tmdbId } from '#lib/catalog/fixtures/values.ts';
import { episodeNumberSchema, seasonNumberSchema } from '#lib/catalog/ids.ts';
import type { Season } from '#lib/catalog/season.ts';
import type { SeasonSummary, SeriesDetails } from '#lib/catalog/series-details.ts';
import { fixedClock } from '#lib/clock.ts';
import { tmdbApiKeySchema } from '#lib/configuration/public-configuration.ts';
import { pickOf } from './continue-watching.ts';
import { episode, movie, progress, title } from './fixtures/entries.ts';
import {
	continueWatchingTitles,
	episodeMayOpen,
	libraryTitles,
	mayHaveEpisodeAfter,
	pickedEpisode,
	type EpisodeAudience,
	type LibraryCatalog
} from './library-titles.ts';
import type { EpisodeReference } from '#lib/player/next-episode.ts';
import { failure, success } from '#lib/result.ts';

const fixtures = [
	recordedFixture('movie-spirited-away'),
	recordedFixture('series-cyberpunk-edgerunners'),
	recordedFixture('season-cyberpunk-edgerunners-1')
];
const recordedOn = fixtures[0]?.recordedOn ?? '';

function setUp(fetchFunction: typeof fetch = tmdbFixtureFetch(fixtures).fetch) {
	const catalog = new CatalogClient({
		apiKey: v.parse(tmdbApiKeySchema, '0123456789abcdef0123456789abcdef'),
		timeZone: 'UTC',
		clock: fixedClock(`${recordedOn}T12:00:00Z`),
		contentFilters: () => DEFAULT_CONTENT_FILTERS
	});
	return { catalog, context: { fetch: fetchFunction, signal: new AbortController().signal } };
}

/** The pick of a title whose latest entry is `entry`. */
function pick(entry: Parameters<typeof pickOf>[0]) {
	const picked = pickOf(entry);
	if (picked === undefined) throw new Error('expected a pick');
	return picked;
}

describe('libraryTitles', () => {
	it('lists the titles the catalog shows, in their order, without the others', async () => {
		const { catalog, context } = setUp();
		const load = libraryTitles(catalog, [
			title('tv', 105248),
			title('movie', 1),
			title('movie', 129)
		]);
		const page = await load(context);
		expect(page.ok && page.value.items.map((item) => [item.kind, item.id, item.name])).toEqual([
			['tv', 105248, 'Cyberpunk: Edgerunners'],
			['movie', 129, 'Spirited Away']
		]);
		expect(page.ok && page.value.next).toBeUndefined();
	});

	it('fails the page when the catalog can’t be reached', async () => {
		const { catalog, context } = setUp(fakeFetch(() => jsonResponse({}, 401)).fetch);
		const page = await libraryTitles(catalog, [title('movie', 129)])(context);
		expect(page.ok).toBe(false);
	});
});

describe('continueWatchingTitles', () => {
	it('names the episode each series goes on with, and drops a series with none', async () => {
		const { catalog, context } = setUp();
		const episodes = new Map<string, EpisodeReference>();
		const load = continueWatchingTitles(
			catalog,
			[
				pick(progress(movie(129), { position: 600 })),
				pick(progress(episode(105248, 1, 3), { watched: true }))
			],
			episodes
		);
		const page = await load(context);
		expect(page.ok && page.value.items.map((item) => item.id)).toEqual([129, 105248]);
		expect(episodes).toEqual(new Map([['tv:105248', { season: 1, episode: 4 }]]));

		// After the season's last episode, the next season isn't recorded: nothing to go on with.
		const afterLast = continueWatchingTitles(
			catalog,
			[pick(progress(episode(105248, 1, 10), { watched: true }))],
			new Map()
		);
		const empty = await afterLast(context);
		expect(empty.ok && empty.value.items).toEqual([]);
	});

	it('resumes a started episode as it is', async () => {
		const { catalog, context } = setUp();
		const episodes = new Map<string, EpisodeReference>();
		await continueWatchingTitles(
			catalog,
			[pick(progress(episode(105248, 1, 2), { position: 300 }))],
			episodes
		)(context);
		expect(episodes.get('tv:105248')).toEqual({ season: 1, episode: 2 });
	});
});

const seasonNumber = (value: number) => v.parse(seasonNumberSchema, value);
const episodeNumber = (value: number) => v.parse(episodeNumberSchema, value);

function seasonSummary(number: number): SeasonSummary {
	return {
		seasonNumber: seasonNumber(number),
		name: `Season ${String(number)}`,
		episodeCount: 2,
		browsable: true
	};
}

/** The series 1396: seasons 1 and 2, and specials, which the user browsing hides. */
function series(audience: TitleAudience = 'browsing'): SeriesDetails {
	return {
		kind: 'tv',
		id: tmdbId(1396),
		name: 'Breaking Bad',
		firstAirDate: date('2008-01-20'),
		originCountries: [],
		genres: [],
		cast: [],
		crew: [],
		recommendations: [],
		browsable: true,
		adult: false,
		softcore: false,
		isAnime: false,
		creators: [],
		seasons: [seasonSummary(1), seasonSummary(2)],
		specials: audience === 'room' ? seasonSummary(0) : undefined
	};
}

/**
 * Season `number` of the series 1396: its episodes 1 and 2 aired, and season 1's episode 3,
 * unaired, which only a room's season lists; the specials only for a room.
 */
function season(number: number, audience: TitleAudience = 'browsing'): CatalogResult<Season> {
	const forRoom = audience === 'room';
	if (number > 2 || (number === 0 && !forRoom)) return failure({ kind: 'notFound' });
	const numbers = number === 1 && forRoom ? [1, 2, 3] : [1, 2];
	return success({
		seriesId: tmdbId(1396),
		seasonNumber: seasonNumber(number),
		name: `Season ${String(number)}`,
		firstEpisodeNumber: episodeNumber(1),
		episodes: numbers.map((each) => ({
			seriesId: tmdbId(1396),
			seasonNumber: seasonNumber(number),
			episodeNumber: episodeNumber(each),
			name: `Episode ${String(each)}`,
			aired: each <= 2,
			browsable: each <= 2 && number !== 0
		}))
	});
}

const rulesCatalog: LibraryCatalog = {
	movie: () => Promise.resolve(failure({ kind: 'notFound' })),
	series: (_id, _context, audience) => Promise.resolve(success(series(audience))),
	season: (_id, number, _context, audience) => Promise.resolve(season(number, audience))
};

const context = { fetch, signal: new AbortController().signal };

/** Episode `episode` of season `season`. */
function reference(season: number, episode: number): EpisodeReference {
	return { season: seasonNumber(season), episode: episodeNumber(episode) };
}

/** Whom the episodes of the series 1396 load for, in a room playing its episode `playing`. */
function inRoomPlaying(playing: EpisodeReference): EpisodeAudience {
	return (picked) =>
		picked.season === playing.season && picked.episode === playing.episode ? 'room' : 'roomSeries';
}

/** The episode the pick of a title whose place is `entry` plays, for `audienceOf`. */
async function picked(entry: Parameters<typeof pickOf>[0], audienceOf?: EpisodeAudience) {
	const result = await pickedEpisode(rulesCatalog, pick(entry), context, audienceOf);
	return result.ok ? result.value : result.error;
}

describe('pickedEpisode', () => {
	it('plays the place’s episode while its page loads for the user browsing', async () => {
		expect(await picked(progress(episode(1396, 1, 2), { position: 300 }))).toEqual({
			season: 1,
			episode: 2
		});
		expect(await picked(progress(episode(1396, 1, 1), { watched: true }))).toEqual({
			season: 1,
			episode: 2
		});
	});

	it('goes on after an episode the user can’t open on their own, or plays none', async () => {
		// Season 1's episode 3, unaired, started or watched in a room: season 2 comes next.
		expect(await picked(progress(episode(1396, 1, 3), { position: 300 }))).toEqual({
			season: 2,
			episode: 1
		});
		expect(await picked(progress(episode(1396, 1, 3), { watched: true }))).toEqual({
			season: 2,
			episode: 1
		});
		// A special, while the specials are hidden: nothing follows a special but specials.
		expect(await picked(progress(episode(1396, 0, 1), { position: 300 }))).toBeUndefined();
	});

	it('plays an unaired episode in a room only when it is the room’s own', async () => {
		const place = progress(episode(1396, 1, 3), { position: 300 });
		expect(await picked(place, inRoomPlaying(reference(1, 3)))).toEqual({
			season: 1,
			episode: 3
		});
		expect(await picked(place, inRoomPlaying(reference(1, 1)))).toEqual({
			season: 2,
			episode: 1
		});
		// The room's series shows its specials whatever the user's settings.
		expect(
			await picked(progress(episode(1396, 0, 1), { position: 300 }), inRoomPlaying(reference(1, 1)))
		).toEqual({ season: 0, episode: 1 });
	});

	it('drops from "continue watching" a series whose place leads nowhere', async () => {
		const episodes = new Map<string, EpisodeReference>();
		const page = await continueWatchingTitles(
			rulesCatalog,
			[pick(progress(episode(1396, 0, 1), { position: 300 }))],
			episodes
		)(context);
		expect(page.ok && page.value.items).toEqual([]);
		expect(episodes).toEqual(new Map());
	});
});

/** {@link rulesCatalog}, counting the series and the seasons it loads. */
function countingCatalog() {
	const calls = { series: 0, seasons: 0 };
	const catalog: LibraryCatalog = {
		movie: rulesCatalog.movie,
		series: (...args) => {
			calls.series += 1;
			return rulesCatalog.series(...args);
		},
		season: (...args) => {
			calls.seasons += 1;
			return rulesCatalog.season(...args);
		}
	};
	return { catalog, calls };
}

/** The episode the card of the series 1396 names for its place `entry`, and the loads it took. */
async function cardOf(entry: Parameters<typeof pickOf>[0]) {
	const { catalog, calls } = countingCatalog();
	const episodes = new Map<string, EpisodeReference>();
	const page = await continueWatchingTitles(catalog, [pick(entry)], episodes)(context);
	expect(page.ok && page.value.items.map((item) => item.id)).toEqual([1396]);
	return { episode: episodes.get('tv:1396'), calls };
}

describe('continueWatchingTitles, from the series alone', () => {
	it('names the place’s episode without loading a season when it may open', async () => {
		expect(await cardOf(progress(episode(1396, 1, 2), { position: 300 }))).toEqual({
			episode: { season: 1, episode: 2 },
			calls: { series: 1, seasons: 0 }
		});
		expect(await cardOf(progress(episode(1396, 2, 1), { watched: false }))).toEqual({
			episode: { season: 2, episode: 1 },
			calls: { series: 1, seasons: 0 }
		});
	});

	it('loads the seasons only for an episode the user can’t open, or one after a watched one', async () => {
		// Season 1 has aired 2 episodes: its episode 3 (from a room) goes on with season 2's first,
		// once season 1 shows nothing after it.
		expect(await cardOf(progress(episode(1396, 1, 3), { position: 300 }))).toEqual({
			episode: { season: 2, episode: 1 },
			calls: { series: 2, seasons: 2 }
		});
		expect(await cardOf(progress(episode(1396, 1, 1), { watched: true }))).toEqual({
			episode: { season: 1, episode: 2 },
			calls: { series: 2, seasons: 1 }
		});
	});
});

describe('episodeMayOpen', () => {
	const browsing = series();
	const room = series('room');

	it('opens an episode of a shown season, up to its count of aired episodes', () => {
		expect(episodeMayOpen(browsing, reference(1, 1))).toBe(true);
		expect(episodeMayOpen(browsing, reference(2, 2))).toBe(true);
		expect(episodeMayOpen(browsing, reference(1, 3))).toBe(false);
		expect(episodeMayOpen(browsing, reference(3, 1))).toBe(false);
	});

	it('opens a special only while the specials show', () => {
		expect(episodeMayOpen(browsing, reference(0, 1))).toBe(false);
		expect(episodeMayOpen(room, reference(0, 2))).toBe(true);
		expect(episodeMayOpen(room, reference(0, 3))).toBe(false);
	});

	it('opens nothing of a season or series the user browsing doesn’t see', () => {
		const unaired = { ...seasonSummary(2), browsable: false };
		expect(episodeMayOpen({ ...room, seasons: [seasonSummary(1), unaired] }, reference(2, 1))).toBe(
			false
		);
		expect(episodeMayOpen({ ...room, browsable: false }, reference(1, 1))).toBe(false);
	});

	it('opens the episode 0 of a shown season that has aired only it', () => {
		const opening = { ...browsing, seasons: [{ ...seasonSummary(1), episodeCount: 0 }] };
		expect(episodeMayOpen(opening, reference(1, 0))).toBe(true);
		expect(episodeMayOpen(opening, reference(1, 1))).toBe(false);
	});
});

describe('mayHaveEpisodeAfter', () => {
	it('goes on in the season, then with a later season', () => {
		expect(mayHaveEpisodeAfter(series(), reference(1, 1))).toBe(true);
		expect(mayHaveEpisodeAfter(series(), reference(1, 2))).toBe(true);
		expect(mayHaveEpisodeAfter(series(), reference(2, 1))).toBe(true);
		expect(mayHaveEpisodeAfter(series(), reference(2, 2))).toBe(false);
	});

	it('goes on after a special with another special only', () => {
		expect(mayHaveEpisodeAfter(series('room'), reference(0, 1))).toBe(true);
		expect(mayHaveEpisodeAfter(series('room'), reference(0, 2))).toBe(false);
		expect(mayHaveEpisodeAfter(series(), reference(0, 1))).toBe(false);
	});

	it('goes on after an episode 0 within its season only once its episode 1 has aired', () => {
		const opening = (count: number): SeriesDetails => ({
			...series(),
			seasons: [{ ...seasonSummary(1), episodeCount: count }]
		});
		expect(mayHaveEpisodeAfter(opening(0), reference(1, 0))).toBe(false);
		expect(mayHaveEpisodeAfter(opening(1), reference(1, 0))).toBe(true);
	});
});
