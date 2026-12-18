/**
 * Betelgeuse, one of telescope's own providers: Moviez's French-dubbed streams (`moviez.ts`),
 * Uqload's HLS, from 360p to 1080p depending on the file, with the original audio as a second
 * track on some (Moviez's `multi` version).
 *
 * Moviez knows titles by their TMDB id, so Betelgeuse is asked for every movie and episode but
 * specials (season 0), which Moviez doesn't number.
 *
 * @module
 */
import type { Media } from './media.ts';
import { fetchMoviezPlaylist, fetchMoviezToken } from './moviez.ts';
import type { OwnProviderContext, OwnProviders } from './own-providers.ts';
import { providerFailure, type ProviderResult } from './provider-failure.ts';
import type { ProviderReply } from './provider-reply.ts';
import type { Provider } from './stream-api.ts';
import type { StreamHostFetch } from './stream-hosts.ts';

/** Betelgeuse's name, a star's like the stream API's providers. */
export const BETELGEUSE = 'Betelgeuse';

/** The language of Betelgeuse's streams: they all carry the French dub. */
const FRENCH = 'fr';

/**
 * Betelgeuse, as a lookup lists it: Uqload serves 1080p at most. Tier two: its streams are
 * French, which a player plays only when asked to.
 */
const BETELGEUSE_PROVIDER: Provider = Object.freeze({
	name: BETELGEUSE,
	supports4k: false,
	siteStatus: 'ok',
	audio: undefined,
	versionOf: undefined,
	language: FRENCH,
	tier: 2
});

/** Betelgeuse, when it can be asked for `media`: anything but a special. */
export function betelgeuseProviders(media: Media, context: OwnProviderContext): OwnProviders {
	if (media.kind === 'episode' && media.season === 0) return { providers: [], request: notOwn };
	return {
		providers: [BETELGEUSE_PROVIDER],
		request: (provider, requested, signal) =>
			provider === BETELGEUSE
				? requestBetelgeuseReply(requested, context.fetch, signal)
				: notOwn(provider)
	};
}

function notOwn(provider: string): Promise<ProviderResult<ProviderReply>> {
	return Promise.resolve(providerFailure('failed', `${provider} is not Betelgeuse`));
}

/**
 * Asks Moviez for `media`: its player page's token, then the playlist it plays. Its reply's
 * thumbnail index is left out: one picture every few minutes (every 5 min 48 s on a 2 h 25
 * movie) shows nothing of where a seek lands.
 *
 * Fails as `fetchMoviezToken` and `fetchMoviezPlaylist` do.
 */
export async function requestBetelgeuseReply(
	media: Media,
	fetch: StreamHostFetch,
	signal: AbortSignal
): Promise<ProviderResult<ProviderReply>> {
	const token = await fetchMoviezToken(fetch, media, signal);
	if (!token.ok) return token;
	const playlist = await fetchMoviezPlaylist(fetch, token.value, signal);
	if (!playlist.ok) return playlist;
	return {
		ok: true,
		value: {
			url: playlist.value,
			format: 'hls',
			headerSet: 'moviez',
			captions: [],
			thumbnailsUrl: undefined,
			thumbnails: [],
			chaptersUrl: undefined,
			audio: undefined,
			// Both versions carry the French dub. A `multi` file with the original audio too lists
			// both as separate renditions, which name their own languages.
			language: FRENCH,
			skipTimes: undefined,
			matchedByName: false
		}
	};
}
