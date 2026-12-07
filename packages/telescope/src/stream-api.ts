/**
 * The stream API (`api2.wing.st`): its provider list, and the encrypted
 * `POST /g` exchange that asks one provider for a title's playlist and the
 * files that come with it (captions, thumbnails, chapters).
 *
 * @module
 */
import { parseCaptions, type Caption } from './captions.ts';
import * as v from 'valibot';
import { CRUSH_WASM_BASE64 } from './crush-wasm.ts';
import { getJson, readBody } from './http.ts';
import type { Media } from './media.ts';
import { providerFailure, type ProviderFailure, type ProviderResult } from './provider-failure.ts';
import { failure, success, type Result } from './result.ts';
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
 * Layout of the encrypted exchange, worked out by observing the site's client
 * (the WASM module is an opaque, self-contained Rust build):
 *
 *   seed      = 32-byte ephemeral private key + 12-byte nonce, random per request
 *   output    = response key (32) | 0x02 + uncompressed P-256 public key (66) | body
 *   body      = what is POSTed; its first 67 bytes are a version byte + that public key
 *   reply     = IV (12) | AES-256-GCM ciphertext + tag
 *   reply AAD = "lumen-gate-v2\0" + the first 67 bytes of the body
 */
const SEED_LENGTH = 44;
const RESPONSE_KEY_LENGTH = 32;
const PUBLIC_KEY_COPY_LENGTH = 66;
const BODY_HEADER_LENGTH = 67;
const REPLY_IV_LENGTH = 12;
const REPLY_CONTEXT = 'lumen-gate-v2\0';
/** Same extra room the site's own client gives `seal_request` for its output. */
const OUTPUT_HEADROOM = 512;
/** Largest encrypted reply accepted (replies with long caption lists are about 20 KiB). */
const MAX_REPLY_BYTES = 1024 * 1024;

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
		providers.push({ name, supports4k: server.output['4k'] === true, siteStatus: status });
	}
	if (providers.length === 0) return failure('invalidResponse', 'provider list names no provider');
	return success(providers);
}

/** What a provider answered for a movie or episode it has. */
export interface ProviderReply {
	/** The HLS playlist, master or media. */
	readonly playlistUrl: string;
	readonly captions: readonly Caption[];
	/** WebVTT index of seek-preview thumbnails, when the provider has one. */
	readonly thumbnailsUrl: string | undefined;
	/** WebVTT chapter list, when the provider has one. */
	readonly chaptersUrl: string | undefined;
}

/**
 * Asks one provider for a movie or episode.
 *
 * The request carries only the TMDB id: the site also sends the IMDb id,
 * title and year, but testing showed the backend ignores them.
 *
 * Fails with "notFound", "failed" or "outdated", from the reply (see
 * `parseProviderReply` and `exchangeEncrypted`). Rejects like `fetch` when the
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
	const reply = await exchangeEncrypted(request, signal);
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
				playlistUrl: stream.output.playlist,
				captions: parseCaptions(stream.output.captions),
				thumbnailsUrl: stream.output.thumbnails,
				chaptersUrl: stream.output.chapters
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

/**
 * Sends a JSON request to the encrypted `POST /g` endpoint and returns the
 * decrypted, still unvalidated, JSON reply.
 *
 * Fails with "outdated" when the request can't be sealed or the reply doesn't
 * decrypt (the site changed its protocol), "failed" on an HTTP error. Rejects
 * like `fetch` when the request itself fails.
 */
async function exchangeEncrypted(
	request: unknown,
	signal: AbortSignal
): Promise<ProviderResult<unknown>> {
	const sealed = await sealRequest(new TextEncoder().encode(JSON.stringify(request)));
	if (!sealed.ok) return sealed;
	const { body, responseKey } = sealed.value;
	const response = await fetch(`${STREAM_API_URL}/g`, {
		method: 'POST',
		headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
		body,
		signal
	});
	if (!response.ok) {
		await response.body?.cancel().catch(() => undefined);
		return providerFailure('failed', `stream API: HTTP ${String(response.status)}`);
	}

	const reply = await readBody(response, MAX_REPLY_BYTES);
	if (!reply.ok) return providerFailure('outdated', `stream API reply: ${reply.message}`);
	try {
		const key = await crypto.subtle.importKey('raw', responseKey, 'AES-GCM', false, ['decrypt']);
		const plaintext = await crypto.subtle.decrypt(
			{
				name: 'AES-GCM',
				iv: reply.value.slice(0, REPLY_IV_LENGTH),
				additionalData: concatenate(
					new TextEncoder().encode(REPLY_CONTEXT),
					body.slice(0, BODY_HEADER_LENGTH)
				)
			},
			key,
			reply.value.slice(REPLY_IV_LENGTH)
		);
		const value: unknown = JSON.parse(new TextDecoder().decode(plaintext));
		return { ok: true, value };
	} catch {
		return providerFailure(
			'outdated',
			"stream API reply did not decrypt; the site's protocol changed"
		);
	}
}

/** The exports of `crush.wasm` this file uses. */
interface SealerExports {
	readonly memory: WebAssembly.Memory;
	alloc(size: number): number;
	seal_request(
		plaintextPointer: number,
		plaintextLength: number,
		seedPointer: number,
		seedLength: number,
		outputPointer: number,
		outputCapacity: number
	): number;
}

/**
 * Whether a `crush.wasm` instance exports what the sealer uses. A module only
 * exports numeric functions, so their presence is what can be checked.
 */
function isSealerExports(
	exports: WebAssembly.Exports
): exports is WebAssembly.Exports & SealerExports {
	return (
		exports['memory'] instanceof WebAssembly.Memory &&
		typeof exports['alloc'] === 'function' &&
		typeof exports['seal_request'] === 'function'
	);
}

/** A request sealed by `crush.wasm`: the body to POST, and the key that decrypts the reply. */
export interface SealedRequest {
	readonly body: Uint8Array<ArrayBuffer>;
	readonly responseKey: Uint8Array<ArrayBuffer>;
}

/**
 * Encrypts a request with the site's own `crush.wasm`. Returns the body to
 * POST and the AES key that decrypts the reply. See the layout notes above
 * `SEED_LENGTH`.
 *
 * Each call uses a fresh instance. That way its memory is freed with it, and
 * we never rely on the module's undocumented `dealloc`.
 *
 * Fails with "outdated" when the module doesn't export what the sealer uses,
 * or `seal_request` reports a failure. Rejects when the bundled module can't
 * be compiled or instantiated.
 */
export async function sealRequest(plaintext: Uint8Array): Promise<ProviderResult<SealedRequest>> {
	const { exports } = await WebAssembly.instantiate(await loadSealerModule());
	if (!isSealerExports(exports)) {
		return providerFailure('outdated', "crush.wasm doesn't export memory, alloc and seal_request");
	}
	const seed = crypto.getRandomValues(new Uint8Array(SEED_LENGTH));
	const outputCapacity = plaintext.length + OUTPUT_HEADROOM;

	const plaintextPointer = copyIntoMemory(exports, plaintext);
	const seedPointer = copyIntoMemory(exports, seed);
	const outputPointer = exports.alloc(outputCapacity);
	const outputLength = exports.seal_request(
		plaintextPointer,
		plaintext.length,
		seedPointer,
		seed.length,
		outputPointer,
		outputCapacity
	);
	if (outputLength <= RESPONSE_KEY_LENGTH + PUBLIC_KEY_COPY_LENGTH + BODY_HEADER_LENGTH) {
		const reason = `crush.wasm seal_request failed (returned ${String(outputLength)})`;
		return providerFailure('outdated', reason);
	}

	const output = new Uint8Array(exports.memory.buffer, outputPointer, outputLength).slice();
	return {
		ok: true,
		value: {
			responseKey: output.slice(0, RESPONSE_KEY_LENGTH),
			body: output.slice(RESPONSE_KEY_LENGTH + PUBLIC_KEY_COPY_LENGTH)
		}
	};
}

let sealerModule: Promise<WebAssembly.Module> | undefined;

/**
 * Compiles the bundled `crush.wasm` once per process. A failed compilation
 * is forgotten so the next call retries.
 */
function loadSealerModule(): Promise<WebAssembly.Module> {
	sealerModule ??= WebAssembly.compile(decodeBase64(CRUSH_WASM_BASE64)).catch((error: unknown) => {
		sealerModule = undefined;
		throw error;
	});
	return sealerModule;
}

function decodeBase64(base64: string): Uint8Array<ArrayBuffer> {
	const binary = atob(base64);
	const bytes = new Uint8Array(binary.length);
	for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
	return bytes;
}

/** Copies bytes into the module's memory and returns where they start. */
function copyIntoMemory(sealer: SealerExports, bytes: Uint8Array): number {
	const pointer = sealer.alloc(bytes.length);
	// Take the view only after `alloc`: growing memory detaches older views.
	new Uint8Array(sealer.memory.buffer, pointer, bytes.length).set(bytes);
	return pointer;
}

function concatenate(first: Uint8Array, second: Uint8Array): Uint8Array<ArrayBuffer> {
	const result = new Uint8Array(first.length + second.length);
	result.set(first);
	result.set(second, first.length);
	return result;
}
