/**
 * KissKH's API (`kisskh.co/api`), the service Capella's streams come from: a catalogue of Asian
 * dramas and movies, by its own ids. A search finds titles by name (each season of a series is a
 * title of its own), a title's details list its episodes, and an episode's sources give its video
 * (an HLS playlist, or one MP4 file) and its subtitle files.
 *
 * Its replies carry no CORS headers, so a page can't read them: every request goes through the
 * caller's `StreamHostFetch` with the `kisskh` headers, like a stream host's files. An episode's
 * sources and subtitles are asked with a key (`kkey`) KissKH's player makes: the episode's id and
 * the player's constants, sealed with AES-128-CBC by a key and IV of its `common.js`.
 *
 * @module
 */
import * as v from 'valibot';
import { describeUrl, readBody } from './http.ts';
import { providerFailure, type ProviderResult } from './provider-failure.ts';
import { HttpsUrlSchema } from './schemas.ts';
import { fetchFromStreamHost, type StreamHostFetch } from './stream-hosts.ts';

/** KissKH's API. */
export const KISSKH_API_URL = 'https://kisskh.co/api';

/** Largest reply read (a long series' details are about 20 KiB). */
const MAX_REPLY_BYTES = 1024 * 1024;

/**
 * The constants KissKH's player (version 2.8.10, December 2026) puts in a `kkey`: its version,
 * platform version and name, the marker `common.js` adds, and the id it signs video and subtitle
 * requests with. When KissKH changes them, its sources refuse the key (HTTP 403), Capella turns
 * `blocked`, and the live check fails: the new ones are in its player's chunk that calls
 * `cryptoService.key`, and in `common.js`.
 */
const PLAYER = {
	version: '2.8.10',
	platformVersion: '4830201',
	name: 'kisskh',
	marker: 'mg3c3b04ba',
	videoId: '62f176f3bb1b5b8e70e39932ad34a0c7',
	subtitlesId: 'VgV52sWhwvBSf8BsM3BRY9weWiiCbtGp'
} as const;

/** The AES-128 key and IV `common.js` seals a `kkey` with, as the 32-bit words it writes. */
const KEY_WORDS = [0x4f6bdaa3, -0x61d07350, 0x7f5e722d, -0x61210cec] as const;
const IV_WORDS = [0x1504af3, 0x56e619cf, 0x2e42bba6, -0x73c08f07] as const;

/** What a `kkey` is for: an episode's sources, or its subtitles. */
export type KisskhKeyPurpose = 'video' | 'subtitles';

/**
 * The `kkey` of `episodeId`'s sources or subtitles, as KissKH's player makes it: its fields
 * joined with `|`, a hash of them put first, sealed with AES-128-CBC (PKCS #7 padding), in
 * upper-case hexadecimal.
 */
export async function kisskhKey(episodeId: number, purpose: KisskhKeyPurpose): Promise<string> {
	const id = purpose === 'video' ? PLAYER.videoId : PLAYER.subtitlesId;
	// The player passes its name for the page's URL, user agent, referrer and navigator fields.
	const fields = [
		'',
		String(episodeId),
		'',
		PLAYER.marker,
		PLAYER.version,
		id,
		PLAYER.platformVersion,
		...Array<string>(6).fill(PLAYER.name),
		'00',
		''
	];
	fields.splice(1, 0, String(playerHash(fields.join('|'))));
	const key = await crypto.subtle.importKey(
		'raw',
		wordBytes(KEY_WORDS),
		{ name: 'AES-CBC' },
		false,
		['encrypt']
	);
	const sealed = await crypto.subtle.encrypt(
		{ name: 'AES-CBC', iv: wordBytes(IV_WORDS) },
		key,
		new TextEncoder().encode(fields.join('|'))
	);
	return Array.from(new Uint8Array(sealed), (byte) => byte.toString(16).padStart(2, '0'))
		.join('')
		.toUpperCase();
}

/**
 * The hash `common.js` puts in a `kkey`, computed with JavaScript's own number rules as it does:
 * the shift works on 32 bits, the rest on doubles, so the value can leave the 32-bit range.
 */
export function playerHash(text: string): number {
	let hash = 0;
	for (let index = 0; index < text.length; index++) {
		hash = (hash << 5) - hash + text.charCodeAt(index);
	}
	return hash;
}

/** Big-endian bytes of 32-bit words. */
function wordBytes(words: readonly number[]): Uint8Array<ArrayBuffer> {
	const bytes = new Uint8Array(words.length * 4);
	const view = new DataView(bytes.buffer);
	words.forEach((word, index) => {
		view.setUint32(index * 4, word >>> 0);
	});
	return bytes;
}

/** Fetches a reply through `fetch` with the `kisskh` headers and parses its JSON. */
async function getKisskhJson(
	fetch: StreamHostFetch,
	url: string,
	signal: AbortSignal
): Promise<ProviderResult<unknown>> {
	const response = await fetchFromStreamHost(fetch, url, 'kisskh', signal);
	if (!response.ok) return response;
	const body = await readBody(response.value, MAX_REPLY_BYTES);
	if (!body.ok) return providerFailure('outdated', `${describeUrl(url)}: ${body.message}`);
	try {
		const value: unknown = JSON.parse(new TextDecoder().decode(body.value));
		return { ok: true, value };
	} catch {
		return providerFailure('outdated', `${describeUrl(url)}: reply is not JSON`);
	}
}

/** A KissKH id. */
const IdSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(1));

/** A search result. */
const SearchResultSchema = v.object({ id: IdSchema, title: v.pipe(v.string(), v.maxLength(500)) });

/** A search result: a title's id and name. */
export type KisskhSearchResult = v.InferOutput<typeof SearchResultSchema>;

/** Searches KissKH for `name`. Results of another shape are left out. */
export async function searchKisskh(
	fetch: StreamHostFetch,
	name: string,
	signal: AbortSignal
): Promise<ProviderResult<readonly KisskhSearchResult[]>> {
	const url = `${KISSKH_API_URL}/DramaList/Search?q=${encodeURIComponent(name)}&type=0`;
	const reply = await getKisskhJson(fetch, url, signal);
	if (!reply.ok) return reply;
	if (!Array.isArray(reply.value))
		return providerFailure('outdated', 'KissKH search is not a list');
	const results: readonly unknown[] = reply.value;
	return {
		ok: true,
		value: results.flatMap((value) => {
			const result = v.safeParse(SearchResultSchema, value);
			return result.success ? [result.output] : [];
		})
	};
}

/** An episode of a title's details: KissKH numbers them like `3.0`. */
const EpisodeSchema = v.object({ id: IdSchema, number: v.pipe(v.number(), v.finite()) });

/** A title's details. */
const DetailsSchema = v.object({
	id: IdSchema,
	title: v.pipe(v.string(), v.maxLength(500)),
	/** "Movie", "TVSeries", and others for series ("Anime", "Hollywood"…). */
	type: v.optional(v.string(), ''),
	country: v.optional(v.nullable(v.string()), null),
	episodes: v.optional(v.array(v.unknown()), [])
});

/** A title's details. */
export interface KisskhDetails {
	readonly id: number;
	readonly title: string;
	readonly isMovie: boolean;
	/** Its country's English name ("South Korea"), when KissKH gives one. */
	readonly country: string | undefined;
	readonly episodes: readonly { readonly id: number; readonly number: number }[];
}

/** Fetches a title's details. Episodes of another shape are left out. */
export async function fetchKisskhDetails(
	fetch: StreamHostFetch,
	id: number,
	signal: AbortSignal
): Promise<ProviderResult<KisskhDetails>> {
	const reply = await getKisskhJson(
		fetch,
		`${KISSKH_API_URL}/DramaList/Drama/${String(id)}?isq=false`,
		signal
	);
	if (!reply.ok) return reply;
	const parsed = v.safeParse(DetailsSchema, reply.value);
	if (!parsed.success) return providerFailure('outdated', 'KissKH details are not in a known form');
	const details = parsed.output;
	return {
		ok: true,
		value: {
			id: details.id,
			title: details.title,
			isMovie: details.type === 'Movie',
			country: details.country ?? undefined,
			episodes: details.episodes.flatMap((value) => {
				const episode = v.safeParse(EpisodeSchema, value);
				return episode.success ? [episode.output] : [];
			})
		}
	};
}

/** An episode's sources: `Video` is its HLS playlist or MP4 file, empty when KissKH has none. */
const SourcesSchema = v.object({ Video: v.optional(v.nullable(v.string()), null) });

/** Fetches an episode's video URL; `undefined` when KissKH has none to play. */
export async function fetchKisskhVideo(
	fetch: StreamHostFetch,
	episodeId: number,
	signal: AbortSignal
): Promise<ProviderResult<string | undefined>> {
	const key = await kisskhKey(episodeId, 'video');
	const url = `${KISSKH_API_URL}/DramaList/Episode/${String(episodeId)}.png?err=false&ts=&time=&kkey=${key}`;
	const reply = await getKisskhJson(fetch, url, signal);
	if (!reply.ok) return reply;
	const parsed = v.safeParse(SourcesSchema, reply.value);
	if (!parsed.success) return providerFailure('outdated', 'KissKH sources are not in a known form');
	const video = parsed.output.Video ?? '';
	return { ok: true, value: video === '' ? undefined : video };
}

/** A subtitle file of an episode. */
const SubtitleSchema = v.object({
	src: HttpsUrlSchema,
	label: v.optional(v.pipe(v.string(), v.maxLength(100)), ''),
	land: v.optional(v.string(), '')
});

/** A subtitle file of an episode: its URL, label ("English") and language code ("en"). */
export type KisskhSubtitle = v.InferOutput<typeof SubtitleSchema>;

/**
 * Fetches an episode's subtitle files. Best effort: subtitles never decide whether a stream
 * plays, so a failure gives none.
 */
export async function fetchKisskhSubtitles(
	fetch: StreamHostFetch,
	episodeId: number,
	signal: AbortSignal
): Promise<readonly KisskhSubtitle[]> {
	const key = await kisskhKey(episodeId, 'subtitles');
	const reply = await getKisskhJson(
		fetch,
		`${KISSKH_API_URL}/Sub/${String(episodeId)}?kkey=${key}`,
		signal
	);
	if (!reply.ok || !Array.isArray(reply.value)) return [];
	const entries: readonly unknown[] = reply.value;
	return entries.flatMap((value) => {
		const subtitle = v.safeParse(SubtitleSchema, value);
		return subtitle.success ? [subtitle.output] : [];
	});
}
