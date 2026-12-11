/**
 * The stream API's encrypted exchange: a request sealed by the site's own
 * `crush.wasm`, and its reply decrypted. Apart from the requests it carries
 * (`stream-api.ts`), so that the app's end-to-end build can swap it for an
 * exchange in the clear with a fake stream API (`docs/architecture/tooling.md`).
 *
 * @module
 */
import { CRUSH_WASM_BASE64 } from './crush-wasm.ts';
import { readBody } from './http.ts';
import { providerFailure, type ProviderResult } from './provider-failure.ts';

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
 * Sends a JSON request to the stream API's encrypted `endpoint` (`POST /g`)
 * and returns the decrypted, still unvalidated, JSON reply.
 *
 * Fails with "outdated" when the request can't be sealed or the reply doesn't
 * decrypt (the site changed its protocol), "failed" on an HTTP error. Rejects
 * like `fetch` when the request itself fails.
 */
export async function exchangeSealed(
	endpoint: string,
	request: unknown,
	signal: AbortSignal
): Promise<ProviderResult<unknown>> {
	const sealed = await sealRequest(new TextEncoder().encode(JSON.stringify(request)));
	if (!sealed.ok) return sealed;
	const { body, responseKey } = sealed.value;
	const response = await fetch(endpoint, {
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
