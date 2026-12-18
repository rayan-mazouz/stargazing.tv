/**
 * What the page and the downloads worker tell each other. The worker runs the engine; the page
 * owns the files (the shell's bridge lives on the page) and the list of downloads, and sends the
 * stream proxy's one `POST` for the worker (Betelgeuse's stream request: on Android only the
 * page reaches the shell's plugin, which sends it). Both sides
 * come from the same build, so the messages are typed, not versioned: they never cross a
 * process or a release.
 * @module
 */

import type { PlaybackHeaderSet } from '#lib/platform/stream-proxy.ts';
import type { Result } from '#lib/result.ts';
import type { DownloadJob } from './download-engine.ts';
import type { DownloadError, DownloadFileError } from './download-error.ts';
import type { DownloadExtension, ResumePoint } from './download-order.ts';

/**
 * How the file's chunks cross to the shell: as bytes (the desktop shell's IPC copies them as
 * they are), or as base64 text (the Android shell's plugin calls carry JSON).
 */
export type ChunkEncoding = 'bytes' | 'base64';

/** A chunk of the file, in its encoding. */
export type FileChunk =
	| { readonly encoding: 'bytes'; readonly bytes: Uint8Array<ArrayBuffer> }
	| { readonly encoding: 'base64'; readonly text: string };

/** What the engine asks the page to do with the file. */
export type FileOperation =
	| { readonly kind: 'open'; readonly extension: DownloadExtension }
	| { readonly kind: 'write'; readonly offset: number; readonly chunk: FileChunk }
	| { readonly kind: 'subtitles'; readonly language: string; readonly text: string };

/** The page to the worker. */
export type PageMessage =
	| {
			readonly type: 'start';
			readonly id: string;
			readonly job: DownloadJob;
			readonly encoding: ChunkEncoding;
	  }
	| { readonly type: 'stop'; readonly id: string }
	| {
			readonly type: 'answer';
			readonly request: number;
			readonly result: Result<undefined, DownloadFileError>;
	  }
	/** The answer to the worker's `post`: its status, `Content-Type` and body. */
	| {
			readonly type: 'posted';
			readonly request: number;
			readonly status: number;
			readonly contentType: string | undefined;
			readonly body: ArrayBuffer;
	  };

/** The worker to the page. */
export type WorkerMessage =
	| {
			readonly type: 'file';
			readonly id: string;
			readonly request: number;
			readonly operation: FileOperation;
	  }
	| {
			readonly type: 'progress';
			readonly id: string;
			readonly point: ResumePoint;
			readonly fraction: number;
	  }
	| {
			readonly type: 'ended';
			readonly id: string;
			readonly result: Result<undefined, DownloadError>;
	  }
	/** The stream proxy's one `POST`, for the page to send (see `postThroughStreamProxy`). */
	| {
			readonly type: 'post';
			readonly request: number;
			readonly url: string;
			readonly headerSet: PlaybackHeaderSet;
			readonly body: string;
	  };
