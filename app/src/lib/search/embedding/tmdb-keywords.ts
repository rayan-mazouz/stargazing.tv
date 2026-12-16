/**
 * The list of TMDB keywords search can match a query to (`static/search/keywords.json`), made by
 * `scripts/generate-search-keywords.ts` from the keywords of TMDB's most popular titles, most
 * used first. Validated in full when read: its format name and version, then every keyword.
 * @module
 */

import * as v from 'valibot';
import { failure, success, type Result } from '#lib/result.ts';

/** The format name the file carries. */
export const KEYWORDS_FORMAT = 'stargazing-search-keywords';

/** The only version of the file this app writes and reads. */
export const KEYWORDS_VERSION = 0;

/** A TMDB keyword, such as "time travel". */
export interface TmdbKeyword {
	/** TMDB's id of the keyword. */
	readonly id: number;
	/** Its name, as TMDB writes it. */
	readonly name: string;
}

const versionSchema = v.object({
	format: v.literal(KEYWORDS_FORMAT),
	version: v.pipe(v.number(), v.safeInteger())
});

const keywordSchema = v.pipe(
	v.tuple([
		v.pipe(v.number(), v.safeInteger(), v.minValue(1)),
		v.pipe(
			v.string(),
			v.nonEmpty(),
			v.check((name) => name === name.trim(), 'a keyword name is trimmed')
		)
	]),
	v.transform(([id, name]): TmdbKeyword => ({ id, name }))
);

const keywordListSchema = v.object({
	format: v.literal(KEYWORDS_FORMAT),
	version: v.literal(KEYWORDS_VERSION),
	keywords: v.pipe(
		v.array(keywordSchema),
		v.check(
			(keywords) => new Set(keywords.map(({ id }) => id)).size === keywords.length,
			'each keyword is listed once'
		)
	)
});

/** The keywords in `data` (the file's parsed JSON), or why they can't be read. */
export function parseKeywordList(data: unknown): Result<readonly TmdbKeyword[], string> {
	const version = v.safeParse(versionSchema, data);
	if (!version.success) return failure('the file is not a keyword list');
	if (version.output.version !== KEYWORDS_VERSION) {
		return failure(
			`the keyword list is version ${String(version.output.version)}, and this app reads version ${String(KEYWORDS_VERSION)}`
		);
	}
	const list = v.safeParse(keywordListSchema, data);
	return list.success ? success(list.output.keywords) : failure('the keyword list is invalid');
}
