/**
 * Regenerates the anime mapping Vega looks titles up with (`src/anime-mapping.json`: TMDB's
 * movies, and its series' seasons and episodes, to MyAnimeList's ids and episode numbers), from
 * two lists the anime community keeps on GitHub, so the library makes no request for it at run
 * time. Daily maintenance runs it every day and ships a change as a hotfix; the output depends
 * only on the lists' content, written in a stable order, so it changes only when a mapping does.
 *
 *   just update-anime-mapping
 *
 * Exits with code 1, writing nothing, when a list can't be downloaded or read.
 *
 * - Anime-Lists' `anime-list-master.xml` maps each AniDB entry to a TMDB series (`tmdbtv`), the
 *   season its episodes are in (`tmdbseason`, `a` when TMDB numbers them across seasons) and
 *   their offset there (`tmdboffset`: TMDB's episode is AniDB's plus it), or to a TMDB movie
 *   (`tmdbid`), with `<mapping>` lines for episodes that don't follow (ranges with an offset,
 *   or `;anidb-tmdb;` pairs).
 * - Kometa's `anime_ids.json` maps each AniDB entry to its MyAnimeList id.
 *
 * A MyAnimeList entry numbers its episodes as AniDB's (regular episodes, from 1), so an AniDB
 * episode is the same MyAnimeList episode. AniDB's specials (its season 0) aren't mapped: they
 * are separate entries on MyAnimeList. A TMDB title or season that two MyAnimeList entries claim
 * in the same way is left out, since nothing tells which is right.
 *
 * @module
 */
import { writeFileSync } from 'node:fs';
import { errorMessage } from '../src/http.ts';
import { failure, success, type Result } from '../src/result.ts';
import { mappingJson, mappingRows, readAnimeLists, readMalIds } from './anime-mapping-rows.ts';

const ANIME_LISTS_URL =
	'https://raw.githubusercontent.com/Anime-Lists/anime-lists/master/anime-list-master.xml';
const ANIME_IDS_URL =
	'https://raw.githubusercontent.com/Kometa-Team/Anime-IDs/master/anime_ids.json';
const OUTPUT_PATH = new URL('../src/anime-mapping.json', import.meta.url);

/** Largest list accepted (Anime-Lists' was 3.5 MB in December 2026). */
const MAX_LIST_BYTES = 64 * 1024 * 1024;

/** Downloads a list's text. */
async function download(url: string): Promise<Result<string>> {
	let response: Response;
	try {
		response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
	} catch (error) {
		return failure('network', `${url}: ${errorMessage(error)}`);
	}
	if (!response.ok) {
		return failure('upstream', `${url}: HTTP ${String(response.status)}`, response.status);
	}
	const text = await response.text();
	if (text.length > MAX_LIST_BYTES) return failure('invalidResponse', `${url}: too large`);
	return success(text);
}

const [lists, ids] = await Promise.all([download(ANIME_LISTS_URL), download(ANIME_IDS_URL)]);
if (!lists.ok || !ids.ok) {
	for (const result of [lists, ids]) {
		if (!result.ok) process.stdout.write(`Not updated: ${result.error.message}\n`);
	}
	process.exitCode = 1;
} else {
	const malIds = readMalIds(ids.value);
	const entries = readAnimeLists(lists.value);
	if (!malIds.ok || !entries.ok) {
		for (const result of [malIds, entries]) {
			if (!result.ok) process.stdout.write(`Not updated: ${result.error.message}\n`);
		}
		process.exitCode = 1;
	} else {
		const rows = mappingRows(entries.value, malIds.value);
		const output = mappingJson(rows);
		writeFileSync(OUTPUT_PATH, output);
		process.stdout.write(
			`Wrote ${OUTPUT_PATH.pathname}: ${String(rows.movies.size)} movies, ${String(rows.seasons.size)} seasons, ${String(rows.absolute.size)} absolute runs, ${String(rows.episodes.size)} episode ranges\n`
		);
	}
}
