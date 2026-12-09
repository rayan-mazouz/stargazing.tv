/**
 * Why a download stopped short, as a value the Downloads page turns into a message and a retry,
 * and why the shell couldn't write its file.
 * @module
 */

import type { StreamsError } from '#lib/streams/streams-error.ts';
import type { MediaFetchError } from './media-fetch.ts';

/**
 * Why the shell couldn't write a download's file: `missing` (the folder, or the file being
 * written, is gone), `shorter` (the file being written is shorter than where the download
 * resumes: it starts over), `full` (no space left), `denied` (no permission to write there),
 * `failed` (anything else).
 */
export interface DownloadFileError {
	readonly kind: 'missing' | 'shorter' | 'full' | 'denied' | 'failed';
}

/**
 * Why a download failed: no stream to download (`stream`, with the streams module's reason), a
 * file of the stream that couldn't be fetched (`media`) or read (`unreadableMedia`: a format the
 * engine can't write as one file; `undecryptable`: a key that doesn't decrypt it), the file
 * that couldn't be written (`file`), the engine stopped unexpectedly (`failed`: a bug), or the
 * download was stopped (`aborted`: paused, cancelled, or the app closing).
 */
export type DownloadError =
	| { readonly kind: 'stream'; readonly error: StreamsError }
	| { readonly kind: 'media'; readonly error: Exclude<MediaFetchError, 'aborted'> }
	| { readonly kind: 'unreadableMedia' }
	| { readonly kind: 'undecryptable' }
	| { readonly kind: 'file'; readonly error: DownloadFileError }
	| { readonly kind: 'failed' }
	| { readonly kind: 'aborted' };

/**
 * Why a failed download failed, as its list keeps it and the Downloads page says it: no stream of
 * the title (`notFound`), not out yet (`notAired`), streams in no format this device can download
 * (`unsupported`), the providers or their files failing (`unavailable`), no network (`network`),
 * the folder gone (`folderMissing`), no space (`full`), no permission (`denied`), another writing
 * failure (`writeFailed`), or a bug (`failed`).
 */
export const DOWNLOAD_FAILURES = [
	'notFound',
	'notAired',
	'unsupported',
	'unavailable',
	'network',
	'folderMissing',
	'full',
	'denied',
	'writeFailed',
	'failed'
] as const;

/** Why a failed download failed. */
export type DownloadFailure = (typeof DOWNLOAD_FAILURES)[number];

/** The failure `error` is, or `undefined` for a download that was only stopped. */
export function downloadFailureOf(error: DownloadError): DownloadFailure | undefined {
	switch (error.kind) {
		case 'aborted':
			return undefined;
		case 'stream':
			return streamFailureOf(error.error);
		case 'media':
			return error.error === 'network' || error.error === 'timeout' ? 'network' : 'unavailable';
		case 'unreadableMedia':
			return 'unsupported';
		case 'undecryptable':
			return 'unavailable';
		case 'file':
			return fileFailureOf(error.error);
		case 'failed':
			return 'failed';
		default: {
			const unhandled: never = error;
			throw new Error(`Unhandled download error: ${String(unhandled)}`);
		}
	}
}

function streamFailureOf(error: StreamsError): DownloadFailure | undefined {
	switch (error.kind) {
		case 'aborted':
			return undefined;
		case 'notFound':
		case 'notAired':
		case 'unsupported':
			return error.kind;
		case 'network':
		case 'timeout':
			return 'network';
		case 'upstream':
		case 'invalidResponse':
		case 'unavailable':
		case 'playbackFailed':
			return 'unavailable';
		default: {
			const unhandled: never = error.kind;
			throw new Error(`Unhandled streams error: ${String(unhandled)}`);
		}
	}
}

function fileFailureOf(error: DownloadFileError): DownloadFailure {
	switch (error.kind) {
		case 'missing':
			return 'folderMissing';
		case 'full':
		case 'denied':
			return error.kind;
		case 'shorter':
		case 'failed':
			return 'writeFailed';
		default: {
			const unhandled: never = error.kind;
			throw new Error(`Unhandled file error: ${String(unhandled)}`);
		}
	}
}
