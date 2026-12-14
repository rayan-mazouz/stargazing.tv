/**
 * Subtitle files, from wherever they come: a provider's captions (on its stream host, through the
 * stream proxy), the subtitle service's files (fetched directly), or a file the user opens from
 * the device. All three are read with the same size cap and the same parsers, and any failure is
 * a value: a file that can't be read leaves the video without subtitles, nothing more.
 * @module
 */

import { withoutAds } from './subtitle-ads.ts';
import { fetchThroughStreamProxy } from '#lib/platform/stream-proxy.ts';
import { failure, success, type Result } from '#lib/result.ts';
import type { SubtitleSource } from '#lib/streams/subtitle-sources.ts';
import { parseSrt } from './parse-srt.ts';
import { isWebVtt, parseWebVtt } from './parse-webvtt.ts';
import type { SubtitleCue } from './subtitle-cues.ts';

/**
 * The largest subtitle file read. The longest real ones (three-hour films with captions for the
 * deaf and hard of hearing) are under 400 KiB; 4 MiB leaves room for any real file while keeping
 * a wrong one (a video, a huge page) from filling memory.
 */
export const MAX_SUBTITLE_FILE_BYTES = 4 * 1024 * 1024;

/** How long a subtitle file may take to arrive, whole. */
export const SUBTITLE_FETCH_TIMEOUT_MS = 15_000;

/**
 * Why a subtitle file can't be shown: it couldn't be fetched (`network`, `timeout`, `upstream`
 * for an error status, `aborted`), is over {@link MAX_SUBTITLE_FILE_BYTES} (`tooLarge`), or holds
 * no cue SRT or WebVTT can read (`invalid`).
 */
export interface SubtitleFileError {
	readonly kind: 'network' | 'timeout' | 'upstream' | 'aborted' | 'tooLarge' | 'invalid';
}

/** The cues of a subtitle file, or why there are none. */
export type SubtitleFileResult = Result<readonly SubtitleCue[], SubtitleFileError>;

/** UTF-16 byte order marks, which some SRT files written on Windows start with. */
const UTF16_LITTLE_ENDIAN_MARK = [0xff, 0xfe];
const UTF16_BIG_ENDIAN_MARK = [0xfe, 0xff];

/**
 * The text of a subtitle file: UTF-16 when its byte order mark says so, otherwise UTF-8, or, when
 * the bytes aren't valid UTF-8, Windows-1252 (what older SRT files of Western languages use).
 */
export function decodeSubtitleText(bytes: Uint8Array): string {
	const startsWith = (mark: readonly number[]): boolean =>
		mark.every((byte, index) => bytes[index] === byte);
	if (startsWith(UTF16_LITTLE_ENDIAN_MARK)) return new TextDecoder('utf-16le').decode(bytes);
	if (startsWith(UTF16_BIG_ENDIAN_MARK)) return new TextDecoder('utf-16be').decode(bytes);
	try {
		return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
	} catch {
		return new TextDecoder('windows-1252').decode(bytes);
	}
}

/**
 * The cues of a subtitle file's bytes, WebVTT or SRT as its content says, without the subtitle
 * sites' advertising and credits.
 */
export function parseSubtitleFile(bytes: Uint8Array): SubtitleFileResult {
	if (bytes.byteLength > MAX_SUBTITLE_FILE_BYTES) return failure({ kind: 'tooLarge' });
	const text = decodeSubtitleText(bytes);
	const cues = withoutAds(isWebVtt(text) ? parseWebVtt(text) : parseSrt(text));
	return cues.length > 0 ? success(cues) : failure({ kind: 'invalid' });
}

/**
 * Reads at most {@link MAX_SUBTITLE_FILE_BYTES} of a body, or `undefined` when it is longer (the
 * rest is never downloaded).
 */
async function readCapped(response: Response): Promise<Uint8Array | undefined> {
	const announced = Number(response.headers.get('content-length') ?? '0');
	if (announced > MAX_SUBTITLE_FILE_BYTES) {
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
		length += value.byteLength;
		if (length > MAX_SUBTITLE_FILE_BYTES) {
			await reader.cancel().catch(() => undefined);
			return undefined;
		}
		chunks.push(value);
	}
	const bytes = new Uint8Array(length);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return bytes;
}

/** Sends the request for `source`: through the stream proxy for a provider's, directly otherwise. */
function request(source: SubtitleSource, signal: AbortSignal): Promise<Response> {
	if (source.origin === 'provider') {
		return fetchThroughStreamProxy(source.url, {
			headers: {},
			headerSet: source.headerSet,
			signal
		});
	}
	return fetch(source.url, { signal, credentials: 'omit' });
}

/** Fetches and reads the subtitle file of `source`, within {@link SUBTITLE_FETCH_TIMEOUT_MS}. */
export async function fetchSubtitleFile(
	source: SubtitleSource,
	signal: AbortSignal
): Promise<SubtitleFileResult> {
	const controller = new AbortController();
	const abort = (): void => {
		controller.abort();
	};
	const timer = setTimeout(abort, SUBTITLE_FETCH_TIMEOUT_MS);
	signal.addEventListener('abort', abort, { once: true });
	if (signal.aborted) abort();
	try {
		const response = await request(source, controller.signal);
		if (!response.ok) {
			await response.body?.cancel().catch(() => undefined);
			return failure({ kind: 'upstream' });
		}
		const bytes = await readCapped(response);
		return bytes === undefined ? failure({ kind: 'tooLarge' }) : parseSubtitleFile(bytes);
	} catch {
		if (signal.aborted) return failure({ kind: 'aborted' });
		// Only the caller and the timer abort the request.
		return failure({ kind: controller.signal.aborted ? 'timeout' : 'network' });
	} finally {
		clearTimeout(timer);
		signal.removeEventListener('abort', abort);
	}
}

/** Reads a subtitle file the user opened from the device ("Load a file…"). */
export async function readLocalSubtitleFile(file: Blob): Promise<SubtitleFileResult> {
	if (file.size > MAX_SUBTITLE_FILE_BYTES) return failure({ kind: 'tooLarge' });
	try {
		return parseSubtitleFile(new Uint8Array(await file.arrayBuffer()));
	} catch {
		// The file became unreadable (removed, permission withdrawn) between picking and reading.
		return failure({ kind: 'invalid' });
	}
}
