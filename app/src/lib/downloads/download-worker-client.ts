/**
 * The page's side of the downloads worker: starts the worker on demand when a download runs, and
 * ends it once none does, so the engine (telescope included) costs nothing while nothing
 * downloads. Each run's file operations come back here, for the page to carry out with the
 * shell, and so does the stream proxy's one `POST`; their answers, and stop requests, go back to
 * the worker.
 * @module
 */

import { failure, success, type Result } from '#lib/result.ts';
import type { DownloadJob } from './download-engine.ts';
import type { DownloadError, DownloadFileError } from './download-error.ts';
import type {
	ChunkEncoding,
	FileOperation,
	PageMessage,
	WorkerMessage
} from './download-messages.ts';
import type { ResumePoint } from './download-order.ts';

/** What the page does for a run. */
export interface RunHandlers {
	/** Carries out a file operation; must always settle with an answer. */
	readonly file: (operation: FileOperation) => Promise<Result<undefined, DownloadFileError>>;
	readonly progress: (point: ResumePoint, fraction: number) => void;
}

/** The proxies' status for a request they couldn't send (the rules' `badGateway`). */
const BAD_GATEWAY_STATUS = 502;

interface Run {
	readonly handlers: RunHandlers;
	readonly ended: (result: Result<undefined, DownloadError>) => void;
}

/** Runs downloads in the downloads worker. */
export class DownloadWorkerClient {
	#worker: Worker | undefined;
	readonly #runs = new Map<string, Run>();

	/** Runs download `id`; settles when it ends, whole, failed or stopped. */
	run(
		id: string,
		job: DownloadJob,
		encoding: ChunkEncoding,
		handlers: RunHandlers
	): Promise<Result<undefined, DownloadError>> {
		if (this.#runs.has(id)) return Promise.resolve(failure({ kind: 'failed' }));
		return new Promise((resolve) => {
			this.#runs.set(id, { handlers, ended: resolve });
			this.#post({ type: 'start', id, job, encoding });
		});
	}

	/** Stops download `id`: it ends with `aborted` once the engine is out of its current step. */
	stop(id: string): void {
		if (this.#runs.has(id)) this.#post({ type: 'stop', id });
	}

	#post(message: PageMessage): void {
		this.#worker ??= this.#startWorker();
		this.#worker.postMessage(message);
	}

	#startWorker(): Worker {
		const worker = new Worker(new URL('./download-worker.ts', import.meta.url), {
			type: 'module',
			name: 'downloads'
		});
		worker.addEventListener('message', (event: MessageEvent<WorkerMessage>) => {
			this.#receive(event.data);
		});
		// The worker couldn't load, or crashed: every run it held fails.
		worker.addEventListener('error', () => {
			this.#stopWorker();
			for (const [id, run] of this.#runs) {
				this.#runs.delete(id);
				run.ended(failure({ kind: 'failed' }));
			}
		});
		return worker;
	}

	#stopWorker(): void {
		this.#worker?.terminate();
		this.#worker = undefined;
	}

	/**
	 * Sends the worker's `POST` through the stream proxy and hands its answer back; a failure to
	 * send it is the proxies' `502`.
	 */
	async #sendPost(message: Extract<WorkerMessage, { type: 'post' }>): Promise<void> {
		const { request, url, headerSet, body } = message;
		let answer: Extract<PageMessage, { type: 'posted' }>;
		try {
			// The worker stops waiting on its own when its download stops; the answer then goes unread.
			// Loaded on demand: only Betelgeuse's lookup posts.
			const { postThroughStreamProxy } = await import('#lib/platform/stream-post.ts');
			const response = await postThroughStreamProxy(
				url,
				headerSet,
				body,
				new AbortController().signal
			);
			answer = {
				type: 'posted',
				request,
				status: response.status,
				contentType: response.headers.get('content-type') ?? undefined,
				body: await response.arrayBuffer()
			};
		} catch {
			answer = {
				type: 'posted',
				request,
				status: BAD_GATEWAY_STATUS,
				contentType: undefined,
				body: new ArrayBuffer(0)
			};
		}
		this.#worker?.postMessage(answer, [answer.body]);
	}

	#receive(message: WorkerMessage): void {
		if (message.type === 'post') {
			void this.#sendPost(message);
			return;
		}
		const run = this.#runs.get(message.id);
		switch (message.type) {
			case 'file': {
				const { request } = message;
				const answering =
					run === undefined
						? Promise.resolve(failure<DownloadFileError>({ kind: 'failed' }))
						: run.handlers.file(message.operation);
				void answering
					.catch(() => failure<DownloadFileError>({ kind: 'failed' }))
					.then((result) => {
						this.#worker?.postMessage({ type: 'answer', request, result } satisfies PageMessage);
					});
				return;
			}
			case 'progress':
				run?.handlers.progress(message.point, message.fraction);
				return;
			case 'ended':
				this.#runs.delete(message.id);
				if (this.#runs.size === 0) this.#stopWorker();
				run?.ended(message.result.ok ? success(undefined) : message.result);
				return;
			default: {
				const unhandled: never = message;
				throw new Error(`Unhandled message: ${String(unhandled)}`);
			}
		}
	}
}
