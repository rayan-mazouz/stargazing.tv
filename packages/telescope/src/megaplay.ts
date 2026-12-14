/**
 * MegaPlay (`megaplay.buzz`), the anime service Vega's streams come from: the embed page of a
 * MyAnimeList entry's episode, in its Japanese (`sub`) or English (`dub`) version, which names the
 * file, and the sources of that file, whose playlist is sealed with AES-CBC by keys of MegaPlay's
 * own player (`lib/e1-player.min.js`, December 2026).
 *
 * Both are asked like a stream host's files, through the caller's `StreamHostFetch` with the
 * `megaplay` headers: the embed page is served only to a request with a `Referer`, and the sources
 * only to one marked `X-Requested-With`, which a page can't send either (MegaPlay's CORS answer
 * allows no request header).
 *
 * @module
 */
import * as v from 'valibot';
import { describeUrl, readBody } from './http.ts';
import { providerFailure, type ProviderResult } from './provider-failure.ts';
import { HttpsUrlSchema } from './schemas.ts';
import { fetchFromStreamHost, type StreamHostFetch } from './stream-hosts.ts';

/** MegaPlay's origin. */
export const MEGAPLAY_URL = 'https://megaplay.buzz';

/** A version of an episode: its original audio with subtitles, or the English dub. */
export type MegaplayLanguage = 'sub' | 'dub';

/** Largest embed page read (they are about 5 KiB). */
const MAX_EMBED_PAGE_BYTES = 256 * 1024;

/** Largest sources reply read (about 1.5 KiB, a few more with many caption files). */
const MAX_SOURCES_BYTES = 256 * 1024;

/**
 * The key and IV that seal a file's playlist URL (`enc`), from MegaPlay's player: each the UTF-8
 * bytes of the text, zero-padded to 32 and 16 bytes. When MegaPlay changes them, the sources stop
 * decrypting and Vega reports `outdated`: the live check (`just check-providers`) fails, and
 * these take the player's new values.
 */
const SOURCES_KEY = 'i?LMTAx0Q6,:}50U';
const SOURCES_IV = "W0;27ToaUpl_P%'c";

/** The page MegaPlay shows for an episode or version it doesn't have. */
const NOT_FOUND_TITLE = 'Error - MegaPlay';

/** The URL of the embed page of `episode` of the MyAnimeList entry `malId`, in `language`. */
export function embedPageUrl(malId: number, episode: number, language: MegaplayLanguage): string {
	return `${MEGAPLAY_URL}/stream/mal/${String(malId)}/${String(episode)}/${language}`;
}

/**
 * Fetches an episode's embed page and reads the id of its file.
 *
 * Fails with `notFound` when MegaPlay doesn't have the episode in `language` (its error page,
 * served with a 200), with `outdated` when the page doesn't name a file the way this library
 * reads it, or names one in the other language; see `fetchFromStreamHost` for the rest. Rejects
 * like `fetch` when the request itself fails.
 */
export async function fetchFileId(
	fetch: StreamHostFetch,
	url: string,
	language: MegaplayLanguage,
	signal: AbortSignal
): Promise<ProviderResult<string>> {
	const response = await fetchFromStreamHost(fetch, url, 'megaplay', signal);
	if (!response.ok) return response;
	const body = await readBody(response.value, MAX_EMBED_PAGE_BYTES);
	if (!body.ok) return providerFailure('outdated', `${describeUrl(url)}: ${body.message}`);
	return readEmbedPage(new TextDecoder().decode(body.value), language);
}

/**
 * Reads an embed page: the file's id (the player's `data-id`), checked to be of `language` (its
 * settings' `type`), since a page for one version must never play the other.
 */
export function readEmbedPage(html: string, language: MegaplayLanguage): ProviderResult<string> {
	const title = /<title>\s*([^<]*?)\s*<\/title>/i.exec(html)?.[1];
	if (title === NOT_FOUND_TITLE) {
		return providerFailure('notFound', `MegaPlay has no ${language} version of this episode`);
	}
	const player = /<div\b[^>]*\bid="megaplay-player"[^>]*>/i.exec(html)?.[0] ?? '';
	const fileId = /\bdata-id="(\d{1,12})"/.exec(player)?.[1];
	const type = /\btype:\s*'([a-z]+)'/.exec(html)?.[1];
	if (fileId === undefined || type === undefined) {
		return providerFailure('outdated', 'MegaPlay embed page names no file');
	}
	if (type !== language) {
		return providerFailure(
			'notFound',
			`MegaPlay serves its ${type} version for the ${language} one`
		);
	}
	return { ok: true, value: fileId };
}

/** A part of the video MegaPlay gives, in seconds; `{ start: 0, end: 0 }` when it has none. */
const PartSchema = v.object({
	start: v.pipe(v.number(), v.finite(), v.minValue(0)),
	end: v.pipe(v.number(), v.finite(), v.minValue(0))
});

/**
 * A sources reply, `{ enc, tracks: [{ kind: "captions" | "thumbnails", file, label? }], intro:
 * { start, end }, outro: { start, end }, … }`. The tracks and parts are read best effort.
 */
const SourcesSchema = v.object({
	enc: v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{16,16384}$/)),
	tracks: v.optional(v.unknown()),
	intro: v.optional(v.unknown()),
	outro: v.optional(v.unknown())
});

/** The decrypted `enc`: the file's playlist. */
const SealedSourceSchema = v.object({ file: HttpsUrlSchema });

/** A part of the video, in seconds. */
export interface MegaplayPart {
	readonly start: number;
	readonly end: number;
}

/** What MegaPlay serves for a file. */
export interface MegaplaySources {
	/** The HLS master playlist. */
	readonly playlistUrl: string;
	/** The `tracks` list, unvalidated: caption files and a thumbnail index. */
	readonly tracks: unknown;
	readonly intro: MegaplayPart | undefined;
	readonly outro: MegaplayPart | undefined;
}

/**
 * Fetches the sources of the file `fileId` and decrypts its playlist URL.
 *
 * Fails with `outdated` when the reply is too large, has an unknown shape or doesn't decrypt;
 * see `fetchFromStreamHost` for the rest. Rejects like `fetch` when the request itself fails.
 */
export async function fetchSources(
	fetch: StreamHostFetch,
	fileId: string,
	signal: AbortSignal
): Promise<ProviderResult<MegaplaySources>> {
	const url = `${MEGAPLAY_URL}/stream/getSources?id=${fileId}`;
	const response = await fetchFromStreamHost(fetch, url, 'megaplay', signal);
	if (!response.ok) return response;
	const body = await readBody(response.value, MAX_SOURCES_BYTES);
	if (!body.ok) return providerFailure('outdated', `${describeUrl(url)}: ${body.message}`);
	let json: unknown;
	try {
		json = JSON.parse(new TextDecoder().decode(body.value));
	} catch {
		return providerFailure('outdated', 'MegaPlay sources are not JSON');
	}
	return readSources(json);
}

/** Reads a sources reply (see `fetchSources`). */
export async function readSources(reply: unknown): Promise<ProviderResult<MegaplaySources>> {
	const parsed = v.safeParse(SourcesSchema, reply);
	if (!parsed.success) {
		const shown = JSON.stringify(reply).slice(0, 200);
		return providerFailure('outdated', `unexpected MegaPlay sources: ${shown}`);
	}
	const sealed = await decryptSource(parsed.output.enc);
	const source = v.safeParse(SealedSourceSchema, sealed);
	if (!source.success) return providerFailure('outdated', 'MegaPlay sources did not decrypt');
	return {
		ok: true,
		value: {
			playlistUrl: source.output.file,
			tracks: parsed.output.tracks,
			intro: partOf(parsed.output.intro),
			outro: partOf(parsed.output.outro)
		}
	};
}

/** A part MegaPlay gives, or `undefined` for none (absent, empty, or ending where it starts). */
function partOf(value: unknown): MegaplayPart | undefined {
	const part = v.safeParse(PartSchema, value);
	if (!part.success || part.output.end <= part.output.start) return undefined;
	return part.output;
}

/** The text's UTF-8 bytes in `length` bytes, cut or zero-padded, as MegaPlay's player makes its key. */
function paddedBytes(text: string, length: number): Uint8Array<ArrayBuffer> {
	const bytes = new Uint8Array(length);
	bytes.set(new TextEncoder().encode(text).subarray(0, length));
	return bytes;
}

/** Decrypts `enc` (base64url) and parses it as JSON; `undefined` when either fails. */
async function decryptSource(enc: string): Promise<unknown> {
	try {
		const base64 = enc.replaceAll('-', '+').replaceAll('_', '/');
		const sealed = Uint8Array.from(
			atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')),
			(character) => character.charCodeAt(0)
		);
		const key = await crypto.subtle.importKey(
			'raw',
			paddedBytes(SOURCES_KEY, 32),
			{ name: 'AES-CBC' },
			false,
			['decrypt']
		);
		const plain = await crypto.subtle.decrypt(
			{ name: 'AES-CBC', iv: paddedBytes(SOURCES_IV, 16) },
			key,
			sealed
		);
		const parsed: unknown = JSON.parse(new TextDecoder().decode(plain));
		return parsed;
	} catch {
		// A wrong key or padding, or text that isn't JSON: the sources can't be read.
		return undefined;
	}
}
