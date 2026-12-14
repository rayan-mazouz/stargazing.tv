/**
 * The anime mapping's rows (`src/anime-mapping.json`), from the two lists
 * `update-anime-mapping.ts` downloads: reading Anime-Lists' XML and Kometa's JSON, and writing
 * the rows in a stable order, one a line, as Prettier writes them. Pure, so it is tested alone.
 * See `update-anime-mapping.ts` for what the lists say and how they are read.
 *
 * @module
 */
import * as v from 'valibot';
import { failure, success, type Result } from '../src/result.ts';

/** A positive or zero whole number, as the lists write them. */
const NUMBER_PATTERN = /^\d{1,9}$/;

/** A signed whole number (an offset). */
const OFFSET_PATTERN = /^-?\d{1,9}$/;

/** One AniDB entry of Anime-Lists, with the attributes and mapping lines this script reads. */
export interface AnimeListEntry {
	readonly anidbId: string;
	readonly attributes: ReadonlyMap<string, string>;
	readonly mappings: readonly {
		readonly attributes: ReadonlyMap<string, string>;
		readonly text: string;
	}[];
}

/** The mapping's rows, before they are written (see `src/anime-mapping.ts` for each one). */
export interface MappingRows {
	readonly movies: Map<number, Set<number>>;
	readonly seasons: Map<string, Set<number>>;
	readonly absolute: Map<string, Set<number>>;
	readonly episodes: Set<string>;
}

/** Kometa's entries: AniDB id to `{ mal_id }`, a number, a comma-separated list, or nothing. */
const AnimeIdsSchema = v.record(
	v.pipe(v.string(), v.regex(NUMBER_PATTERN)),
	v.object({ mal_id: v.nullish(v.union([v.number(), v.string()])) })
);

/** Each AniDB id with exactly one MyAnimeList id. */
export function readMalIds(text: string): Result<ReadonlyMap<string, number>> {
	let json: unknown;
	try {
		json = JSON.parse(text);
	} catch {
		return failure('invalidResponse', 'anime_ids.json is not JSON');
	}
	const parsed = v.safeParse(AnimeIdsSchema, json);
	if (!parsed.success) return failure('invalidResponse', 'anime_ids.json has an unknown shape');
	const malIds = new Map<string, number>();
	for (const [anidbId, { mal_id: malId }] of Object.entries(parsed.output)) {
		const single = typeof malId === 'number' ? String(malId) : malId?.trim();
		if (single !== undefined && NUMBER_PATTERN.test(single) && Number(single) > 0) {
			malIds.set(anidbId, Number(single));
		}
	}
	return success(malIds);
}

/** The attributes of an XML start tag, `name="value"`, their entities decoded. */
function attributesOf(tag: string): ReadonlyMap<string, string> {
	const attributes = new Map<string, string>();
	for (const [, name = '', value = ''] of tag.matchAll(/([A-Za-z_][\w.-]*)="([^"]*)"/g)) {
		attributes.set(name, decodeEntities(value));
	}
	return attributes;
}

function decodeEntities(value: string): string {
	return value
		.replaceAll('&lt;', '<')
		.replaceAll('&gt;', '>')
		.replaceAll('&quot;', '"')
		.replaceAll('&apos;', "'")
		.replaceAll('&amp;', '&');
}

/**
 * Anime-Lists' entries. The file is one flat list of `<anime>` elements, each with a `<name>` and
 * an optional `<mapping-list>` of `<mapping>` elements, which this reads with a few patterns
 * rather than an XML parser (none is in the workspace).
 */
export function readAnimeLists(text: string): Result<readonly AnimeListEntry[]> {
	if (!text.includes('<anime-list>') || !text.trimEnd().endsWith('</anime-list>')) {
		return failure('invalidResponse', 'anime-list-master.xml is not a whole <anime-list>');
	}
	const entries: AnimeListEntry[] = [];
	for (const [, tag = '', body = ''] of text.matchAll(
		/<anime\s([^>]*?)(?:\/>|>([\s\S]*?)<\/anime>)/g
	)) {
		const attributes = attributesOf(tag);
		const anidbId = attributes.get('anidbid') ?? '';
		if (!NUMBER_PATTERN.test(anidbId)) continue;
		const mappings = [...body.matchAll(/<mapping\s([^>]*?)(?:\/>|>([^<]*)<\/mapping>)/g)].map(
			([, mappingTag = '', mappingText = '']) => ({
				attributes: attributesOf(mappingTag),
				text: mappingText
			})
		);
		entries.push({ anidbId, attributes, mappings });
	}
	if (entries.length === 0) {
		return failure('invalidResponse', 'anime-list-master.xml lists no anime');
	}
	return success(entries);
}

/** A whole number attribute, or `undefined` when it is missing or isn't one. */
function numberOf(attributes: ReadonlyMap<string, string>, name: string): number | undefined {
	const value = attributes.get(name) ?? '';
	return NUMBER_PATTERN.test(value) ? Number(value) : undefined;
}

/** A signed offset attribute; an empty one is 0. */
function offsetOf(attributes: ReadonlyMap<string, string>, name: string): number | undefined {
	const value = attributes.get(name) ?? '';
	if (value === '') return 0;
	return OFFSET_PATTERN.test(value) ? Number(value) : undefined;
}

function addTo<Key>(map: Map<Key, Set<number>>, key: Key, malId: number): void {
	const set = map.get(key) ?? new Set();
	set.add(malId);
	map.set(key, set);
}

/** Every row the lists give, before ambiguous ones are left out. */
export function mappingRows(
	entries: readonly AnimeListEntry[],
	malIds: ReadonlyMap<string, number>
): MappingRows {
	const rows: MappingRows = {
		movies: new Map(),
		seasons: new Map(),
		absolute: new Map(),
		episodes: new Set()
	};
	for (const entry of entries) {
		const malId = malIds.get(entry.anidbId);
		if (malId === undefined) continue;
		const movie = numberOf(entry.attributes, 'tmdbid');
		if (movie !== undefined && movie > 0) addTo(rows.movies, movie, malId);
		const series = numberOf(entry.attributes, 'tmdbtv');
		if (series === undefined || series === 0) continue;
		addSeriesRows(rows, entry, series, malId);
	}
	return rows;
}

/** The rows of one AniDB entry of a TMDB series. */
function addSeriesRows(
	rows: MappingRows,
	entry: AnimeListEntry,
	series: number,
	malId: number
): void {
	const { attributes } = entry;
	const season = attributes.get('tmdbseason') ?? '';
	if (season === 'a') {
		// TMDB numbers this entry's episodes across its seasons. Without an offset of its own,
		// TheTVDB's absolute one stands: both count every episode of the series in order.
		const tmdbOffset = attributes.get('tmdboffset') ?? '';
		const offset =
			tmdbOffset === '' && attributes.get('defaulttvdbseason') === 'a'
				? offsetOf(attributes, 'episodeoffset')
				: offsetOf(attributes, 'tmdboffset');
		if (offset !== undefined && offset >= 0) {
			addTo(rows.absolute, `${String(series)},${String(offset)}`, malId);
		}
	} else if (NUMBER_PATTERN.test(season)) {
		const offset = offsetOf(attributes, 'tmdboffset');
		if (offset !== undefined && offset >= 0) {
			addTo(rows.seasons, `${String(series)},${season},${String(offset)}`, malId);
		}
	}
	for (const mapping of entry.mappings) {
		// Only the entry's regular episodes; the rest (its specials, TheTVDB's lines) aren't TMDB's.
		if (mapping.attributes.get('anidbseason') !== '1') continue;
		const tmdbSeason = numberOf(mapping.attributes, 'tmdbseason');
		if (tmdbSeason === undefined) continue;
		const prefix = `${String(series)},${String(tmdbSeason)}`;
		const start = numberOf(mapping.attributes, 'start');
		const end = numberOf(mapping.attributes, 'end');
		const offset = offsetOf(mapping.attributes, 'offset');
		if (start !== undefined && end !== undefined && offset !== undefined && start >= 1) {
			if (start + offset >= 1 && end >= start) {
				rows.episodes.add(
					`${prefix},${String(start + offset)},${String(end + offset)},${String(malId)},${String(start)}`
				);
			}
		}
		for (const [, anidbEpisode = '', tmdbEpisodes = ''] of mapping.text.matchAll(
			/;(\d{1,9})-([\d+]{1,64})(?=;)/g
		)) {
			for (const tmdbEpisode of tmdbEpisodes.split('+')) {
				if (!NUMBER_PATTERN.test(tmdbEpisode) || Number(tmdbEpisode) === 0) continue;
				if (Number(anidbEpisode) === 0) continue;
				rows.episodes.add(
					`${prefix},${tmdbEpisode},${tmdbEpisode},${String(malId)},${anidbEpisode}`
				);
			}
		}
	}
}

/** The numbers of a row's key. */
function numbersOf(key: string): number[] {
	return key.split(',').map(Number);
}

/** Orders rows by their numbers, one after the other. */
function compareRows(first: readonly number[], second: readonly number[]): number {
	for (let index = 0; index < first.length; index++) {
		const difference = (first[index] ?? 0) - (second[index] ?? 0);
		if (difference !== 0) return difference;
	}
	return 0;
}

/** The rows whose key one MyAnimeList entry claims alone, each followed by its id. */
function unambiguous<Key>(
	map: ReadonlyMap<Key, ReadonlySet<number>>,
	numbers: (key: Key) => number[]
): number[][] {
	const rows: number[][] = [];
	for (const [key, malIds] of map) {
		const [malId] = malIds;
		if (malIds.size === 1 && malId !== undefined) rows.push([...numbers(key), malId]);
	}
	return rows.sort(compareRows);
}

/** How many rows a mapping's JSON (`mappingJson`'s output) holds: one a line. */
export function mappingRowCount(json: string): number {
	return json.split('\n').filter((line) => line.startsWith('\t\t[')).length;
}

/** The mapping as JSON, one row a line, as Prettier writes it. */
export function mappingJson(rows: MappingRows): string {
	const sections: [string, number[][]][] = [
		['movies', unambiguous(rows.movies, (movie) => [movie])],
		['seasons', unambiguous(rows.seasons, numbersOf)],
		['absolute', unambiguous(rows.absolute, numbersOf)],
		['episodes', [...rows.episodes].map(numbersOf).sort(compareRows)]
	];
	const written = sections.map(
		([name, list]) =>
			`\t"${name}": [\n${list.map((row) => `\t\t[${row.join(', ')}]`).join(',\n')}\n\t]`
	);
	return `{\n${written.join(',\n')}\n}\n`;
}
