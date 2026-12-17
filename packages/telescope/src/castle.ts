/**
 * Castle's API, the service Rigel's streams come from: the film API of the Castle Android app,
 * which dramahq.tv's player calls from the page in December 2026. It knows titles by its own ids:
 * a keyword search finds them, a title's details list its seasons (each a title of its own) and
 * episodes, and `getVideo2` gives an episode's HLS playlist at one resolution.
 *
 * Replies are JSON whose `data` is sealed: AES-128-CBC, key and IV both the security key the API
 * hands out (`/v0.1/system/getSecurityKey`) with six fixed bytes appended, as the app does. The
 * API allows cross-origin requests from any page (`Access-Control-Allow-Origin: *`), so it is
 * asked with the global `fetch`; its two hosts and two channels are tried in turn.
 *
 * @module
 */
import * as v from 'valibot';
import { startDeadline } from './deadline.ts';
import { API_TIMEOUT_MS, describeUrl, errorMessage, readBody } from './http.ts';
import { providerFailure, type ProviderResult } from './provider-failure.ts';
import { HttpsUrlSchema } from './schemas.ts';

/** The API's hosts, in the order the app tries them. */
export const CASTLE_API_URLS: readonly string[] = Object.freeze([
	'https://api.hlowb.com',
	'https://api.fstcy.com'
]);

/** The app's distribution channels, each with its own security key. */
const CHANNELS: readonly string[] = ['IndiaA', 'GuanWang'];

/** The package names and signing-key digests the app sends, tried in turn by `getVideo2`. */
const PACKAGE_NAMES: readonly string[] = ['com.external.castle', 'com.instantbits.cast.webvideo'];
const SIGNING_KEYS: readonly string[] = [
	'ED0955EB04E67A1D9F3305B95454FED485261475',
	'ED0955EB039CAE024814D3D1724196D9'
];

/** Bytes the app appends to the security key to make the AES key (`T!BgJB`). */
const KEY_SUFFIX = [84, 33, 66, 103, 74, 66];

/** How long a security key is used before asking again; the app keeps it ten minutes. */
const SECURITY_KEY_LIFETIME_MS = 10 * 60 * 1000;

/** Largest reply read (a long series' details, every episode with its subtitles, are about 100 KiB). */
const MAX_REPLY_BYTES = 2 * 1024 * 1024;

/** The resolutions `getVideo2` takes: `1` is 480p, `2` 720p, `3` 1080p (for paying members only). */
export type CastleResolution = '1' | '2' | '3';

/** The security key, and where it was handed out: the requests that use it go there too. */
interface SecurityKey {
	readonly base64: string;
	readonly host: string;
	readonly channel: string;
	readonly fetchedAt: number;
}

let securityKey: SecurityKey | undefined;

/** The security key being asked for, which concurrent requests share. */
let pendingSecurityKey: Promise<ProviderResult<SecurityKey>> | undefined;

/** `{ code: 200, msg: "OK", data: … }`, before and after decryption. */
const EnvelopeSchema = v.object({
	code: v.number(),
	msg: v.optional(v.string()),
	data: v.optional(v.unknown())
});

/** The codes of a successful reply. */
const SUCCESS_CODES = new Set([0, 200]);

/**
 * Sends a request to the API with the security key's host and channel, and opens its sealed
 * `data`. A request that fails is tried once more with a new key, which may come from the other
 * host. Fails with `failed` when the API can't be reached or refuses, `outdated` when its reply
 * can't be read.
 */
export async function castleRequest(
	path: (channel: string) => string,
	body: ((channel: string) => Readonly<Record<string, string>>) | undefined,
	signal: AbortSignal
): Promise<ProviderResult<unknown>> {
	let key = await currentSecurityKey(false, signal);
	for (let attempt = 0; ; attempt++) {
		if (!key.ok) return key;
		const { host, channel } = key.value;
		const reply = await sendOnce(`${host}${path(channel)}`, body?.(channel), signal);
		if (reply.ok) return openEnvelope(reply.value, key.value.base64);
		if (attempt > 0 || signal.aborted) return reply;
		key = await currentSecurityKey(true, signal);
	}
}

/**
 * The security key, asked again when `renew` or when older than `SECURITY_KEY_LIFETIME_MS`; one
 * request at a time, which every request waiting for a key shares.
 */
async function currentSecurityKey(
	renew: boolean,
	signal: AbortSignal
): Promise<ProviderResult<SecurityKey>> {
	const kept = securityKey;
	if (!renew && kept !== undefined && Date.now() - kept.fetchedAt < SECURITY_KEY_LIFETIME_MS) {
		return { ok: true, value: kept };
	}
	// Shared, so not tied to one caller's signal: each caller stops waiting on its own.
	pendingSecurityKey ??= fetchSecurityKey(new AbortController().signal).finally(() => {
		pendingSecurityKey = undefined;
	});
	return waitUnlessAborted(pendingSecurityKey, signal);
}

/** `promise`, or a rejection with `signal`'s reason as soon as it aborts. */
function waitUnlessAborted<Value>(promise: Promise<Value>, signal: AbortSignal): Promise<Value> {
	if (signal.aborted) return Promise.reject(abortReason(signal));
	return new Promise((resolve, reject) => {
		const abort = (): void => {
			reject(abortReason(signal));
		};
		signal.addEventListener('abort', abort, { once: true });
		void promise.then(resolve, reject).finally(() => {
			signal.removeEventListener('abort', abort);
		});
	});
}

/** Why `signal` aborted, as an `Error`, as `fetch` rejects. */
function abortReason(signal: AbortSignal): Error {
	const reason: unknown = signal.reason;
	return reason instanceof Error ? reason : new DOMException('Aborted', 'AbortError');
}

/** Asks each host and channel in turn for a security key, and keeps the first one handed out. */
async function fetchSecurityKey(signal: AbortSignal): Promise<ProviderResult<SecurityKey>> {
	let last = providerFailure('failed', 'Castle handed out no security key');
	for (const host of CASTLE_API_URLS) {
		for (const channel of CHANNELS) {
			const url = `${host}/v0.1/system/getSecurityKey/1?channel=${channel}&clientType=1&lang=en-US`;
			const reply = await sendOnce(url, undefined, signal);
			if (!reply.ok) {
				last = reply;
				if (signal.aborted) return reply;
				continue;
			}
			const envelope = v.safeParse(EnvelopeSchema, parseJson(reply.value));
			const base64 = envelope.success ? envelope.output.data : undefined;
			if (typeof base64 !== 'string' || !/^[A-Za-z0-9+/=_-]{4,64}$/.test(base64)) {
				last = providerFailure('outdated', 'Castle security key is not in a known form');
				continue;
			}
			securityKey = { base64, host, channel, fetchedAt: Date.now() };
			return { ok: true, value: securityKey };
		}
	}
	return last;
}

/** One request with a timeout: its text, or why it failed. Rejects only when `signal` aborts it. */
async function sendOnce(
	url: string,
	body: Readonly<Record<string, string>> | undefined,
	signal: AbortSignal
): Promise<ProviderResult<string>> {
	const deadline = startDeadline(signal, API_TIMEOUT_MS);
	try {
		const response = await fetch(url, {
			method: body === undefined ? 'GET' : 'POST',
			headers:
				body === undefined
					? { Accept: 'application/json' }
					: { Accept: 'application/json', 'Content-Type': 'application/json' },
			...(body === undefined ? {} : { body: JSON.stringify(body) }),
			signal: deadline.signal
		});
		if (!response.ok) {
			await response.body?.cancel().catch(() => undefined);
			return providerFailure('failed', `${describeUrl(url)}: HTTP ${String(response.status)}`);
		}
		const text = await readBody(response, MAX_REPLY_BYTES);
		if (!text.ok) return providerFailure('outdated', `${describeUrl(url)}: ${text.message}`);
		return { ok: true, value: new TextDecoder().decode(text.value).trim() };
	} catch (error) {
		if (signal.aborted) throw error;
		const reason = deadline.timedOut() ? 'no answer in time' : errorMessage(error);
		return providerFailure('failed', `${describeUrl(url)}: ${reason}`);
	} finally {
		deadline.dispose();
	}
}

/**
 * The `data` of a reply: given as an object, or sealed (the whole reply, or its `data` as text),
 * then itself an envelope. Fails with `failed` for an error code, `outdated` for anything unread.
 */
async function openEnvelope(text: string, keyBase64: string): Promise<ProviderResult<unknown>> {
	let sealed = text;
	if (text.startsWith('{')) {
		const envelope = v.safeParse(EnvelopeSchema, parseJson(text));
		if (!envelope.success)
			return providerFailure('outdated', 'Castle reply is not in a known form');
		const { code, msg, data } = envelope.output;
		if (!SUCCESS_CODES.has(code)) return refusal(code, msg);
		if (typeof data !== 'string') return { ok: true, value: data };
		sealed = data.trim();
	}
	const opened = await decryptReply(sealed, keyBase64);
	const envelope = v.safeParse(EnvelopeSchema, opened);
	if (!envelope.success) return providerFailure('outdated', 'Castle reply did not decrypt');
	const { code, msg, data } = envelope.output;
	return SUCCESS_CODES.has(code) ? { ok: true, value: data } : refusal(code, msg);
}

function refusal(code: number, message: string | undefined): ProviderResult<never> {
	const shown = (message ?? '').slice(0, 100);
	return providerFailure('failed', `Castle refused the request (${String(code)} ${shown})`);
}

/**
 * Decrypts a sealed reply (base64, URL-safe or not) and parses it as JSON; `undefined` when
 * either fails.
 */
export async function decryptReply(sealed: string, keyBase64: string): Promise<unknown> {
	try {
		const keyBytes = new Uint8Array(16);
		const secret = base64Bytes(keyBase64);
		keyBytes.set([...secret, ...KEY_SUFFIX].slice(0, 16));
		const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'AES-CBC' }, false, [
			'decrypt'
		]);
		const plain = await crypto.subtle.decrypt(
			{ name: 'AES-CBC', iv: keyBytes },
			key,
			base64Bytes(sealed)
		);
		return parseJson(new TextDecoder().decode(plain));
	} catch {
		// A wrong key or padding, or text that isn't base64: the reply can't be read.
		return undefined;
	}
}

/** Integers longer than this can't be numbers without losing digits (2^53 has 16). */
const LONGEST_SAFE_INTEGER = 15;

/**
 * Parses JSON whose ids are integers too large for a number (Castle's are 16 or 17 digits), as
 * strings, so they keep every digit; `undefined` for anything else.
 */
export function parseJson(text: string): unknown {
	try {
		const value: unknown = JSON.parse(quoteLongIntegers(text));
		return value;
	} catch {
		return undefined;
	}
}

/** `text` with every integer outside its strings longer than `LONGEST_SAFE_INTEGER` digits quoted. */
function quoteLongIntegers(text: string): string {
	let quoted = '';
	let inString = false;
	for (let index = 0; index < text.length;) {
		const character = text[index] ?? '';
		if (inString) {
			const escaped = character === '\\' ? 2 : 1;
			if (character === '"') inString = false;
			quoted += text.slice(index, index + escaped);
			index += escaped;
			continue;
		}
		if (character === '"') inString = true;
		const digits = /^\d+(?![.eE\d])/.exec(text.slice(index, index + 64))?.[0];
		if (
			digits !== undefined &&
			digits.length > LONGEST_SAFE_INTEGER &&
			!/[\d.-]/.test(text[index - 1] ?? '')
		) {
			quoted += `"${digits}"`;
			index += digits.length;
			continue;
		}
		quoted += character;
		index++;
	}
	return quoted;
}

/** The bytes of base64 text, standard or URL-safe, padded or not. */
function base64Bytes(text: string): Uint8Array<ArrayBuffer> {
	const standard = text.replace(/\s+/g, '').replaceAll('-', '+').replaceAll('_', '/');
	const padded = standard.padEnd(Math.ceil(standard.length / 4) * 4, '=');
	return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
}

/** A Castle id: digits, kept as text since they don't fit a number. */
const CastleIdSchema = v.pipe(
	v.union([v.string(), v.pipe(v.number(), v.safeInteger(), v.transform(String))]),
	v.regex(/^\d{1,20}$/)
);

/** One search result. */
const SearchRowSchema = v.object({
	id: CastleIdSchema,
	title: v.pipe(v.string(), v.maxLength(500)),
	/** 2 for movies; 1 (series), 3 (reality shows), 5 and others for series. */
	movieType: v.number(),
	/** Release time in milliseconds; a series' is its latest season's. */
	publishTime: v.optional(v.unknown()),
	countries: v.optional(v.array(v.string()), [])
});

/** A search reply, `{ rows: [...] }`; rows of another shape are left out. */
const SearchReplySchema = v.object({ rows: v.optional(v.array(v.unknown()), []) });

/** A search result. */
export type CastleSearchRow = v.InferOutput<typeof SearchRowSchema>;

/** Searches the API for `keyword`: its first 20 results. */
export async function searchCastle(
	keyword: string,
	signal: AbortSignal
): Promise<ProviderResult<readonly CastleSearchRow[]>> {
	const query = encodeURIComponent(keyword);
	const reply = await castleRequest(
		(channel) =>
			`/film-api/v1.1.0/movie/searchByKeyword?channel=${channel}&clientType=1&keyword=${query}&lang=en-US&mode=1&packageName=${PACKAGE_NAMES[0] ?? ''}&page=1&size=20`,
		undefined,
		signal
	);
	if (!reply.ok) return reply;
	const parsed = v.safeParse(SearchReplySchema, reply.value);
	if (!parsed.success)
		return providerFailure('outdated', 'Castle search reply is not in a known form');
	return {
		ok: true,
		value: parsed.output.rows.flatMap((row) => {
			const entry = v.safeParse(SearchRowSchema, row);
			return entry.success ? [entry.output] : [];
		})
	};
}

/** An episode (a movie has one). */
const EpisodeSchema = v.object({
	id: CastleIdSchema,
	number: v.pipe(v.number(), v.finite()),
	/** Seconds. */
	duration: v.optional(v.pipe(v.number(), v.finite(), v.minValue(0)))
});

/** A season of a series, each a title of its own. */
const SeasonSchema = v.object({ movieId: CastleIdSchema, number: v.pipe(v.number(), v.finite()) });

/** A title's details. */
const DetailsSchema = v.object({
	id: CastleIdSchema,
	title: v.pipe(v.string(), v.maxLength(500)),
	movieType: v.number(),
	publishTime: v.optional(v.unknown()),
	countries: v.optional(v.array(v.string()), []),
	seasonNumber: v.optional(v.number()),
	episodes: v.optional(v.array(v.unknown()), []),
	seasons: v.optional(v.array(v.unknown()), [])
});

/** An episode of a title's details. */
export interface CastleEpisode {
	readonly id: string;
	readonly number: number;
	/** Its runtime in seconds, when Castle gives it. */
	readonly duration: number | undefined;
}

/** A title's details: its episodes, and for a series, its seasons. */
export interface CastleDetails {
	readonly id: string;
	readonly title: string;
	readonly movieType: number;
	readonly publishTime: unknown;
	readonly countries: readonly string[];
	readonly seasonNumber: number | undefined;
	readonly episodes: readonly CastleEpisode[];
	readonly seasons: readonly { readonly movieId: string; readonly number: number }[];
}

/** Fetches a title's details. Episodes and seasons of another shape are left out. */
export async function fetchCastleDetails(
	id: string,
	signal: AbortSignal
): Promise<ProviderResult<CastleDetails>> {
	const reply = await castleRequest(
		(channel) =>
			`/film-api/v1.9.9/movie?channel=${channel}&clientType=1&lang=en-US&movieId=${id}&packageName=${PACKAGE_NAMES[0] ?? ''}`,
		undefined,
		signal
	);
	if (!reply.ok) return reply;
	const parsed = v.safeParse(DetailsSchema, reply.value);
	if (!parsed.success) return providerFailure('outdated', 'Castle details are not in a known form');
	const details = parsed.output;
	return {
		ok: true,
		value: {
			id: details.id,
			title: details.title,
			movieType: details.movieType,
			publishTime: details.publishTime,
			countries: details.countries,
			seasonNumber: details.seasonNumber,
			episodes: details.episodes.flatMap((value) => {
				const episode = v.safeParse(EpisodeSchema, value);
				if (!episode.success) return [];
				const { id: episodeId, number, duration } = episode.output;
				return [{ id: episodeId, number, duration }];
			}),
			seasons: details.seasons.flatMap((value) => {
				const season = v.safeParse(SeasonSchema, value);
				return season.success ? [season.output] : [];
			})
		}
	};
}

/** A subtitle file `getVideo2` lists. */
const SubtitleSchema = v.object({
	url: v.string(),
	abbreviate: v.optional(v.string()),
	title: v.optional(v.string()),
	/** 1 for machine-translated files. */
	isAI: v.optional(v.number(), 0)
});

/** A video reply. */
const VideoSchema = v.object({
	videoUrl: v.optional(v.string()),
	isPreview: v.optional(v.boolean(), false),
	permissionDenied: v.optional(v.boolean(), false),
	versionTooLow: v.optional(v.boolean(), false),
	subtitles: v.optional(v.array(v.unknown()), []),
	storyboard: v.optional(v.unknown())
});

/** A count or a size: a positive whole number, within reason. */
const DimensionSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(1), v.maxValue(100_000));

/**
 * The seek-preview sprites of a video: `urls` are its JPEG images in order, each a grid of
 * `columns` × `rows` thumbnails of `thumbWidth` × `thumbHeight`, one every `interval` seconds,
 * `totalCount` in all.
 */
const StoryboardSchema = v.object({
	urls: v.pipe(v.array(HttpsUrlSchema), v.minLength(1), v.maxLength(1000)),
	interval: v.pipe(v.number(), v.finite(), v.gtValue(0), v.maxValue(3600)),
	thumbWidth: DimensionSchema,
	thumbHeight: DimensionSchema,
	columns: DimensionSchema,
	rows: DimensionSchema,
	totalCount: DimensionSchema
});

/** A video's seek-preview sprites (see `StoryboardSchema`). */
export type CastleStoryboard = v.InferOutput<typeof StoryboardSchema>;

/** A subtitle file of an episode. */
export interface CastleSubtitle {
	readonly url: string;
	readonly code: string | undefined;
	readonly title: string | undefined;
	readonly machineTranslated: boolean;
}

/** An episode's video at one resolution. */
export interface CastleVideo {
	/** The HLS media playlist, signed for a few hours; `undefined` when none at this resolution. */
	readonly playlistUrl: string | undefined;
	/** True when only a preview (the first minutes) or nothing may be played. */
	readonly restricted: boolean;
	readonly subtitles: readonly CastleSubtitle[];
	/** Its seek-preview sprites; `undefined` when it has none, or none in a known form. */
	readonly storyboard: CastleStoryboard | undefined;
}

/**
 * Fetches the video of `episodeId` of the title `movieId` at `resolution`, trying each package
 * name and signing key the app sends until one isn't refused as too old.
 */
export async function fetchCastleVideo(
	movieId: string,
	episodeId: string,
	resolution: CastleResolution,
	signal: AbortSignal
): Promise<ProviderResult<CastleVideo>> {
	for (const packageName of PACKAGE_NAMES) {
		for (const signingKey of SIGNING_KEYS) {
			const reply = await castleRequest(
				(channel) =>
					`/film-api/v2.0.1/movie/getVideo2?clientType=1&packageName=${packageName}&channel=${channel}&lang=en-US`,
				(channel) => ({
					mode: '1',
					appMarket: channel,
					clientType: '1',
					woolUser: 'false',
					apkSignKey: signingKey,
					androidVersion: '13',
					movieId,
					episodeId,
					packageName,
					isNewUser: 'true',
					resolution
				}),
				signal
			);
			if (!reply.ok) return reply;
			const parsed = v.safeParse(VideoSchema, reply.value);
			if (!parsed.success)
				return providerFailure('outdated', 'Castle video reply is not in a known form');
			const video = parsed.output;
			if (video.versionTooLow) continue;
			return {
				ok: true,
				value: {
					playlistUrl: video.videoUrl,
					restricted: video.isPreview || video.permissionDenied,
					subtitles: video.subtitles.flatMap((value) => {
						const subtitle = v.safeParse(SubtitleSchema, value);
						if (!subtitle.success) return [];
						const { url, abbreviate, title, isAI } = subtitle.output;
						return [{ url, code: abbreviate, title, machineTranslated: isAI !== 0 }];
					}),
					storyboard: storyboardOf(video.storyboard)
				}
			};
		}
	}
	return providerFailure('outdated', 'Castle refused every app version as too old');
}

/** A video's storyboard, best effort: seek previews never decide whether a stream plays. */
function storyboardOf(value: unknown): CastleStoryboard | undefined {
	const storyboard = v.safeParse(StoryboardSchema, value);
	return storyboard.success ? storyboard.output : undefined;
}

/** Forgets the security key, so the next request asks for a new one. For tests. */
export function forgetCastleSecurityKey(): void {
	securityKey = undefined;
}
