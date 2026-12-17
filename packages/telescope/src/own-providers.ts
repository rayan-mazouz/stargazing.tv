/**
 * telescope's own providers, beside the stream API's: Vega and Vega Dub (`vega.ts`), Rigel
 * (`rigel.ts`), Capella (`capella.ts`), Betelgeuse (`betelgeuse.ts`), Deneb and Spica
 * (`miaw-providers.ts`). Each family says which of its providers may have a movie or episode, and
 * asks them; a lookup lists them after the stream API's and sends each request to its family.
 *
 * @module
 */
import type { EpisodePlace, TitleHints } from './media.ts';
import type { RequestReply } from './provider-reply.ts';
import type { Provider } from './stream-api.ts';
import type { StreamHostFetch } from './stream-hosts.ts';

/** What the own providers' requests need beside the provider and the media. */
export interface OwnProviderContext {
	/** Requests the services and files that need headers a page can't send. */
	readonly fetch: StreamHostFetch;
	/** Where an episode stands among its series' numbered seasons (see `LookupOptions`). */
	readonly episodePlace: EpisodePlace | undefined;
	/** The title's names, year and countries, for the providers that search by name. */
	readonly title: TitleHints | undefined;
	/** The movie's or episode's runtime on TMDB, in seconds; `undefined` when unknown. */
	readonly runtime: number | undefined;
}

/** A family of own providers for one movie or episode: those that may have it, and how to ask them. */
export interface OwnProviders {
	/** In the order a lookup lists them; empty when none may have it. */
	readonly providers: readonly Provider[];
	/** Asks one of `providers`. */
	readonly request: RequestReply;
}

/**
 * One request for every provider of a lookup: each own provider's goes to its family, the rest
 * to `requestStreamApiReply`.
 */
export function withOwnProviders(
	requestStreamApiReply: RequestReply,
	families: readonly OwnProviders[]
): RequestReply {
	return (provider, media, signal) => {
		const family = families.find((candidate) =>
			candidate.providers.some(({ name }) => name === provider)
		);
		return (family?.request ?? requestStreamApiReply)(provider, media, signal);
	};
}

/** The names of every own provider, which the stream API must never list (see the live check). */
export const OWN_PROVIDER_NAMES: readonly string[] = Object.freeze([
	'Vega',
	'Vega Dub',
	'Rigel',
	'Capella',
	'Betelgeuse',
	'Deneb',
	'Spica'
]);
