/**
 * Lists of titles about a topic, the lists a search that reads as a description shows ("k drama",
 * "90s action movies with Tom Cruise", "space"): TMDB's discover, filtered by genres, keywords,
 * countries of origin, original languages, people and release dates, which browse doesn't offer.
 *
 * TMDB's series lack some movie genres (Horror, Romance, Thriller, History, Music): a topic's genre
 * names, for each kind, the genre or the keyword that stands for it (the "horror" keyword lists
 * American Horror Story and Stranger Things). Discover filters series by people not at all (it
 * ignores the parameter and lists every series), so a topic with people lists movies only.
 * @module
 */

import { ANIMATION_GENRE_ID, ANIME_KEYWORD_ID } from './anime.ts';
import type { CalendarDate } from './calendar-date.ts';
import type { GenreId, TitleKind, TmdbId } from './ids.ts';
import {
	MINIMUM_VOTES_FOR_RATING,
	type DiscoverContent,
	type DiscoverSort
} from './title-lists.ts';
import type { TmdbRequest } from './tmdb-request.ts';

/** What filters one kind of title by a genre: the genre itself, or a keyword standing for it. */
export type GenreFilter =
	| { readonly kind: 'genre'; readonly id: GenreId }
	| { readonly kind: 'keyword'; readonly id: number };

/** A genre of a topic, for each kind of title that has it. */
export interface TopicGenre {
	readonly movie?: GenreFilter | undefined;
	readonly tv?: GenreFilter | undefined;
}

/** The release dates a topic's titles fall between, both included. */
export interface ReleasePeriod {
	readonly from?: CalendarDate | undefined;
	readonly until?: CalendarDate | undefined;
}

/** What a list of titles about a topic holds. Every part narrows the list. */
export interface TitleTopic {
	/** The kinds of title listed, merged in the order of the sort when there are both. */
	readonly kinds: readonly TitleKind[];
	/** Only anime (see `anime.ts`). */
	readonly anime: boolean;
	/** Every one of these genres. */
	readonly genres: readonly TopicGenre[];
	/** For each group, at least one of its keywords. */
	readonly keywordGroups: readonly (readonly number[])[];
	/** Made in one of these countries (ISO 3166-1 codes). */
	readonly originCountries: readonly string[];
	/** Originally in one of these languages (ISO 639-1 codes). */
	readonly originalLanguages: readonly string[];
	/** With every one of these people, in the cast or the crew: movies only. */
	readonly people: readonly TmdbId[];
	readonly released?: ReleasePeriod | undefined;
	readonly sort: DiscoverSort;
}

/**
 * The votes a title needs to be listed about a topic sorted by popularity or date: enough to keep
 * out the thousands of titles almost nobody has seen, which TMDB's keywords and countries list in
 * bulk, while keeping a country's or a decade's lesser-known titles.
 */
export const MINIMUM_VOTES_FOR_TOPIC = 20;

const SORT_PARAMETERS: Readonly<Record<TitleKind, Readonly<Record<DiscoverSort, string>>>> = {
	movie: {
		popularity: 'popularity.desc',
		rating: 'vote_average.desc',
		releaseDate: 'primary_release_date.desc'
	},
	tv: {
		popularity: 'popularity.desc',
		rating: 'vote_average.desc',
		releaseDate: 'first_air_date.desc'
	}
};

/** The genre filters of `topic` for `kind`, or `undefined` when one of its genres has none. */
function genreFilters(topic: TitleTopic, kind: TitleKind): readonly GenreFilter[] | undefined {
	const filters: GenreFilter[] = [];
	for (const genre of topic.genres) {
		const filter = genre[kind];
		if (filter === undefined) return undefined;
		filters.push(filter);
	}
	return filters;
}

/**
 * The kinds of title `topic` can list: its kinds, without series when it names people, and
 * without a kind one of its genres has no filter for.
 */
export function topicKinds(topic: TitleTopic): readonly TitleKind[] {
	return topic.kinds.filter(
		(kind) => !(kind === 'tv' && topic.people.length > 0) && genreFilters(topic, kind) !== undefined
	);
}

/**
 * The request for page `page` of the titles of `kind` about `topic`, out by `content.today`. The
 * kind must be one of {@link topicKinds}.
 */
export function topicRequest(
	kind: TitleKind,
	topic: TitleTopic,
	content: DiscoverContent,
	page: number
): TmdbRequest {
	const { today } = content;
	const until =
		topic.released?.until !== undefined && topic.released.until < today
			? topic.released.until
			: today;
	const dateField = kind === 'movie' ? 'primary_release_date' : 'first_air_date';
	const parameters: Record<string, string> = {
		include_adult: String(content.includeAdult),
		sort_by: SORT_PARAMETERS[kind][topic.sort],
		page: String(page),
		[`${dateField}.lte`]: until,
		'vote_count.gte': String(
			topic.sort === 'rating' ? MINIMUM_VOTES_FOR_RATING : MINIMUM_VOTES_FOR_TOPIC
		)
	};
	if (topic.released?.from !== undefined) parameters[`${dateField}.gte`] = topic.released.from;
	if (kind === 'movie') parameters['include_video'] = 'false';
	else parameters['include_null_first_air_dates'] = 'false';

	const genres = new Set<GenreId>();
	// A comma joins keyword groups with AND, a bar a group's keywords with OR.
	const keywordGroups: string[] = topic.keywordGroups
		.filter((group) => group.length > 0)
		.map((group) => group.join('|'));
	if (topic.anime) {
		genres.add(ANIMATION_GENRE_ID);
		keywordGroups.push(String(ANIME_KEYWORD_ID));
	}
	for (const filter of genreFilters(topic, kind) ?? []) {
		if (filter.kind === 'genre') genres.add(filter.id);
		else keywordGroups.push(String(filter.id));
	}
	if (genres.size > 0) parameters['with_genres'] = [...genres].join(',');
	if (keywordGroups.length > 0) parameters['with_keywords'] = keywordGroups.join(',');
	if (topic.originCountries.length > 0) {
		parameters['with_origin_country'] = topic.originCountries.join('|');
	}
	if (topic.originalLanguages.length > 0) {
		parameters['with_original_language'] = topic.originalLanguages.join('|');
	}
	if (kind === 'movie' && topic.people.length > 0) {
		parameters['with_people'] = topic.people.join(',');
	}
	return { path: `/discover/${kind}`, parameters };
}
