/**
 * The reference titles of the live checks, and which verified providers serve them: the provider
 * check (`check-providers.ts`) and the `crush.wasm` refresh (`update-crush-wasm.ts`) look them up.
 *
 * @module
 */
import type { EpisodePlace, Media, StreamLookup, TitleHints } from '../src/index.ts';
import { OWN_PROVIDER_NAMES, withOwnProviders } from '../src/own-providers.ts';
import { fetchProviders, requestProviderReply, type Provider } from '../src/stream-api.ts';
import { createStreamLookup, ownProviderFamilies } from '../src/streams.ts';
import * as vega from '../src/vega.ts';
import { verifiedProviders } from '../src/verified-providers.ts';

/**
 * A title the providers have carried for years, with its runtime and names on TMDB (Rigel and
 * Capella find titles by name), and for an episode of a long anime, where it stands among the
 * series' seasons (`LookupOptions.episodePlace`).
 */
export interface ReferenceTitle {
	readonly name: string;
	readonly media: Media;
	readonly runtimeSeconds: number;
	readonly title: TitleHints;
	readonly episodePlace?: EpisodePlace;
}

/**
 * Titles the providers have carried for years: two movies, series episodes, and two anime episodes,
 * of which One Piece's is found on Vega through the anime mapping's per-season runs (MyAnimeList's
 * episode 593, anisuge.tv's `one-piece-odmau/ep-593`). Squid Game's carries five languages' audio
 * on Rigel; Sweet Home is on Capella (KissKH has Asian titles only), which names its seasons
 * "Sweet Home Season 1" to "Season 3". Many Korean titles make Polaris `outdated` (segments in a
 * format it doesn't read, December 2026), which would fail the check every day: Sweet Home isn't
 * on Polaris. Intouchables, a French movie, is for the French providers: Betelgeuse serves every
 * title but One Piece, Deneb the movies and series, Spica only Inception and Intouchables (miaw.tv
 * lists few Sharecloudy files, and their hosts lose some: miaw.tv's copy then plays).
 */
export const REFERENCE_TITLES: readonly ReferenceTitle[] = [
	{
		name: 'Inception (movie)',
		media: { kind: 'movie', tmdbId: 27205 },
		runtimeSeconds: 148 * 60,
		title: { name: 'Inception', originalName: 'Inception', year: 2010, countries: ['GB', 'US'] }
	},
	{
		name: 'Intouchables (French movie)',
		media: { kind: 'movie', tmdbId: 77338 },
		runtimeSeconds: 112 * 60,
		title: {
			name: 'The Intouchables',
			originalName: 'Intouchables',
			year: 2011,
			countries: ['FR']
		}
	},
	{
		name: 'Breaking Bad S1E1 (TV)',
		media: { kind: 'episode', tmdbId: 1396, season: 1, episode: 1 },
		runtimeSeconds: 58 * 60,
		title: { name: 'Breaking Bad', originalName: 'Breaking Bad', year: 2008, countries: ['US'] }
	},
	{
		name: 'Squid Game S1E1 (TV)',
		media: { kind: 'episode', tmdbId: 93405, season: 1, episode: 1 },
		runtimeSeconds: 61 * 60,
		title: { name: 'Squid Game', originalName: '오징어 게임', year: 2021, countries: ['KR'] }
	},
	{
		name: 'Sweet Home S1E1 (TV)',
		media: { kind: 'episode', tmdbId: 96648, season: 1, episode: 1 },
		runtimeSeconds: 50 * 60,
		title: { name: 'Sweet Home', originalName: '스위트홈', year: 2020, countries: ['KR'] }
	},
	{
		name: 'Frieren S1E1 (anime)',
		media: { kind: 'episode', tmdbId: 209867, season: 1, episode: 1 },
		runtimeSeconds: 25 * 60,
		title: {
			name: "Frieren: Beyond Journey's End",
			originalName: '葬送のフリーレン',
			year: 2023,
			countries: ['JP']
		}
	},
	{
		// TMDB numbers One Piece's episodes across seasons: its season 15 runs from 581.
		name: 'One Piece S15E593 (anime)',
		media: { kind: 'episode', tmdbId: 37854, season: 15, episode: 593 },
		runtimeSeconds: 24 * 60,
		title: { name: 'One Piece', originalName: 'ワンピース', year: 1999, countries: ['JP'] },
		episodePlace: { inSeason: 13, acrossSeasons: 593 }
	}
];

/**
 * Looks `title` up on `listed` (the stream API's providers to ask) and on telescope's own that may
 * have it, as `findStreams` does.
 */
export function lookUpReferenceTitle(
	listed: readonly Provider[],
	title: Pick<ReferenceTitle, 'media' | 'runtimeSeconds' | 'episodePlace'> & {
		readonly title?: TitleHints;
	}
): StreamLookup {
	const options = {
		runtimeSeconds: title.runtimeSeconds,
		...(title.title === undefined ? {} : { title: title.title }),
		...(title.episodePlace === undefined ? {} : { episodePlace: title.episodePlace })
	};
	const families = ownProviderFamilies(title.media, options, vega);
	return createStreamLookup(
		[...listed, ...families.flatMap((family) => family.providers)],
		title.media,
		options,
		withOwnProviders(requestProviderReply, families)
	);
}

/**
 * The verified providers serving each reference title with the bundled `crush.wasm`, as
 * `provider: title` lines, sorted. Empty when the provider list can't be read.
 */
export async function servingProviders(): Promise<readonly string[]> {
	const listed = await fetchProviders(undefined);
	if (!listed.ok) return [];
	const providers = verifiedProviders(listed.value);
	const serving: string[] = [];
	for (const title of REFERENCE_TITLES) {
		for await (const report of lookUpReferenceTitle(providers, title)) {
			// telescope's own providers don't use the stream API: its crush.wasm changes nothing for them.
			if (report.status === 'available' && !OWN_PROVIDER_NAMES.includes(report.provider)) {
				serving.push(`${report.provider}: ${title.name}`);
			}
		}
	}
	return serving.sort();
}
