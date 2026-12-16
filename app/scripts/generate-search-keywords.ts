/**
 * Makes search understanding's keyword list, `static/search/keywords.json`, from TMDB's live API:
 * the keywords of TMDB's most popular movies and series (discover, by popularity, with enough
 * votes), kept when at least a few titles carry them, most used first. Every response is
 * validated; a rate-limited request waits as TMDB's `Retry-After` says and tries again. Run by
 * hand with `just generate-search-keywords`; the file is committed, and the app never builds it.
 * @module
 */

import { writeFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import * as v from 'valibot';
import { loadEnv } from 'vite';
import { tmdbIdSchema } from '#lib/catalog/ids.ts';
import { tmdbUrl, type TmdbRequest } from '#lib/catalog/tmdb-request.ts';
import { tmdbApiKeySchema } from '#lib/configuration/public-configuration.ts';
import { KEYWORDS_FORMAT, KEYWORDS_VERSION } from '#lib/search/embedding/tmdb-keywords.ts';

/** The discover pages read for each kind (20 titles a page). */
const PAGES = { movie: 75, tv: 35 } as const;

/** The votes a title needs to be read: fewer means TMDB's popularity says little. */
const MIN_VOTES = 50;

/** The titles a keyword must be on to be kept: rarer ones are mostly noise. */
const MIN_TITLES = 3;

/** The requests in flight at once, well within TMDB's rate limit. */
const CONCURRENT_REQUESTS = 6;

/** The tries of a rate-limited request before the script gives up. */
const MAX_ATTEMPTS = 5;

const appDirectory = new URL('../', import.meta.url);
const outputFile = new URL('static/search/keywords.json', appDirectory);

const tmdbApiKey = v.parse(
	tmdbApiKeySchema,
	loadEnv('development', appDirectory.pathname, 'PUBLIC_')['PUBLIC_TMDB_API_KEY']
);

const discoverSchema = v.object({ results: v.array(v.object({ id: tmdbIdSchema })) });

const keywordSchema = v.object({
	id: v.pipe(v.number(), v.safeInteger(), v.minValue(1)),
	name: v.string()
});
const movieKeywordsSchema = v.object({ keywords: v.array(keywordSchema) });
const seriesKeywordsSchema = v.object({ results: v.array(keywordSchema) });

type Kind = keyof typeof PAGES;

async function get<Schema extends v.GenericSchema>(
	request: TmdbRequest,
	schema: Schema
): Promise<v.InferOutput<Schema>> {
	for (let attempt = 1; ; attempt++) {
		const response = await fetch(tmdbUrl(request, tmdbApiKey));
		if (response.status === 429 && attempt < MAX_ATTEMPTS) {
			const seconds = Number(response.headers.get('Retry-After'));
			await wait((Number.isFinite(seconds) && seconds > 0 ? seconds : 1) * 1000);
			continue;
		}
		if (!response.ok) {
			throw new Error(`${request.path}: TMDB answered ${String(response.status)}`);
		}
		return v.parse(schema, await response.json());
	}
}

/** `work` applied to every item, `CONCURRENT_REQUESTS` at a time, results in the items' order. */
async function mapConcurrently<Item, Value>(
	items: readonly Item[],
	work: (item: Item) => Promise<Value>
): Promise<Value[]> {
	const results: Value[] = [];
	let next = 0;
	const worker = async (): Promise<void> => {
		while (next < items.length) {
			const index = next++;
			const item = items[index];
			if (item !== undefined) results[index] = await work(item);
		}
	};
	await Promise.all(Array.from({ length: CONCURRENT_REQUESTS }, worker));
	return results;
}

async function popularTitles(kind: Kind): Promise<number[]> {
	const pages = Array.from({ length: PAGES[kind] }, (_, index) => index + 1);
	const results = await mapConcurrently(pages, (page) =>
		get(
			{
				path: `/discover/${kind}`,
				parameters: {
					sort_by: 'popularity.desc',
					'vote_count.gte': String(MIN_VOTES),
					include_adult: 'false',
					page: String(page)
				}
			},
			discoverSchema
		)
	);
	// A title can move from one page to the next while they are read.
	return [...new Set(results.flatMap(({ results: titles }) => titles.map(({ id }) => id)))];
}

async function titleKeywords(
	kind: Kind,
	id: number
): Promise<readonly v.InferOutput<typeof keywordSchema>[]> {
	const path = `/${kind}/${String(id)}/keywords`;
	return kind === 'movie'
		? (await get({ path }, movieKeywordsSchema)).keywords
		: (await get({ path }, seriesKeywordsSchema)).results;
}

const counts = new Map<number, { name: string; titles: number }>();
for (const kind of ['movie', 'tv'] as const) {
	const titles = await popularTitles(kind);
	const keywordLists = await mapConcurrently(titles, (id) => titleKeywords(kind, id));
	for (const keywords of keywordLists) {
		for (const { id, name } of keywords) {
			const trimmed = name.trim();
			if (trimmed === '') continue;
			const count = counts.get(id);
			counts.set(id, { name: count?.name ?? trimmed, titles: (count?.titles ?? 0) + 1 });
		}
	}
	process.stdout.write(`read the keywords of ${String(titles.length)} ${kind} titles\n`);
}

const kept = [...counts]
	.filter(([, { titles }]) => titles >= MIN_TITLES)
	.sort(
		([firstId, first], [secondId, second]) => second.titles - first.titles || firstId - secondId
	);
// Written as Prettier formats it, one keyword per line, so `just lint` leaves it alone.
const lines = kept.map(([id, { name }]) => `\t\t[${String(id)}, ${JSON.stringify(name)}]`);
writeFileSync(
	outputFile,
	`{\n\t"format": ${JSON.stringify(KEYWORDS_FORMAT)},\n\t"version": ${String(KEYWORDS_VERSION)},\n\t"keywords": [\n${lines.join(',\n')}\n\t]\n}\n`
);
process.stdout.write(`wrote ${String(kept.length)} keywords to ${outputFile.pathname}\n`);
