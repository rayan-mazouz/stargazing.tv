/**
 * The words of a query that shape its list rather than name a concept: the kind of title
 * ("movies", "tv shows"), the order ("best", "new"), the period ("80s", "1990s", "2019"), what a
 * query asks titles to be like ("like Inception", "similar to Dark"), and the words that only
 * join the others ("a", "about", "with"), which separate phrases.
 * @module
 */

import * as v from 'valibot';
import { calendarDateSchema } from '#lib/catalog/calendar-date.ts';
import type { TitleKind } from '#lib/catalog/ids.ts';
import type { DiscoverSort } from '#lib/catalog/title-lists.ts';
import type { ReleasePeriod } from '#lib/catalog/topic-lists.ts';

const KIND_WORDS: ReadonlyMap<string, TitleKind> = new Map([
	['movie', 'movie'],
	['movies', 'movie'],
	['film', 'movie'],
	['films', 'movie'],
	['flick', 'movie'],
	['flicks', 'movie'],
	['cinema', 'movie'],
	['series', 'tv'],
	['serie', 'tv'],
	['miniseries', 'tv'],
	['show', 'tv'],
	['shows', 'tv'],
	['tv', 'tv'],
	['television', 'tv']
]);

const SORT_WORDS: ReadonlyMap<string, DiscoverSort> = new Map([
	['best', 'rating'],
	['top', 'rating'],
	['rated', 'rating'],
	['highest', 'rating'],
	['greatest', 'rating'],
	['acclaimed', 'rating'],
	['masterpiece', 'rating'],
	['masterpieces', 'rating'],
	['new', 'releaseDate'],
	['newest', 'releaseDate'],
	['latest', 'releaseDate'],
	['recent', 'releaseDate'],
	['popular', 'popularity'],
	['trending', 'popularity']
]);

/**
 * Words that only join the others: never a concept by themselves, and where one phrase of a query
 * ends and the next starts.
 */
const JOINING_WORDS: ReadonlySet<string> = new Set([
	'a',
	'an',
	'the',
	'of',
	'about',
	'with',
	'without',
	'and',
	'or',
	'in',
	'on',
	'at',
	'from',
	'for',
	'to',
	'set',
	'some',
	'something',
	'anything',
	'any',
	'that',
	'which',
	'where',
	'who',
	'is',
	'are',
	'was',
	'me',
	'my',
	'i',
	'want',
	'watch',
	'good',
	'great',
	'based',
	'starring',
	'featuring',
	'by',
	'directed',
	'director',
	'actor',
	'actress',
	'please',
	'find',
	'recommend'
]);

/** The words that ask for titles like the one named after them. */
const LIKE_WORDS: readonly (readonly string[])[] = [['similar', 'to'], ['like']];

/** Whether `word` only joins the others. */
export function isJoiningWord(word: string): boolean {
	return JOINING_WORDS.has(word);
}

/** The kind of title `word` names, if it names one. */
export function kindOf(word: string): TitleKind | undefined {
	return KIND_WORDS.get(word);
}

/** The order `word` asks for, if it asks for one. */
export function sortOf(word: string): DiscoverSort | undefined {
	return SORT_WORDS.get(word);
}

/** The first and last day of the years `first` to `last`. */
function years(first: number, last: number): ReleasePeriod {
	return {
		from: v.parse(calendarDateSchema, `${String(first)}-01-01`),
		until: v.parse(calendarDateSchema, `${String(last)}-12-31`)
	};
}

const DECADE_NAMES: ReadonlyMap<string, number> = new Map([
	['fifties', 1950],
	['sixties', 1960],
	['seventies', 1970],
	['eighties', 1980],
	['nineties', 1990]
]);

/**
 * The period `word` names: a decade ("80s", "1980s", "eighties": 1980 to 1989; "00s", "2000s":
 * 2000 to 2009) or, when `yearsAllowed`, a year from 1900 to 2099 ("2019"). A year alone is more
 * likely a title ("1917", "2012"), so only a query with other words reads one.
 */
export function periodOf(word: string, yearsAllowed: boolean): ReleasePeriod | undefined {
	const named = DECADE_NAMES.get(word);
	if (named !== undefined) return years(named, named + 9);
	const decade = /^(19|20)?(\d)0s$/.exec(word);
	if (decade !== null) {
		const [, century, digit = '0'] = decade;
		const start =
			century === undefined
				? (Number(digit) >= 3 ? 1900 : 2000) + Number(digit) * 10
				: Number(`${century}${digit}0`);
		return years(start, start + 9);
	}
	if (yearsAllowed && /^(19|20)\d\d$/.test(word)) return years(Number(word), Number(word));
	return undefined;
}

/**
 * `words` split where they ask for titles like another one: the words before, and the title's
 * words after (`undefined` when they ask for none, or name no title after).
 */
export function splitLike(words: readonly string[]): {
	readonly before: readonly string[];
	readonly likeTitle: readonly string[] | undefined;
} {
	for (const [index] of words.entries()) {
		for (const marker of LIKE_WORDS) {
			const matches = marker.every((word, offset) => words[index + offset] === word);
			const title = words.slice(index + marker.length);
			if (matches && title.length > 0) {
				return { before: words.slice(0, index), likeTitle: title };
			}
		}
	}
	return { before: words, likeTitle: undefined };
}
