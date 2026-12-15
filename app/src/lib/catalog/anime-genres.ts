/**
 * The Anime page's genres: TMDB's own genres are the same broad ones for every kind of title
 * (Animation, Action & Adventure…), so anime are told apart by TMDB keywords instead. The list was
 * compiled from the keywords of TMDB's 1,000 most popular anime (series and movies, December 2026):
 * the genres anime viewers know (shounen, isekai, mecha…) that tag enough of them to fill a page,
 * each with the one keyword that names it. A genre is a keyword ANDed with the "anime" one.
 * Ecchi is offered only while adult or sexually suggestive titles are shown.
 * @module
 */

import type { ContentFilters } from './content-rules.ts';

/** The genres, in the order the filter lists them, with their TMDB keyword ids. */
export const ANIME_GENRES = {
	shounen: 207826,
	seinen: 195668,
	shoujo: 206437,
	isekai: 237451,
	fantasy: 293198,
	darkFantasy: 177895,
	supernatural: 6152,
	magic: 2343,
	magicalGirl: 292887,
	mecha: 10046,
	superPower: 33637,
	martialArts: 779,
	sports: 6075,
	romance: 9840,
	romanticComedy: 9799,
	harem: 9194,
	ecchi: 195669,
	sliceOfLife: 9914,
	iyashikei: 291483,
	school: 10873,
	comingOfAge: 10683,
	psychological: 272553,
	suspense: 288394,
	detective: 703,
	horror: 315058,
	tragedy: 10614,
	survival: 10349,
	military: 162365,
	historical: 15126,
	reincarnation: 5484,
	timeTravel: 4379,
	space: 9882,
	postApocalyptic: 4458,
	music: 283297,
	idol: 287664,
	parody: 9755
} as const;

/** One of the Anime page's genres. */
export type AnimeGenre = keyof typeof ANIME_GENRES;

/** The genres, in the order the filter lists them. */
export const ANIME_GENRE_LIST: readonly AnimeGenre[] = Object.keys(ANIME_GENRES).filter(
	(name): name is AnimeGenre => name in ANIME_GENRES
);

/** Genres shown only while sexual content is (adult or sexually suggestive titles). */
const SEXUAL_GENRES: ReadonlySet<AnimeGenre> = new Set(['ecchi']);

/** Whether `genre` is offered under `filters`. */
export function animeGenreShown(genre: AnimeGenre, filters: ContentFilters): boolean {
	return !SEXUAL_GENRES.has(genre) || filters.showAdult || filters.showSoftcore;
}

/** Whether `text` names one of the Anime page's genres. */
export function isAnimeGenre(text: string): text is AnimeGenre {
	return Object.hasOwn(ANIME_GENRES, text);
}
