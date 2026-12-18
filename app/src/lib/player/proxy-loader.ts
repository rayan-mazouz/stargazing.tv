/**
 * The loader hls.js fetches every playlist, key and segment with. hls.js works with the stream
 * hosts' real URLs (so relative URLs in playlists resolve against them), and this loader sends
 * each request to the stream proxy instead, restoring the real URL before hls.js sees the
 * answer. Segments go through the stream's own changes on arrival, before the demuxer sees them
 * (unwrapping Polaris's PNG images, putting the chosen audio of Rigel's first, rebuilding an MP4
 * file's range as an fMP4 fragment), and some files are answered without a request (an MP4
 * file's generated playlist and init segment). A ranged request answered with the whole file
 * (`200` instead of `206`) is an error: hls.js would take the whole file for the range. A URL the
 * proxy would refuse is a load error too, without asking it.
 * @module
 */

import {
	LoaderContextType,
	LoadStats,
	type HlsConfig,
	type Loader,
	type LoaderCallbacks,
	type LoaderConfiguration,
	type LoaderContext,
	type LoaderStats
} from 'hls.js';
import type { Result } from '#lib/result.ts';

/** A loader class, as hls.js's `loader` option takes it. */
export type LoaderClass = new (config: HlsConfig) => Loader<LoaderContext>;

/** A request, as the loader's hooks see it: the file, and where its byte range starts. */
export interface LoaderFile {
	readonly url: string;
	readonly type: LoaderContextType;
	/** The first byte of a ranged request; `undefined` for a whole file. */
	readonly rangeStart: number | undefined;
}

/** How the loader reaches the files. */
export interface ProxyLoaderOptions {
	/** The URL that fetches a stream host's file through the stream proxy, if it accepts it. */
	readonly proxyUrl: (url: string) => Result<string, unknown>;
	/**
	 * A segment's bytes as the demuxer must see them; `undefined` when they are unusable. Left out
	 * when the stream's segments play as they come.
	 */
	readonly segmentData:
		((data: ArrayBuffer, file: LoaderFile) => ArrayBuffer | undefined) | undefined;
	/**
	 * A file answered without a request (a playlist's text, or a segment's bytes), or `undefined`
	 * to fetch it. Left out when every file is fetched.
	 */
	readonly localFile: ((file: LoaderFile) => string | ArrayBuffer | undefined) | undefined;
}

/** hls.js's error code for a response it can't use. */
const UNUSABLE_RESPONSE_CODE = 0;

/** The status of a whole file, which a ranged request must never get. */
const FULL_RESPONSE_STATUS = 200;

/** The status the proxy answers a URL it refuses with. */
const REFUSED_URL_STATUS = 400;

/** The status of a file answered without a request. */
const LOCAL_ANSWER_STATUS = 200;

/**
 * A loader class that loads through `Base` (hls.js's `FetchLoader`), sending every request to the
 * stream proxy.
 */
export function proxyLoaderClass(Base: LoaderClass, options: ProxyLoaderOptions): LoaderClass {
	return class ProxyLoader implements Loader<LoaderContext> {
		readonly #inner: Loader<LoaderContext>;
		/** Puts the real URL back into the context of the request in flight. */
		#restore: (() => void) | undefined;
		/** The refusal of a URL, or a local answer, waiting to be given; aborting cancels it. */
		#pending: { cancelled: boolean } | undefined;
		/** The request answered locally last, and its statistics, which hls.js may read. */
		#localContext: LoaderContext | undefined;
		#localStats: LoaderStats | undefined;

		constructor(config: HlsConfig) {
			this.#inner = new Base(config);
		}

		get context(): LoaderContext | null {
			return this.#localContext ?? this.#inner.context;
		}

		get stats(): LoaderStats {
			return this.#localStats ?? this.#inner.stats;
		}

		getCacheAge(): number | null {
			return this.#inner.getCacheAge?.() ?? null;
		}

		getResponseHeader(name: string): string | null {
			return this.#inner.getResponseHeader?.(name) ?? null;
		}

		load(
			context: LoaderContext,
			config: LoaderConfiguration,
			callbacks: LoaderCallbacks<LoaderContext>
		): void {
			const url = context.url;
			// hls.js asks for a range only when `rangeEnd` is set (and non-zero).
			const ranged = context.rangeEnd !== undefined && context.rangeEnd > 0;
			const file: LoaderFile = {
				url,
				type: context.type,
				rangeStart: ranged ? (context.rangeStart ?? 0) : undefined
			};
			const local = options.localFile?.(file);
			if (local !== undefined) {
				this.#answer(context, callbacks, local);
				return;
			}
			this.#localContext = undefined;
			this.#localStats = undefined;
			const proxied = options.proxyUrl(url);
			if (!proxied.ok) {
				this.#refuse(context, callbacks);
				return;
			}
			const restore = (): void => {
				context.url = url;
			};
			this.#restore = restore;
			context.url = proxied.value;
			const isSegment = context.type === LoaderContextType.MEDIA_FRAGMENT;
			this.#inner.load(context, config, {
				onSuccess: (response, stats, loaded, details) => {
					restore();
					response.url = url;
					if (ranged && response.code === FULL_RESPONSE_STATUS) {
						const error = { code: FULL_RESPONSE_STATUS, text: 'whole file for a range' };
						callbacks.onError(error, loaded, details, stats);
						return;
					}
					const segmentData = options.segmentData;
					if (isSegment && segmentData !== undefined && response.data instanceof ArrayBuffer) {
						const data = segmentData(response.data, file);
						if (data === undefined) {
							const error = { code: UNUSABLE_RESPONSE_CODE, text: 'unreadable segment' };
							callbacks.onError(error, loaded, details, stats);
							return;
						}
						response.data = data;
					}
					callbacks.onSuccess(response, stats, loaded, details);
				},
				onError: (error, failed, details, stats) => {
					restore();
					callbacks.onError(error, failed, details, stats);
				},
				onTimeout: (stats, timedOut, details) => {
					restore();
					callbacks.onTimeout(stats, timedOut, details);
				},
				onAbort: (stats, aborted, details) => {
					restore();
					callbacks.onAbort?.(stats, aborted, details);
				}
			});
		}

		abort(): void {
			this.#cancelPending();
			this.#inner.abort();
			this.#restore?.();
		}

		destroy(): void {
			this.#cancelPending();
			this.#inner.destroy();
			this.#restore?.();
		}

		/**
		 * Reports a URL the proxy would refuse as a load error, after `load` returns, as a request
		 * that failed would.
		 */
		#refuse(context: LoaderContext, callbacks: LoaderCallbacks<LoaderContext>): void {
			this.#later(() => {
				const error = { code: REFUSED_URL_STATUS, text: 'stream URL refused' };
				callbacks.onError(error, context, null, this.#inner.stats);
			});
		}

		/** Answers `context` with `data` itself, after `load` returns, as a request that succeeded would. */
		#answer(
			context: LoaderContext,
			callbacks: LoaderCallbacks<LoaderContext>,
			data: string | ArrayBuffer
		): void {
			this.#localContext = context;
			this.#later(() => {
				const stats = new LoadStats();
				const now = performance.now();
				const length = typeof data === 'string' ? data.length : data.byteLength;
				stats.loading = { start: now, first: now, end: now };
				stats.loaded = length;
				stats.total = length;
				this.#localStats = stats;
				callbacks.onSuccess(
					{ url: context.url, data, code: LOCAL_ANSWER_STATUS },
					stats,
					context,
					null
				);
			});
		}

		/** Runs `task` after `load` returns, unless the request is aborted first. */
		#later(task: () => void): void {
			const pending = { cancelled: false };
			this.#pending = pending;
			this.#restore = undefined;
			queueMicrotask(() => {
				if (!pending.cancelled) task();
			});
		}

		#cancelPending(): void {
			if (this.#pending !== undefined) this.#pending.cancelled = true;
			this.#pending = undefined;
		}
	};
}
