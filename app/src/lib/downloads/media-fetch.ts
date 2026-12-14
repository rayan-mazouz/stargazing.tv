/**
 * Fetching a download's files (init segments, segments, keys) from the stream host, through the
 * stream proxy: a whole file, or its byte range with a `Range` (which must come back as that
 * range, `206`), read whole into memory up to a size cap, and abandoned when no byte arrives for
 * a while. A request that fails on the network, times out, or meets a `429` or a `5xx` is tried
 * again after a pause; any other answer is final.
 * @module
 */

import type { StreamHostFetch } from '#lib/platform/stream-proxy.ts';
import { failure, success, type Result } from '#lib/result.ts';
import type { MediaFile } from '#lib/streams/media-segments.ts';

/**
 * The largest file read. The biggest segments seen are under 20 MiB (4K HDR, ten seconds, in
 * December 2026); four times that leaves room for any real one while keeping a wrong answer from
 * filling the memory of a cheap device.
 */
export const MAXIMUM_MEDIA_FILE_BYTES = 80 * 1024 * 1024;

/** How long a file may go without sending a byte before the request is abandoned. */
export const MEDIA_IDLE_TIMEOUT_MS = 30_000;

/** The pauses before each new try of a failed request: three tries in all. */
export const MEDIA_RETRY_DELAYS_MS: readonly number[] = [2_000, 6_000];

/**
 * Why a file couldn't be fetched: `network`, `timeout` (nothing arrived for
 * {@link MEDIA_IDLE_TIMEOUT_MS}), `upstream` (an error status, or a range answered with another
 * part), `tooLarge` (over {@link MAXIMUM_MEDIA_FILE_BYTES}), `aborted`.
 */
export type MediaFetchError = 'network' | 'timeout' | 'upstream' | 'tooLarge' | 'aborted';

/** The `Range` header asking for `range`. */
function rangeHeader(range: NonNullable<MediaFile['byteRange']>): string {
	return `bytes=${String(range.offset)}-${String(range.offset + range.length - 1)}`;
}

/** Whether a request answered `status` (or failed with `error`) is worth another try. */
function isTransient(error: MediaFetchError, status: number | undefined): boolean {
	if (error === 'network' || error === 'timeout') return true;
	return status !== undefined && (status === 429 || status >= 500);
}

/** Waits `milliseconds`, or less when `signal` aborts. */
function pause(milliseconds: number, signal: AbortSignal): Promise<void> {
	return new Promise((resolve) => {
		const timer = setTimeout(done, milliseconds);
		function done(): void {
			clearTimeout(timer);
			signal.removeEventListener('abort', done);
			resolve();
		}
		signal.addEventListener('abort', done, { once: true });
	});
}

/** One try: the body of `file`, or why not, with the status it came with. */
async function fetchOnce(
	file: Pick<MediaFile, 'url' | 'headerSet' | 'byteRange'>,
	fetch: StreamHostFetch,
	signal: AbortSignal
): Promise<{ result: Result<Uint8Array<ArrayBuffer>, MediaFetchError>; status?: number }> {
	const controller = new AbortController();
	let timer: ReturnType<typeof setTimeout> | undefined;
	const restartTimer = (): void => {
		clearTimeout(timer);
		timer = setTimeout(() => {
			controller.abort();
		}, MEDIA_IDLE_TIMEOUT_MS);
	};
	const abort = (): void => {
		controller.abort();
	};
	signal.addEventListener('abort', abort, { once: true });
	if (signal.aborted) abort();
	restartTimer();
	try {
		const range = file.byteRange;
		const response = await fetch(file.url, {
			headers: range === undefined ? {} : { Range: rangeHeader(range) },
			headerSet: file.headerSet,
			signal: controller.signal
		});
		const expected = range === undefined ? response.ok : response.status === 206;
		if (!expected) {
			await response.body?.cancel().catch(() => undefined);
			return { result: failure('upstream'), status: response.status };
		}
		const body = await readCapped(response, restartTimer);
		if (body === undefined) return { result: failure('tooLarge') };
		if (range !== undefined && body.byteLength !== range.length)
			return { result: failure('upstream') };
		return { result: success(body) };
	} catch {
		if (signal.aborted) return { result: failure('aborted') };
		// Only the caller and the idle timer abort the request.
		return { result: failure(controller.signal.aborted ? 'timeout' : 'network') };
	} finally {
		clearTimeout(timer);
		signal.removeEventListener('abort', abort);
	}
}

/**
 * Reads a body whole, calling `received` with each chunk; `undefined` when it is over
 * {@link MAXIMUM_MEDIA_FILE_BYTES} (the rest is never downloaded).
 */
async function readCapped(
	response: Response,
	received: () => void
): Promise<Uint8Array<ArrayBuffer> | undefined> {
	const announced = Number(response.headers.get('content-length') ?? '0');
	if (announced > MAXIMUM_MEDIA_FILE_BYTES) {
		await response.body?.cancel().catch(() => undefined);
		return undefined;
	}
	const reader = response.body?.getReader();
	if (reader === undefined) return new Uint8Array();
	const chunks: Uint8Array[] = [];
	let length = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		received();
		length += value.byteLength;
		if (length > MAXIMUM_MEDIA_FILE_BYTES) {
			await reader.cancel().catch(() => undefined);
			return undefined;
		}
		chunks.push(value);
	}
	const bytes = new Uint8Array(length);
	let position = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, position);
		position += chunk.byteLength;
	}
	return bytes;
}

/** Fetches `file` (its byte range, when it has one), trying again after transient failures. */
export async function fetchMediaFile(
	file: Pick<MediaFile, 'url' | 'headerSet' | 'byteRange'>,
	fetch: StreamHostFetch,
	signal: AbortSignal
): Promise<Result<Uint8Array<ArrayBuffer>, MediaFetchError>> {
	for (let attempt = 0; ; attempt += 1) {
		const { result, status } = await fetchOnce(file, fetch, signal);
		const delay = MEDIA_RETRY_DELAYS_MS[attempt];
		if (result.ok || delay === undefined || !isTransient(result.error, status)) return result;
		await pause(delay, signal);
		if (signal.aborted) return failure('aborted');
	}
}
