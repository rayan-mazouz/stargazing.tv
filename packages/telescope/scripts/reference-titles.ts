/**
 * The reference titles of the live checks, and which verified providers serve them: the provider
 * check (`check-providers.ts`) and the `crush.wasm` refresh (`update-crush-wasm.ts`) look them up.
 *
 * @module
 */
import type { Media, StreamLookup } from '../src/index.ts';
import { fetchProviders, requestProviderReply, type Provider } from '../src/stream-api.ts';
import { globalStreamHostFetch } from '../src/stream-hosts.ts';
import { createStreamLookup } from '../src/streams.ts';
import { bundledAnimeMapping, isVegaProvider, vegaProvidersFor, withVega } from '../src/vega.ts';
import { verifiedProviders } from '../src/verified-providers.ts';

/**
 * A title the providers have carried for years, with its runtime on TMDB, and for an episode of a
 * long anime, its number across the series' seasons (`LookupOptions.absoluteEpisode`).
 */
export interface ReferenceTitle {
	readonly name: string;
	readonly media: Media;
	readonly runtimeSeconds: number;
	readonly absoluteEpisode?: number;
}

/**
 * Titles the providers have carried for years: a movie, a series episode, and two anime episodes,
 * of which One Piece's is found on Vega through the anime mapping's per-season runs (MyAnimeList's
 * episode 593, anisuge.tv's `one-piece-odmau/ep-593`).
 */
export const REFERENCE_TITLES: readonly ReferenceTitle[] = [
	{
		name: 'Inception (movie)',
		media: { kind: 'movie', tmdbId: 27205 },
		runtimeSeconds: 148 * 60
	},
	{
		name: 'Breaking Bad S1E1 (TV)',
		media: { kind: 'episode', tmdbId: 1396, season: 1, episode: 1 },
		runtimeSeconds: 58 * 60
	},
	{
		name: 'Frieren S1E1 (anime)',
		media: { kind: 'episode', tmdbId: 209867, season: 1, episode: 1 },
		runtimeSeconds: 25 * 60
	},
	{
		name: 'One Piece S15E13 (anime)',
		media: { kind: 'episode', tmdbId: 37854, season: 15, episode: 13 },
		runtimeSeconds: 24 * 60,
		absoluteEpisode: 593
	}
];

/**
 * Looks `title` up on `listed` (the stream API's providers to ask) and on Vega's when the anime
 * mapping knows it, as `findStreams` does.
 */
export function lookUpReferenceTitle(
	listed: readonly Provider[],
	title: Pick<ReferenceTitle, 'media' | 'runtimeSeconds' | 'absoluteEpisode'>
): StreamLookup {
	const mapping = bundledAnimeMapping();
	const request = withVega(requestProviderReply, {
		mapping,
		fetch: globalStreamHostFetch,
		absoluteEpisode: title.absoluteEpisode
	});
	return createStreamLookup(
		[...listed, ...vegaProvidersFor(title.media, mapping)],
		title.media,
		{ runtimeSeconds: title.runtimeSeconds },
		request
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
			// Vega's don't use the stream API, so its crush.wasm changes nothing for them.
			if (report.status === 'available' && !isVegaProvider(report.provider)) {
				serving.push(`${report.provider}: ${title.name}`);
			}
		}
	}
	return serving.sort();
}
