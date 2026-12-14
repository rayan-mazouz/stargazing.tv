/**
 * Tests of the anime mapping's generation from the two lists, on entries written like
 * Anime-Lists' and Kometa's (their real cases, trimmed).
 *
 * @module
 */
import { describe, expect, it } from 'vitest';
import {
	mappingJson,
	mappingRowCount,
	mappingRows,
	readAnimeLists,
	readMalIds
} from '../scripts/anime-mapping-rows.ts';
import { createAnimeMapping } from '../src/anime-mapping.ts';

const ANIME_LISTS = `<?xml version="1.0" encoding="utf-8"?>
<anime-list>
  <anime anidbid="69" tvdbid="81797" defaulttvdbseason="a" episodeoffset="" tmdbtv="37854" tmdbseason="a" tmdboffset="" tmdbid="" imdbid="">
    <name>One Piece</name>
    <mapping-list>
      <mapping anidbseason="0" tvdbseason="0">;1-27;2-3;</mapping>
      <mapping anidbseason="1" tmdbseason="1" start="1" end="61" offset="0"/>
      <mapping anidbseason="1" tmdbseason="2" start="62" end="77" offset="-61"/>
    </mapping-list>
  </anime>
  <anime anidbid="13241" tvdbid="267440" defaulttvdbseason="3" episodeoffset="" tmdbtv="1429" tmdbseason="3" tmdboffset="" tmdbid="" imdbid="">
    <name>Shingeki no Kyojin (2018)</name>
  </anime>
  <anime anidbid="14444" tvdbid="267440" defaulttvdbseason="3" episodeoffset="12" tmdbtv="1429" tmdbseason="3" tmdboffset="12" tmdbid="" imdbid="">
    <name>Shingeki no Kyojin (2019)</name>
  </anime>
  <anime anidbid="9980" tvdbid="114801" defaulttvdbseason="a" episodeoffset="175" tmdbtv="46261" tmdbseason="a" tmdboffset="" tmdbid="" imdbid="">
    <name>Fairy Tail (2014)</name>
  </anime>
  <anime anidbid="377" tvdbid="76703" defaulttvdbseason="1" episodeoffset="" tmdbtv="45790" tmdbseason="1" tmdboffset="" tmdbid="" imdbid="">
    <name>Double episodes</name>
    <mapping-list>
      <mapping anidbseason="1" tmdbseason="1">;1-1+2;2-0;</mapping>
    </mapping-list>
  </anime>
  <anime anidbid="11829" tvdbid="" defaulttvdbseason="" episodeoffset="" tmdbtv="" tmdbseason="" tmdboffset="" tmdbid="372058" imdbid="tt5311514">
    <name>Kimi no Na wa.</name>
  </anime>
  <anime anidbid="500" tvdbid="" defaulttvdbseason="" episodeoffset="" tmdbtv="" tmdbseason="" tmdboffset="" tmdbid="999" imdbid="">
    <name>One movie, two entries</name>
  </anime>
  <anime anidbid="501" tvdbid="" defaulttvdbseason="" episodeoffset="" tmdbtv="" tmdbseason="" tmdboffset="" tmdbid="999" imdbid="">
    <name>One movie, two entries: the second</name>
  </anime>
  <anime anidbid="9826" tvdbid="267440" defaulttvdbseason="0" episodeoffset="" tmdbtv="1429" tmdbseason="0" tmdboffset="" tmdbid="" imdbid="">
    <name>Several MyAnimeList entries</name>
  </anime>
  <anime anidbid="777" tvdbid="1" defaulttvdbseason="1" episodeoffset="" tmdbtv="5555" tmdbseason="1" tmdboffset="" tmdbid="" imdbid="">
    <name>No MyAnimeList id</name>
  </anime>
</anime-list>
`;

const ANIME_IDS = JSON.stringify({
	'69': { tvdb_id: 81797, mal_id: 21, anilist_id: 21 },
	'13241': { mal_id: 35760 },
	'14444': { mal_id: 38524 },
	'9980': { mal_id: 22043 },
	'377': { mal_id: 1000 },
	'11829': { mal_id: 32281 },
	'500': { mal_id: 1 },
	'501': { mal_id: 2 },
	'9826': { mal_id: '18397,25781,36106' },
	'777': { mal_id: null }
});

/** The rows the lists above give. */
function rows(): ReturnType<typeof mappingRows> {
	const entries = readAnimeLists(ANIME_LISTS);
	const malIds = readMalIds(ANIME_IDS);
	if (!entries.ok || !malIds.ok) expect.unreachable('the lists must read');
	return mappingRows(entries.value, malIds.value);
}

describe('mappingJson', () => {
	it('writes the unambiguous rows, sorted, one a line', () => {
		expect(mappingJson(rows())).toBe(
			[
				'{',
				'\t"movies": [',
				'\t\t[372058, 32281]',
				'\t],',
				'\t"seasons": [',
				'\t\t[1429, 3, 0, 35760],',
				'\t\t[1429, 3, 12, 38524],',
				'\t\t[45790, 1, 0, 1000]',
				'\t],',
				'\t"absolute": [',
				'\t\t[37854, 0, 21],',
				'\t\t[46261, 175, 22043]',
				'\t],',
				'\t"episodes": [',
				'\t\t[37854, 1, 1, 61, 21, 1],',
				'\t\t[37854, 2, 1, 16, 21, 62],',
				'\t\t[45790, 1, 1, 1, 1000, 1],',
				'\t\t[45790, 1, 2, 2, 1000, 1]',
				'\t]',
				'}',
				''
			].join('\n')
		);
	});

	it('counts its rows', () => {
		expect(mappingRowCount(mappingJson(rows()))).toBe(10);
	});

	it('writes what the lookup reads', () => {
		const mapping = createAnimeMapping(JSON.parse(mappingJson(rows())));
		expect(mapping.movies.get(372058)).toBe(32281);
	});
});

describe('reading the lists', () => {
	it('refuses lists that aren’t theirs', () => {
		expect(readAnimeLists('<html></html>').ok).toBe(false);
		expect(readAnimeLists('<anime-list></anime-list>').ok).toBe(false);
		// Cut short: the closing tag is missing.
		expect(readAnimeLists(ANIME_LISTS.slice(0, ANIME_LISTS.indexOf('</anime-list>'))).ok).toBe(
			false
		);
		expect(readMalIds('not json').ok).toBe(false);
		expect(readMalIds('{"x": {}}').ok).toBe(false);
	});
});
