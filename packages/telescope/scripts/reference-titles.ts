/**
 * The reference titles of the live checks, and which verified providers serve them: the provider
 * check (`check-providers.ts`) and the `crush.wasm` refresh (`update-crush-wasm.ts`) look them up.
 *
 * @module
 */
import type { Media } from '../src/index.ts';
import { fetchProviders, requestProviderReply } from '../src/stream-api.ts';
import { createStreamLookup } from '../src/streams.ts';
import { verifiedProviders } from '../src/verified-providers.ts';

/** A title the providers have carried for years, with its runtime on TMDB. */
export interface ReferenceTitle {
	readonly name: string;
	readonly media: Media;
	readonly runtimeSeconds: number;
}

/** Titles the providers have carried for years: a movie, a series episode, an anime episode. */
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
	}
];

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
		const options = { runtimeSeconds: title.runtimeSeconds };
		for await (const report of createStreamLookup(
			providers,
			title.media,
			options,
			requestProviderReply
		)) {
			if (report.status === 'available') serving.push(`${report.provider}: ${title.name}`);
		}
	}
	return serving.sort();
}
