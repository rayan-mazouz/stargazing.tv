/**
 * Reading HTTP bodies with a size limit, and simple GET requests with a
 * timeout: the JSON of the library's APIs (provider list, subtitles, skip
 * times) and the text files of stream hosts (thumbnail indexes, chapters).
 * The requests a provider check makes are in `stream-hosts.ts`.
 *
 * @module
 */
import { startDeadline } from './deadline.ts';
import { failure, success, type Result } from './result.ts';

/** How long a `getText` or `getJson` request may take, answer included. */
export const API_TIMEOUT_MS = 10_000;

/** Largest JSON reply accepted from an API (the longest subtitle lists are about 200 KiB). */
const MAX_JSON_BYTES = 4 * 1024 * 1024;

/**
 * A body read with a size limit: its bytes, or, when it is longer than the limit, a message
 * saying so (`body is larger than … bytes`).
 */
export type LimitedBody =
	| { readonly ok: true; readonly value: Uint8Array<ArrayBuffer> }
	| { readonly ok: false; readonly message: string };

/**
 * Reads a whole body, refusing one longer than `maxBytes` without downloading
 * the rest of it.
 *
 * @throws The stream's error when reading fails (for example when the request is aborted).
 */
export async function readBody(response: Response, maxBytes: number): Promise<LimitedBody> {
	const bytes = await readUpTo(response, maxBytes + 1);
	if (bytes.length > maxBytes) {
		return { ok: false, message: `body is larger than ${String(maxBytes)} bytes` };
	}
	return { ok: true, value: bytes };
}

/**
 * Reads at most the first `length` bytes of a body, then cancels the rest.
 * Used to recognise a segment's format even when a host ignores `Range` and
 * sends the whole file.
 *
 * @throws The stream's error when reading fails.
 */
export async function readUpTo(
	response: Response,
	length: number
): Promise<Uint8Array<ArrayBuffer>> {
	const result = new Uint8Array(length);
	let filled = 0;
	const reader = response.body?.getReader();
	if (!reader) return result.slice(0, 0);
	try {
		while (filled < length) {
			const { done, value } = await reader.read();
			if (done) break;
			const chunk = value.subarray(0, length - filled);
			result.set(chunk, filled);
			filled += chunk.length;
		}
	} finally {
		if (filled >= length) await reader.cancel().catch(() => undefined);
		reader.releaseLock();
	}
	return result.slice(0, filled);
}

/** How `getText` sends its request. */
export interface TextRequest {
	/** Sends the request; defaults to the global `fetch`. */
	readonly fetch?: (
		url: string,
		init: { readonly headers: Readonly<Record<string, string>>; readonly signal: AbortSignal }
	) => Promise<Response>;
	readonly headers?: Readonly<Record<string, string>>;
	readonly signal: AbortSignal | undefined;
	/** Largest body accepted; a longer one is an `invalidResponse`. */
	readonly maxBytes: number;
}

/**
 * GETs a text file with a timeout (`API_TIMEOUT_MS`) and a size limit, and
 * returns its text, still unvalidated: the caller checks its content.
 */
export async function getText(url: string, request: TextRequest): Promise<Result<string>> {
	const deadline = startDeadline(request.signal, API_TIMEOUT_MS);
	const send = request.fetch ?? ((target, init) => fetch(target, init));
	try {
		const response = await send(url, { headers: request.headers ?? {}, signal: deadline.signal });
		if (!response.ok) {
			await response.body?.cancel().catch(() => undefined);
			const kind = response.status === 404 ? 'notFound' : 'upstream';
			const status = String(response.status);
			return failure(kind, `${describeUrl(url)}: HTTP ${status}`, response.status);
		}
		const body = await readBody(response, request.maxBytes);
		if (!body.ok) return failure('invalidResponse', `${describeUrl(url)}: ${body.message}`);
		return success(new TextDecoder().decode(body.value));
	} catch (error) {
		if (deadline.timedOut()) {
			const seconds = String(API_TIMEOUT_MS / 1000);
			return failure('timeout', `${describeUrl(url)}: no answer within ${seconds} s`);
		}
		if (request.signal?.aborted) return failure('aborted', `${describeUrl(url)}: aborted`);
		return failure('network', `${describeUrl(url)}: ${errorMessage(error)}`);
	} finally {
		deadline.dispose();
	}
}

/**
 * GETs JSON from one of the library's APIs (see `getText`) and returns it
 * still unvalidated: the caller checks its shape.
 */
export async function getJson(
	url: string,
	signal: AbortSignal | undefined
): Promise<Result<unknown>> {
	const text = await getText(url, { signal, maxBytes: MAX_JSON_BYTES });
	if (!text.ok) return text;
	try {
		const value: unknown = JSON.parse(text.value);
		return success(value);
	} catch {
		return failure('invalidResponse', `${describeUrl(url)}: reply is not JSON`);
	}
}

/** Names a request in messages by host and path, leaving out its query (which may hold tokens). */
export function describeUrl(url: string): string {
	const { host, pathname } = new URL(url);
	return `${host}${pathname}`;
}

/** The message of anything thrown. */
export function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
