/**
 * Moviez (`api.moviez.ac`), the service Betelgeuse's streams come from: a player for sites to
 * embed, by TMDB id, which plays French-dubbed files hosted on Uqload.
 *
 * Its player page (`/{tmdb}`, `/serie/{tmdb}/{season}/{episode}`) carries a token valid about 15
 * minutes (`window.P2.t`), and the version it plays (`window.P2.lang`); `POST /api/v2/stream`
 * with `{ "t": token }` answers the Uqload playlist, signed for 4 hours. That request is refused
 * unless it comes as JSON with Moviez's own `Origin` or `Referer`, which a page can't send: like
 * every Moviez request, it goes through the caller's `StreamHostFetch` with the `moviez` headers,
 * the one `POST` the library sends (`MOVIEZ_STREAM_URL`).
 *
 * @module
 */
import * as v from 'valibot';
import { describeUrl, readBody } from './http.ts';
import type { Media } from './media.ts';
import { providerFailure, type ProviderResult } from './provider-failure.ts';
import { describeIssues, HttpsUrlSchema, parseJson } from './schemas.ts';
import { PLAYBACK_HEADERS, type StreamHostFetch } from './stream-hosts.ts';

/** Moviez's player pages. */
export const MOVIEZ_URL = 'https://api.moviez.ac';

/**
 * The one URL telescope sends a `POST` to: Moviez's stream request, with the `moviez` headers and
 * a JSON body. An app's stream proxy forwards a `POST` to this URL and no other.
 */
export const MOVIEZ_STREAM_URL = 'https://api.moviez.ac/api/v2/stream';

/**
 * The version a player page is asked for: `multi`, a file with the French dub and, when Moviez
 * has it, the original audio as a second track. A page without it plays the French dub (`vf`)
 * instead, and says so in `window.P2.lang`.
 */
const ASKED_VERSION = 'multi';

/** The versions Betelgeuse plays: both have the French dub (Moviez's `vostfr`, `vo` and `en` don't). */
const FRENCH_VERSIONS: ReadonlySet<string> = new Set(['vf', 'multi']);

/** Largest page or reply read (a player page is about 6 KiB). */
const MAX_REPLY_BYTES = 256 * 1024;

/** What a page shows while Moviez prepares a file, which it then plays a few minutes later. */
const ENCODING_NOTICE = 'Encodage en cours';

/**
 * The fields read of the player configuration a page carries:
 * `window.P2 = {"lang": "vf", "subs": 0, "t": "…"};`.
 */
const PlayerConfigurationSchema = v.object({
	lang: v.pipe(v.string(), v.maxLength(20)),
	t: v.pipe(v.string(), v.regex(/^[\w.-]{16,1000}$/u))
});

/** The stream request's reply: `{ duration, expires, hls: "https://…/master.m3u8", thumbs }`. */
const StreamReplySchema = v.object({ hls: HttpsUrlSchema });

/** An error reply of the stream request: `{ "error": "expired" }`. */
const ErrorReplySchema = v.object({ error: v.pipe(v.string(), v.maxLength(200)) });

/** A Moviez token, and the version of the file it plays. */
export interface MoviezToken {
	readonly token: string;
	readonly version: string;
}

/** The player page of `media`, asked for `ASKED_VERSION`. */
export function moviezPageUrl(media: Media): string {
	const path =
		media.kind === 'movie'
			? String(media.tmdbId)
			: `serie/${String(media.tmdbId)}/${String(media.season)}/${String(media.episode)}`;
	return `${MOVIEZ_URL}/${path}?lang=${ASKED_VERSION}`;
}

/**
 * Reads the token of `media`'s player page.
 *
 * Fails with `notFound` when Moviez doesn't have it (its page answers 404) or only in a version
 * without the French dub, `failed` while Moviez prepares its file or on another error status,
 * `blocked` on 401 or 403, `outdated` when the page carries no player configuration. Rejects like
 * `fetch` when the request itself fails.
 */
export async function fetchMoviezToken(
	fetch: StreamHostFetch,
	media: Media,
	signal: AbortSignal
): Promise<ProviderResult<MoviezToken>> {
	const url = moviezPageUrl(media);
	const response = await fetch(url, {
		headers: { ...PLAYBACK_HEADERS.moviez },
		headerSet: 'moviez',
		signal
	});
	if (response.status === 404) {
		await response.body?.cancel().catch(() => undefined);
		return providerFailure('notFound', 'Moviez does not have it');
	}
	const page = await readReply(response, url);
	if (!page.ok) return page;
	const configuration = /window\.P2\s*=\s*(\{[^<]*?\});/u.exec(page.value)?.[1];
	if (configuration === undefined) {
		return page.value.includes(ENCODING_NOTICE)
			? providerFailure('failed', 'Moviez is still preparing its file')
			: providerFailure('outdated', 'Moviez page has no player configuration');
	}
	const parsed = v.safeParse(PlayerConfigurationSchema, {
		lang: stringField(configuration, 'lang'),
		t: stringField(configuration, 't')
	});
	if (!parsed.success) {
		return providerFailure(
			'outdated',
			`Moviez player configuration: ${describeIssues(parsed.issues)}`
		);
	}
	const { lang, t } = parsed.output;
	if (!FRENCH_VERSIONS.has(lang)) {
		return providerFailure('notFound', `Moviez has no French version of it (only "${lang}")`);
	}
	return { ok: true, value: { token: t, version: lang } };
}

/**
 * Asks Moviez for the playlist of a token's file (`POST MOVIEZ_STREAM_URL`).
 *
 * Fails with `blocked` when Moviez refuses the request (403: its headers didn't reach it),
 * `failed` when it says the token expired (401, also its answer to a body that isn't sent as
 * JSON) or on another error status, `notFound` on 404, `outdated` when the reply has an unknown
 * shape. Rejects like `fetch` when the request itself fails.
 */
export async function fetchMoviezPlaylist(
	fetch: StreamHostFetch,
	token: MoviezToken,
	signal: AbortSignal
): Promise<ProviderResult<string>> {
	const response = await fetch(MOVIEZ_STREAM_URL, {
		headers: { ...PLAYBACK_HEADERS.moviez },
		headerSet: 'moviez',
		signal,
		body: JSON.stringify({ t: token.token })
	});
	const body = await readBody(response, MAX_REPLY_BYTES);
	if (!body.ok) return providerFailure('outdated', `Moviez stream reply: ${body.message}`);
	const reply = parseJson(new TextDecoder().decode(body.value));
	if (!response.ok) return streamRequestFailure(response.status, reply);
	const parsed = v.safeParse(StreamReplySchema, reply);
	if (!parsed.success) {
		return providerFailure('outdated', `Moviez stream reply: ${describeIssues(parsed.issues)}`);
	}
	const playlist = parsed.output.hls;
	if (!new URL(playlist).pathname.endsWith('.m3u8')) {
		return providerFailure(
			'outdated',
			`Moviez stream is not an HLS playlist: ${describeUrl(playlist)}`
		);
	}
	return { ok: true, value: playlist };
}

/** The failure of a stream request answered with an error status (see `fetchMoviezPlaylist`). */
function streamRequestFailure(status: number, reply: unknown): ProviderResult<string> {
	const error = v.safeParse(ErrorReplySchema, reply);
	const said = error.success ? `: ${error.output.error}` : '';
	const reason = `Moviez stream request: HTTP ${String(status)}${said}`;
	if (status === 403) return providerFailure('blocked', reason);
	if (status === 404) return providerFailure('notFound', reason);
	return providerFailure('failed', reason);
}

/**
 * The string `field` of a JavaScript object literal's text, its name and value quoted either way
 * (Moviez writes JSON); `undefined` when it has none.
 */
function stringField(object: string, field: string): string | undefined {
	const pattern = new RegExp(`["']?\\b${field}["']?\\s*:\\s*["']([^"']{0,1000})["']`, 'u');
	return pattern.exec(object)?.[1];
}

/**
 * Reads a successful page's text. Fails with `blocked` on 401 or 403, `failed` on another error
 * status, `outdated` when it is too large.
 */
async function readReply(response: Response, url: string): Promise<ProviderResult<string>> {
	if (!response.ok) {
		await response.body?.cancel().catch(() => undefined);
		const reason = `${describeUrl(url)}: HTTP ${String(response.status)}`;
		const refused = response.status === 401 || response.status === 403;
		return providerFailure(refused ? 'blocked' : 'failed', reason);
	}
	const body = await readBody(response, MAX_REPLY_BYTES);
	if (!body.ok) return providerFailure('outdated', `${describeUrl(url)}: ${body.message}`);
	return { ok: true, value: new TextDecoder().decode(body.value) };
}
