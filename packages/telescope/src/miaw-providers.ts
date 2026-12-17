/**
 * Deneb and Spica, telescope's own providers from miaw.tv's API (`miaw.ts`), both French-dubbed:
 * Deneb is BlinkFlux's MP4 files (1080p, H.264 or HEVC, read as HLS, see `progressive-mp4.ts`),
 * Spica the Sharecloudy host's HLS (1080p H.264).
 *
 * miaw.tv knows titles by their TMDB id, so both are asked for every movie and episode but
 * specials (season 0), which miaw.tv doesn't list. One `/api/watch` request per lookup serves
 * both (`sharedRequest`).
 *
 * @module
 */
import type { Media } from './media.ts';
import {
	fetchMiawPlayers,
	fetchMiawSharecloudyPlaylist,
	fetchSharecloudyPlaylistUrl,
	type MiawPlayers
} from './miaw.ts';
import type { OwnProviderContext, OwnProviders } from './own-providers.ts';
import { providerFailure, type ProviderResult } from './provider-failure.ts';
import type { ProviderReply, StreamFormat } from './provider-reply.ts';
import { sharedRequest } from './shared-request.ts';
import type { Provider } from './stream-api.ts';
import { fetchPlaylist, type StreamHostFetch } from './stream-hosts.ts';

/** Deneb's and Spica's names, stars' like the stream API's providers. */
export const DENEB = 'Deneb';
export const SPICA = 'Spica';

/** The language of their streams: the French dub. */
const FRENCH = 'fr';

/**
 * A provider of miaw.tv's, as a lookup lists it: 1080p at most. Tier two: its streams are
 * French, which a player plays only when asked to, and Deneb's index takes a few megabytes.
 */
function miawProvider(name: string): Provider {
	return Object.freeze({
		name,
		supports4k: false,
		siteStatus: 'ok',
		audio: undefined,
		versionOf: undefined,
		language: FRENCH,
		tier: 2
	});
}

const DENEB_PROVIDER = miawProvider(DENEB);
const SPICA_PROVIDER = miawProvider(SPICA);

/** Deneb and Spica, when they can be asked for `media`: anything but a special. */
export function miawProviders(media: Media, context: OwnProviderContext): OwnProviders {
	if (media.kind === 'episode' && media.season === 0) return { providers: [], request: notOwn };
	const players = sharedRequest((signal) => fetchMiawPlayers(context.fetch, media, signal));
	return {
		providers: [DENEB_PROVIDER, SPICA_PROVIDER],
		request: async (provider, _media, signal) => {
			if (provider !== DENEB && provider !== SPICA) return notOwn(provider);
			const found = await players(signal);
			if (!found.ok) return found;
			return provider === DENEB
				? requestDenebReply(found.value)
				: requestSpicaReply(found.value, context.fetch, signal);
		}
	};
}

function notOwn(provider: string): Promise<ProviderResult<ProviderReply>> {
	return Promise.resolve(providerFailure('failed', `${provider} is not one of miaw.tv’s`));
}

/**
 * Deneb's reply: BlinkFlux's link, an MP4 file behind miaw.tv's redirects (a host of BlinkFlux's,
 * then its signing step, which answers only miaw.tv's `Referer`, then the signed file). The link
 * stays the stream's URL, so every request a player makes follows the redirects with the `miaw`
 * headers; it expires about two hours after the lookup.
 *
 * Fails with `notFound` when miaw.tv has no BlinkFlux file of it.
 */
export function requestDenebReply(players: MiawPlayers): ProviderResult<ProviderReply> {
	const url = players.blinkFluxUrl;
	if (url === undefined) return providerFailure('notFound', 'miaw.tv has no BlinkFlux file of it');
	return { ok: true, value: frenchReply(url, 'progressiveMp4') };
}

/**
 * Spica's reply: the playlist the Sharecloudy file's player page names, or, when that playlist
 * can't be fetched (its host is gone: Inception's `mi86131.miwav.net` no longer resolved in
 * December 2026), miaw.tv's link to its own copy (see `fetchMiawSharecloudyPlaylist`).
 *
 * Fails with `notFound` when miaw.tv has no Sharecloudy file of it; otherwise as
 * `fetchSharecloudyPlaylistUrl` and `fetchMiawSharecloudyPlaylist` do.
 */
export async function requestSpicaReply(
	players: MiawPlayers,
	fetch: StreamHostFetch,
	signal: AbortSignal
): Promise<ProviderResult<ProviderReply>> {
	const id = players.sharecloudyId;
	if (id === undefined) return providerFailure('notFound', 'miaw.tv has no Sharecloudy file of it');
	const named = await fetchSharecloudyPlaylistUrl(fetch, id, signal);
	if (named.ok && (await isReachable(fetch, named.value, signal))) {
		return { ok: true, value: frenchReply(named.value, 'hls') };
	}
	const copy = await fetchMiawSharecloudyPlaylist(fetch, id, signal);
	if (!copy.ok) return named.ok ? copy : named;
	return { ok: true, value: frenchReply(copy.value, 'hls') };
}

/** Whether the playlist at `url` can be fetched: its host answers, with a playlist. */
async function isReachable(
	fetch: StreamHostFetch,
	url: string,
	signal: AbortSignal
): Promise<boolean> {
	try {
		return (await fetchPlaylist(fetch, url, 'miaw', signal)).ok;
	} catch {
		// A host that no longer resolves, or refuses the connection: the copy may still play.
		signal.throwIfAborted();
		return false;
	}
}

/** A reply of miaw.tv's providers: French audio, the `miaw` headers, nothing else listed. */
function frenchReply(url: string, format: StreamFormat): ProviderReply {
	return {
		url,
		format,
		headerSet: 'miaw',
		captions: [],
		thumbnailsUrl: undefined,
		thumbnails: [],
		chaptersUrl: undefined,
		audio: undefined,
		language: FRENCH,
		skipTimes: undefined,
		matchedByName: false
	};
}
