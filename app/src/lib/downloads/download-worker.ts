/**
 * The downloads worker's entry point (AGENTS.md, Downloads): runs the engine for each download
 * the page starts, off the page's thread, and relays the engine's file operations to the page,
 * which owns the shell's bridge. Chunks of the file go out at most {@link CHUNK_BYTES} at a time,
 * in the encoding the shell takes, each answered before the next: the page never holds more than
 * one chunk per download.
 * @module
 */

import { fetchThroughStreamProxy, type StreamHostFetch } from '#lib/platform/stream-proxy.ts';
import { failure, type Result } from '#lib/result.ts';
import { base64Of } from './base64.ts';
import { DownloadRun, type DownloadOutput } from './download-engine.ts';
import type { DownloadFileError } from './download-error.ts';
import type {
	ChunkEncoding,
	FileChunk,
	FileOperation,
	PageMessage,
	WorkerMessage
} from './download-messages.ts';
import { createDownloadServices } from './download-services.ts';

/**
 * The largest chunk per message, by encoding: 4 MiB of bytes for the desktop shell's IPC, 1 MiB
 * (1.33 MiB of text) for the Android shell's plugin calls, whose JSON is copied a few times on
 * its way to the native side.
 */
const CHUNK_BYTES: Readonly<Record<ChunkEncoding, number>> = {
	bytes: 4 * 1024 * 1024,
	base64: 1024 * 1024
};

const runs = new Map<string, AbortController>();
const answers = new Map<number, (result: Result<undefined, DownloadFileError>) => void>();
const posts = new Map<number, (response: Response) => void>();
let lastRequest = 0;

/**
 * Reaches stream hosts through the stream proxy, as the page does, but asks the page to send its
 * one `POST`: on Android only the page reaches the shell's plugin, which sends it.
 */
const fetchFromWorker: StreamHostFetch = (url, init) => {
	const { headerSet, signal, body } = init;
	if (body === undefined) return fetchThroughStreamProxy(url, init);
	lastRequest += 1;
	const request = lastRequest;
	return new Promise((resolve, reject) => {
		const abort = (): void => {
			posts.delete(request);
			reject(
				signal.reason instanceof Error ? signal.reason : new DOMException('Aborted', 'AbortError')
			);
		};
		if (signal.aborted) {
			abort();
			return;
		}
		signal.addEventListener('abort', abort, { once: true });
		posts.set(request, (response) => {
			signal.removeEventListener('abort', abort);
			resolve(response);
		});
		send({ type: 'post', request, url, headerSet, body });
	});
};

const services = createDownloadServices(fetchFromWorker);

function send(message: WorkerMessage, transfer: Transferable[] = []): void {
	globalThis.postMessage(message, { transfer });
}

/** Asks the page to carry out `operation` for download `id`, and waits for its answer. */
function ask(
	id: string,
	operation: FileOperation,
	transfer: Transferable[] = []
): Promise<Result<undefined, DownloadFileError>> {
	lastRequest += 1;
	const request = lastRequest;
	return new Promise((resolve) => {
		answers.set(request, resolve);
		send({ type: 'file', id, request, operation }, transfer);
	});
}

/** `bytes` from `start`, at most one chunk, in `encoding`; a copy, so it can be transferred. */
function chunkOf(bytes: Uint8Array, start: number, encoding: ChunkEncoding): FileChunk {
	const part = bytes.slice(start, start + CHUNK_BYTES[encoding]);
	return encoding === 'bytes' ? { encoding, bytes: part } : { encoding, text: base64Of(part) };
}

/** The engine's output for download `id`: every operation relayed to the page. */
function outputFor(id: string, encoding: ChunkEncoding): DownloadOutput {
	return {
		open: (extension) => ask(id, { kind: 'open', extension }),
		async write(offset, bytes) {
			for (let start = 0; start === 0 || start < bytes.byteLength; start += CHUNK_BYTES[encoding]) {
				const chunk = chunkOf(bytes, start, encoding);
				const transfer = chunk.encoding === 'bytes' ? [chunk.bytes.buffer] : [];
				const written = await ask(id, { kind: 'write', offset: offset + start, chunk }, transfer);
				if (!written.ok) return written;
			}
			return { ok: true, value: undefined };
		},
		writeSubtitles: (language, text) => ask(id, { kind: 'subtitles', language, text }),
		progress: (point, fraction) => {
			send({ type: 'progress', id, point, fraction });
		}
	};
}

async function start(message: Extract<PageMessage, { type: 'start' }>): Promise<void> {
	const { id, job, encoding } = message;
	if (runs.has(id)) return;
	const controller = new AbortController();
	runs.set(id, controller);
	let result: Awaited<ReturnType<DownloadRun['run']>>;
	try {
		result = await new DownloadRun(job, outputFor(id, encoding), services, controller.signal).run();
	} catch {
		// A bug in the engine: the download fails, the worker goes on with the others.
		result = failure({ kind: 'failed' });
	}
	runs.delete(id);
	send({ type: 'ended', id, result });
}

globalThis.addEventListener('message', (event: MessageEvent<PageMessage>) => {
	const message = event.data;
	switch (message.type) {
		case 'start':
			void start(message);
			return;
		case 'stop':
			runs.get(message.id)?.abort();
			return;
		case 'answer':
			answers.get(message.request)?.(message.result);
			answers.delete(message.request);
			return;
		case 'posted': {
			const { status, contentType, body } = message;
			const headers: Record<string, string> =
				contentType === undefined ? {} : { 'content-type': contentType };
			// Statuses without a body can't be given one.
			const content = status === 204 || status === 205 ? null : body;
			posts.get(message.request)?.(new Response(content, { status, headers }));
			posts.delete(message.request);
			return;
		}
		default: {
			const unhandled: never = message;
			throw new Error(`Unhandled message: ${String(unhandled)}`);
		}
	}
});
