/**
 * miaw.tv's API, the service Deneb's and Spica's streams come from: a French streaming site
 * whose `/api/watch` reply lists, by TMDB id, the players it offers for a movie or episode. Two
 * of them are read: BlinkFlux's (`choiceKey` `blink`), a link of miaw.tv's that redirects to an
 * MP4 file, and Sharecloudy's (`miwav`, `source:sharecloudy`), a file id of the Sharecloudy and
 * miwav host, whose player page names its HLS playlist. Both are the French dub (`vf`).
 *
 * The API answers only requests with miaw.tv's `Referer` and sends no CORS headers, so, like
 * every request of miaw.tv's providers, it goes through the caller's `StreamHostFetch` with the
 * `miaw` headers.
 *
 * @module
 */
import * as v from 'valibot';
import { describeUrl, readBody } from './http.ts';
import type { Media } from './media.ts';
import { providerFailure, type ProviderResult } from './provider-failure.ts';
import { describeIssues, parseJson, toHttpsUrl } from './schemas.ts';
import { fetchPlaylist, PLAYBACK_HEADERS, type StreamHostFetch } from './stream-hosts.ts';

/** miaw.tv: its API, and the links it hands out. */
export const MIAW_URL = 'https://miaw.tv';

/** The Sharecloudy and miwav host's player pages (`sharecloudy.com/iframe/{id}` redirects there). */
export const MIWAV_PLAYER_URL = 'https://miwav.net/iframe';

/** Largest reply read (a movie's player list is about 6 KiB, a player page about 64 KiB). */
const MAX_REPLY_BYTES = 1024 * 1024;

/** The version of the players read: the French dub. */
const FRENCH_DUB = 'vf';

/** Where BlinkFlux's links lead: miaw.tv's redirect to the file, a signed token in its path. */
const BLINK_FLUX_PATH = /^\/api\/blink\/v\/[\w.-]{16,2000}$/u;

/**
 * What a Sharecloudy player page shows instead of its player for a file it no longer has (expired,
 * or removed by its owner or for abuse), with an HTTP 200.
 */
const FILE_UNAVAILABLE = 'File Unavailable';

/** A Sharecloudy file id, as its player page and miaw.tv's playlist link name it. */
const SHARECLOUDY_ID = /^[A-Za-z0-9]{4,40}$/u;

/** The `/api/watch` reply: `{ data: { players: [{ choiceKey, language, src, … }] } }`. */
const WatchReplySchema = v.object({ data: v.object({ players: v.array(v.unknown()) }) });

/** One player of the reply; the others' shapes don't matter. */
const PlayerSchema = v.object({
	choiceKey: v.pipe(v.string(), v.maxLength(300)),
	language: v.pipe(v.string(), v.maxLength(20)),
	src: v.pipe(v.string(), v.maxLength(4000))
});

/** The French-dubbed players of a movie or episode that miaw.tv's providers read. */
export interface MiawPlayers {
	/** BlinkFlux's link to the MP4 file, on miaw.tv; `undefined` when miaw.tv has none. */
	readonly blinkFluxUrl: string | undefined;
	/** The Sharecloudy file id; `undefined` when miaw.tv has none. */
	readonly sharecloudyId: string | undefined;
}

/** The `/api/watch` request of `media`. */
export function miawWatchUrl(media: Media): string {
	if (media.kind === 'movie') return `${MIAW_URL}/api/watch/movie/${String(media.tmdbId)}`;
	const { tmdbId, season, episode } = media;
	return `${MIAW_URL}/api/watch/series/${String(tmdbId)}?season=${String(season)}&episode=${String(episode)}`;
}

/**
 * Fetches the players miaw.tv offers for `media`, and keeps the French-dubbed BlinkFlux and
 * Sharecloudy ones. Players of another shape are left out.
 *
 * Fails with `notFound` when miaw.tv doesn't have it (404), `blocked` on 401 or 403, `failed` on
 * another error status, `outdated` when the reply has an unknown shape. Rejects like `fetch` when
 * the request itself fails.
 */
export async function fetchMiawPlayers(
	fetch: StreamHostFetch,
	media: Media,
	signal: AbortSignal
): Promise<ProviderResult<MiawPlayers>> {
	const url = miawWatchUrl(media);
	const text = await getMiawText(fetch, url, signal);
	if (!text.ok) return text;
	const reply = v.safeParse(WatchReplySchema, parseJson(text.value));
	if (!reply.success) {
		return providerFailure('outdated', `miaw.tv players: ${describeIssues(reply.issues)}`);
	}
	const players = reply.output.data.players.flatMap((value) => {
		const player = v.safeParse(PlayerSchema, value);
		return player.success && player.output.language === FRENCH_DUB ? [player.output] : [];
	});
	return {
		ok: true,
		value: {
			blinkFluxUrl: players.map(blinkFluxUrlOf).find((url) => url !== undefined),
			sharecloudyId: players.map(sharecloudyIdOf).find((id) => id !== undefined)
		}
	};
}

/** A BlinkFlux player's link, when it is one: on miaw.tv, at its redirect's path. */
function blinkFluxUrlOf(player: v.InferOutput<typeof PlayerSchema>): string | undefined {
	if (player.choiceKey !== 'blink') return undefined;
	const url = toHttpsUrl(player.src, MIAW_URL);
	if (url === undefined) return undefined;
	const { origin, pathname, search } = new URL(url);
	return origin === MIAW_URL && search === '' && BLINK_FLUX_PATH.test(pathname) ? url : undefined;
}

/**
 * A Sharecloudy player's file id, when it is one: miaw.tv's playlist link
 * (`/api/miwav/hd/{id}.m3u8`) or Sharecloudy's player page (`sharecloudy.com/iframe/{id}`).
 */
function sharecloudyIdOf(player: v.InferOutput<typeof PlayerSchema>): string | undefined {
	const url = toHttpsUrl(player.src, MIAW_URL);
	if (url === undefined) return undefined;
	const { origin, pathname } = new URL(url);
	const id =
		player.choiceKey === 'miwav' && origin === MIAW_URL
			? /^\/api\/miwav\/hd\/([^/]+)\.m3u8$/u.exec(pathname)?.[1]
			: player.choiceKey === 'source:sharecloudy' && origin === 'https://sharecloudy.com'
				? /^\/iframe\/([^/]+)$/u.exec(pathname)?.[1]
				: undefined;
	return id !== undefined && SHARECLOUDY_ID.test(id) ? id : undefined;
}

/**
 * The playlist a Sharecloudy file's player page names (`file: "https://miNNN.miwav.net/…m3u8"`).
 *
 * Fails with `notFound` when the host doesn't have the file (404, or a page saying it no longer
 * has it), `outdated` when its page names no HLS playlist; see `getMiawText` for the rest.
 */
export async function fetchSharecloudyPlaylistUrl(
	fetch: StreamHostFetch,
	id: string,
	signal: AbortSignal
): Promise<ProviderResult<string>> {
	const page = await getMiawText(fetch, `${MIWAV_PLAYER_URL}/${id}`, signal);
	if (!page.ok) return page;
	// The quotes may be single or double, as JavaScript allows (miwav's are double).
	const file = /sources\s*:\s*\[\s*\{\s*file\s*:\s*["']([^"']{1,2000})["']/u.exec(page.value)?.[1];
	const url = toHttpsUrl(file);
	if (url === undefined || !new URL(url).pathname.endsWith('.m3u8')) {
		if (page.value.includes(FILE_UNAVAILABLE)) {
			return providerFailure('notFound', 'Sharecloudy no longer has the file');
		}
		return providerFailure('outdated', 'Sharecloudy player page names no HLS playlist');
	}
	return { ok: true, value: url };
}

/**
 * miaw.tv's link to a Sharecloudy file's playlist, which redirects to the host's, or, when the
 * host has lost it, to miaw.tv's own copy (`sha.miaw.life`).
 */
export function miawSharecloudyPlaylistUrl(id: string): string {
	return `${MIAW_URL}/api/miwav/hd/${id}.m3u8`;
}

/**
 * Fetches the playlist behind miaw.tv's link to a Sharecloudy file (`miawSharecloudyPlaylistUrl`),
 * when every URI in it is absolute: a player resolves relative ones against the link, where
 * they aren't, since it can't see where the link redirected.
 *
 * Fails with `failed` when the playlist names relative URIs; see `fetchPlaylist` for the rest.
 */
export async function fetchMiawSharecloudyPlaylist(
	fetch: StreamHostFetch,
	id: string,
	signal: AbortSignal
): Promise<ProviderResult<string>> {
	const url = miawSharecloudyPlaylistUrl(id);
	const playlist = await fetchPlaylist(fetch, url, 'miaw', signal);
	if (!playlist.ok) return playlist;
	const relative = playlist.value
		.split('\n')
		.map((line) => line.trim())
		.some((line) => line !== '' && !line.startsWith('#') && toHttpsUrl(line) === undefined);
	if (relative) {
		return providerFailure('failed', 'miaw.tv’s copy of the Sharecloudy file names relative URIs');
	}
	return { ok: true, value: url };
}

/**
 * GETs a page or reply of miaw.tv or a host it leads to, with the `miaw` headers.
 *
 * Fails with `notFound` on 404, `blocked` on 401 or 403, `failed` on another error status,
 * `outdated` when it is too large. Rejects like `fetch` when the request itself fails.
 */
async function getMiawText(
	fetch: StreamHostFetch,
	url: string,
	signal: AbortSignal
): Promise<ProviderResult<string>> {
	const response = await fetch(url, {
		headers: { ...PLAYBACK_HEADERS.miaw },
		headerSet: 'miaw',
		signal
	});
	if (!response.ok) {
		await response.body?.cancel().catch(() => undefined);
		const reason = `${describeUrl(url)}: HTTP ${String(response.status)}`;
		if (response.status === 404) return providerFailure('notFound', reason);
		const refused = response.status === 401 || response.status === 403;
		return providerFailure(refused ? 'blocked' : 'failed', reason);
	}
	const body = await readBody(response, MAX_REPLY_BYTES);
	if (!body.ok) return providerFailure('outdated', `${describeUrl(url)}: ${body.message}`);
	return { ok: true, value: new TextDecoder().decode(body.value) };
}
