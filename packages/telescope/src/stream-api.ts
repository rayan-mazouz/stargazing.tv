/**
 * The stream API (`api2.wing.st`): its provider list, and the `POST /g`
 * request that asks one provider for a title's playlist and the files that
 * come with it (captions, thumbnails, chapters), sealed by `sealed-exchange.ts`.
 *
 * @module
 */
import { parseCaptions } from './captions.ts';
import * as v from 'valibot';
import { getJson } from './http.ts';
import type { Media } from './media.ts';
import { providerFailure, type ProviderFailure, type ProviderResult } from './provider-failure.ts';
import type { ProviderReply, StreamAudio } from './provider-reply.ts';
import { failure, success, type Result } from './result.ts';
import { exchangeSealed } from './sealed-exchange.ts';
import { HttpsUrlSchema, OptionalHttpsUrlSchema } from './schemas.ts';

/** Origin of the stream API. */
export const STREAM_API_URL = 'https://api2.wing.st';

/** One of the providers the stream API lists. */
export interface Provider {
	/** Its name, e.g. "Light". */
	readonly name: string;
	/**
	 * True when the site says it can serve 2160p. A provider that can't won't
	 * offer more than 1080p, so once a 1080p stream is known it can't beat it.
	 */
	readonly supports4k: boolean;
	/** The site's own status for it: "ok" when it is expected to answer. */
	readonly siteStatus: string;
	/**
	 * The audio its streams carry, when known before asking (Vega's: `original`, Vega Dub's:
	 * `englishDub`); `undefined` for the stream API's.
	 */
	readonly audio: StreamAudio | undefined;
	/**
	 * The provider this one is another version of, in another language (Vega Dub: Vega), which an
	 * interface can show as one provider with a choice of audio; `undefined` for the others.
	 */
	readonly versionOf: string | undefined;
	/**
	 * The language of its streams' audio (ISO 639-1), when known before asking: French for the
	 * French-dubbed providers (Betelgeuse, miaw.tv's); `undefined` for the others, whose streams
	 * say once they answer (`Stream.language`, a separate rendition's or a muxed track's).
	 */
	readonly language: string | undefined;
	/**
	 * 1 for the providers a player starts with; 2 for those that may take long to answer (Rigel
	 * and Capella, which find titles by name in several requests in a row, and Capella's MP4 files'
	 * index): a player plays another provider's stream when there is one, and keeps theirs coming
	 * in the background, with `TIER_TWO_PROVIDER_TIMEOUT_MS` to answer.
	 */
	readonly tier: 1 | 2;
}

/** The provider list: `{ servers: [{ name: "Light", status: "ok", 4k: true }, …] }`. */
const ServerListSchema = v.object({ servers: v.array(v.unknown()) });

/** One entry of the provider list. Names go into a URL path, so they're limited to plain words. */
const ServerSchema = v.object({
	name: v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{1,32}$/)),
	status: v.string(),
	'4k': v.optional(v.unknown())
});

/** A decrypted `POST /g` reply: its `data` holds a `stream` list or an `error`. */
const ProviderReplySchema = v.object({
	status: v.optional(v.unknown()),
	data: v.object({
		stream: v.optional(v.unknown()),
		error: v.optional(v.unknown())
	})
});

/** The first entry of a reply's `stream` list. */
const ReplyStreamSchema = v.object({
	type: v.literal('hls'),
	playlist: HttpsUrlSchema,
	captions: v.optional(v.unknown()),
	thumbnails: OptionalHttpsUrlSchema,
	chapters: OptionalHttpsUrlSchema
});

/**
 * Fetches the providers the stream API lists, in the site's order. Entries
 * without a plain-word name are left out; a list with none left is an
 * `invalidResponse`.
 */
export async function fetchProviders(
	signal: AbortSignal | undefined
): Promise<Result<readonly Provider[]>> {
	const reply = await getJson(`${STREAM_API_URL}/servers`, signal);
	if (!reply.ok) return reply;
	const list = v.safeParse(ServerListSchema, reply.value);
	if (!list.success) return failure('invalidResponse', 'provider list has no servers array');

	const providers: Provider[] = [];
	for (const entry of list.output.servers) {
		const server = v.safeParse(ServerSchema, entry);
		if (!server.success) continue;
		const { name, status } = server.output;
		providers.push({
			name,
			supports4k: server.output['4k'] === true,
			siteStatus: status,
			audio: undefined,
			versionOf: undefined,
			language: undefined,
			tier: 1
		});
	}
	if (providers.length === 0) return failure('invalidResponse', 'provider list names no provider');
	return success(providers);
}

/**
 * Asks one provider for a movie or episode.
 *
 * The request carries only the TMDB id: the site also sends the IMDb id,
 * title and year, but testing showed the backend ignores them.
 *
 * Fails with "notFound", "failed" or "outdated", from the reply (see
 * `parseProviderReply` and `exchangeSealed`). Rejects like `fetch` when the
 * request itself fails.
 */
export async function requestProviderReply(
	provider: string,
	media: Media,
	signal: AbortSignal
): Promise<ProviderResult<ProviderReply>> {
	const request =
		media.kind === 'episode'
			? {
					path: `/${provider}/series`,
					payload: {
						tmdb: String(media.tmdbId),
						season: String(media.season),
						episode: String(media.episode)
					}
				}
			: { path: `/${provider}/movie`, payload: { tmdb: String(media.tmdbId) } };
	const reply = await exchangeSealed(`${STREAM_API_URL}/g`, request, signal);
	return reply.ok ? parseProviderReply(reply.value) : reply;
}

/**
 * Reads a decrypted `POST /g` reply:
 * `{ status: 200, data: { stream: [{ type: "hls", playlist: "https://…", captions: […], thumbnails?: "https://…", chapters?: "https://…" }] } }`,
 * or `{ status: 404, data: { error: "Not Found" } }` when the provider doesn't
 * have the title.
 *
 * The playlist decides: without a usable one the reply is an error. The
 * captions, thumbnails and chapters are best effort: an unusable entry or URL
 * is left out (see `parseCaptions`).
 *
 * Fails with "notFound" on a 404, "failed" on another error the provider
 * reports, "outdated" when the reply has an unknown shape.
 */
export function parseProviderReply(reply: unknown): ProviderResult<ProviderReply> {
	const parsed = v.safeParse(ProviderReplySchema, reply);
	if (!parsed.success) return unexpectedReply(reply);
	const { status, data } = parsed.output;

	const streams = data.stream;
	const first: unknown = Array.isArray(streams) ? streams[0] : undefined;
	if (typeof first === 'object' && first !== null) {
		const stream = v.safeParse(ReplyStreamSchema, first);
		if (!stream.success) return unexpectedReply(reply);
		return {
			ok: true,
			value: {
				url: stream.output.playlist,
				format: 'hls',
				headerSet: 'cinejoy',
				captions: parseCaptions(stream.output.captions),
				thumbnailsUrl: stream.output.thumbnails,
				thumbnails: [],
				chaptersUrl: stream.output.chapters,
				audio: undefined,
				language: undefined,
				skipTimes: undefined,
				matchedByName: false
			}
		};
	}
	const error =
		typeof data.error === 'string' && data.error.length > 0 ? data.error.slice(0, 200) : undefined;
	if (status === 404) return providerFailure('notFound', error ?? 'Not Found');
	if (error !== undefined) return providerFailure('failed', error);
	return unexpectedReply(reply);
}

/** The "outdated" failure of a reply whose shape the library doesn't know. */
function unexpectedReply(reply: unknown): ProviderFailure {
	const shown = JSON.stringify(reply).slice(0, 200);
	return providerFailure('outdated', `unexpected stream API reply: ${shown}`);
}
