/**
 * The names the Anime page's genre filter shows for its genres (`anime-genres.ts`).
 * @module
 */

import type { AnimeGenre } from '#lib/catalog/anime-genres.ts';
import { m } from '#lib/i18n/messages/messages.js';

/** Each anime genre's name, translated. */
export const ANIME_GENRE_NAMES: Readonly<Record<AnimeGenre, () => string>> = {
	shounen: m.anime_genre_shounen,
	seinen: m.anime_genre_seinen,
	shoujo: m.anime_genre_shoujo,
	isekai: m.anime_genre_isekai,
	fantasy: m.anime_genre_fantasy,
	darkFantasy: m.anime_genre_dark_fantasy,
	supernatural: m.anime_genre_supernatural,
	magic: m.anime_genre_magic,
	magicalGirl: m.anime_genre_magical_girl,
	mecha: m.anime_genre_mecha,
	superPower: m.anime_genre_super_power,
	martialArts: m.anime_genre_martial_arts,
	sports: m.anime_genre_sports,
	romance: m.anime_genre_romance,
	romanticComedy: m.anime_genre_romantic_comedy,
	harem: m.anime_genre_harem,
	ecchi: m.anime_genre_ecchi,
	sliceOfLife: m.anime_genre_slice_of_life,
	iyashikei: m.anime_genre_iyashikei,
	school: m.anime_genre_school,
	comingOfAge: m.anime_genre_coming_of_age,
	psychological: m.anime_genre_psychological,
	suspense: m.anime_genre_suspense,
	detective: m.anime_genre_detective,
	horror: m.anime_genre_horror,
	tragedy: m.anime_genre_tragedy,
	survival: m.anime_genre_survival,
	military: m.anime_genre_military,
	historical: m.anime_genre_historical,
	reincarnation: m.anime_genre_reincarnation,
	timeTravel: m.anime_genre_time_travel,
	space: m.anime_genre_space,
	postApocalyptic: m.anime_genre_post_apocalyptic,
	music: m.anime_genre_music,
	idol: m.anime_genre_idol,
	parody: m.anime_genre_parody
};
