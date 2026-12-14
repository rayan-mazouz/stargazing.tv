/**
 * Tests of the anime mapping's lookups, on hand-made rows shaped like the lists' real cases, and
 * of the bundled mapping's validity.
 *
 * @module
 */
import { describe, expect, it } from 'vitest';
import { animeEpisode, createAnimeMapping, isMappedAnime } from '../src/anime-mapping.ts';
import { bundledAnimeMapping } from '../src/vega.ts';

/**
 * Attack on Titan's season 3 split in two entries (the second from episode 13), One Piece's
 * seasons as ranges of one entry and numbered across them too, Fairy Tail's three entries counted
 * across its seasons only, and a movie.
 */
const MAPPING = createAnimeMapping({
	movies: [[372058, 32281]],
	seasons: [
		[1429, 1, 0, 16498],
		[1429, 3, 0, 35760],
		[1429, 3, 12, 38524]
	],
	absolute: [
		[37854, 0, 21],
		[46261, 0, 6702],
		[46261, 175, 22043],
		[46261, 277, 35972]
	],
	episodes: [
		[37854, 1, 1, 61, 21, 1],
		[37854, 2, 1, 16, 21, 62]
	]
});

describe('animeEpisode', () => {
	it('finds a movie as its entry’s episode 1', () => {
		expect(animeEpisode({ kind: 'movie', tmdbId: 372058 }, undefined, MAPPING)).toStrictEqual({
			malId: 32281,
			episode: 1
		});
	});

	it('finds an episode in the entry starting last at or before it in its season', () => {
		const attackOnTitan = (season: number, episode: number) =>
			animeEpisode({ kind: 'episode', tmdbId: 1429, season, episode }, undefined, MAPPING);
		expect(attackOnTitan(1, 25)).toStrictEqual({ malId: 16498, episode: 25 });
		expect(attackOnTitan(3, 12)).toStrictEqual({ malId: 35760, episode: 12 });
		expect(attackOnTitan(3, 13)).toStrictEqual({ malId: 38524, episode: 1 });
		expect(attackOnTitan(3, 22)).toStrictEqual({ malId: 38524, episode: 10 });
		expect(attackOnTitan(2, 1)).toBeUndefined();
	});

	it('finds an episode a range lists before counting across seasons', () => {
		const onePiece = (season: number, inSeason: number, acrossSeasons: number | undefined) =>
			animeEpisode(
				{ kind: 'episode', tmdbId: 37854, season, episode: inSeason },
				{ inSeason, acrossSeasons },
				MAPPING
			);
		expect(onePiece(2, 1, 9999)).toStrictEqual({ malId: 21, episode: 62 });
		expect(onePiece(2, 16, undefined)).toStrictEqual({ malId: 21, episode: 77 });
		// Season 3 has no range: its episodes are found by their place across the seasons.
		expect(onePiece(3, 1, 78)).toStrictEqual({ malId: 21, episode: 78 });
		expect(onePiece(3, 1, undefined)).toBeUndefined();
	});

	it('finds an episode by its place, whatever number TMDB gives it', () => {
		// TMDB numbers One Piece's episodes across seasons: season 2's first is its episode 62.
		const media = { kind: 'episode', tmdbId: 37854, season: 2, episode: 62 } as const;
		expect(animeEpisode(media, { inSeason: 1, acrossSeasons: 62 }, MAPPING)).toStrictEqual({
			malId: 21,
			episode: 62
		});
		// Without its place, its number in its season is taken for one.
		expect(animeEpisode(media, undefined, MAPPING)).toBeUndefined();
	});

	it('counts across seasons in the entry starting last at or before the episode', () => {
		const fairyTail = (acrossSeasons: number) =>
			animeEpisode(
				{ kind: 'episode', tmdbId: 46261, season: 5, episode: 1 },
				{ inSeason: 1, acrossSeasons },
				MAPPING
			);
		expect(fairyTail(175)).toStrictEqual({ malId: 6702, episode: 175 });
		expect(fairyTail(176)).toStrictEqual({ malId: 22043, episode: 1 });
		expect(fairyTail(278)).toStrictEqual({ malId: 35972, episode: 1 });
	});

	it('finds nothing for a title the mapping doesn’t know', () => {
		expect(animeEpisode({ kind: 'movie', tmdbId: 27205 }, undefined, MAPPING)).toBeUndefined();
		const episode = { kind: 'episode', tmdbId: 1396, season: 1, episode: 1 } as const;
		expect(animeEpisode(episode, { inSeason: 1, acrossSeasons: 1 }, MAPPING)).toBeUndefined();
	});
});

describe('isMappedAnime', () => {
	it('knows the titles of the mapping, movies and series apart', () => {
		expect(isMappedAnime({ kind: 'movie', tmdbId: 372058 }, MAPPING)).toBe(true);
		expect(isMappedAnime({ kind: 'movie', tmdbId: 1429 }, MAPPING)).toBe(false);
		expect(isMappedAnime({ kind: 'episode', tmdbId: 1429, season: 9, episode: 1 }, MAPPING)).toBe(
			true
		);
	});
});

describe('createAnimeMapping', () => {
	it('refuses rows that break the format', () => {
		expect(() =>
			createAnimeMapping({ movies: [[1, 0]], seasons: [], absolute: [], episodes: [] })
		).toThrow();
		expect(() => createAnimeMapping({ movies: [] })).toThrow();
	});

	it('reads the bundled mapping once', () => {
		const bundled = bundledAnimeMapping();
		const onePiece = { kind: 'episode', tmdbId: 37854, season: 1, episode: 1 } as const;
		expect(isMappedAnime(onePiece, bundled)).toBe(true);
		expect(bundledAnimeMapping()).toBe(bundled);
	});
});
