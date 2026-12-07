/**
 * The loader hls.js fetches every playlist, key and segment with. hls.js works with the stream
 * hosts' real URLs (so relative URLs in playlists resolve against them), and this loader sends
 * each request to the stream proxy instead, restoring the real URL before hls.js sees the
 * answer. Segments of a stream wrapped in PNG images (Polaris) are unwrapped on arrival, before
 * the demuxer sees them. A ranged request answered with the whole file (`200` instead of `206`)
 * is an error: hls.js would take the whole file for the range.
 * @module
 */

import {
	LoaderContextType,
	type HlsConfig,
	type Loader,
	type LoaderCallbacks,
	type LoaderConfiguration,
	type LoaderContext,
	type LoaderStats
} from 'hls.js';

/** A loader class, as hls.js's `loader` option takes it. */
export type LoaderClass = new (config: HlsConfig) => Loader<LoaderContext>;

/** How the loader reaches the files. */
export interface ProxyLoaderOptions {
	/** The URL that fetches a stream host's file through the stream proxy. */
	readonly proxyUrl: (url: string) => string;
	/** Unwraps a segment's bytes; `undefined` when they are unusable. */
	readonly unwrapSegment: ((data: ArrayBuffer) => ArrayBuffer | undefined) | undefined;
}

/** hls.js's error code for a response it can't use. */
const UNUSABLE_RESPONSE_CODE = 0;

/** The status of a whole file, which a ranged request must never get. */
const FULL_RESPONSE_STATUS = 200;

/**
 * A loader class that loads through `Base` (hls.js's `FetchLoader`), sending every request to the
 * stream proxy.
 */
export function proxyLoaderClass(Base: LoaderClass, options: ProxyLoaderOptions): LoaderClass {
	return class ProxyLoader implements Loader<LoaderContext> {
		readonly #inner: Loader<LoaderContext>;
		/** Puts the real URL back into the context of the request in flight. */
		#restore: (() => void) | undefined;

		constructor(config: HlsConfig) {
			this.#inner = new Base(config);
		}

		get context(): LoaderContext | null {
			return this.#inner.context;
		}

		get stats(): LoaderStats {
			return this.#inner.stats;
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
			const restore = (): void => {
				context.url = url;
			};
			this.#restore = restore;
			context.url = options.proxyUrl(url);
			const isSegment = context.type === LoaderContextType.MEDIA_FRAGMENT;
			// hls.js asks for a range only when `rangeEnd` is set (and non-zero).
			const ranged = context.rangeEnd !== undefined && context.rangeEnd > 0;
			this.#inner.load(context, config, {
				onSuccess: (response, stats, loaded, details) => {
					restore();
					response.url = url;
					if (ranged && response.code === FULL_RESPONSE_STATUS) {
						const error = { code: FULL_RESPONSE_STATUS, text: 'whole file for a range' };
						callbacks.onError(error, loaded, details, stats);
						return;
					}
					const unwrap = options.unwrapSegment;
					if (isSegment && unwrap !== undefined && response.data instanceof ArrayBuffer) {
						const data = unwrap(response.data);
						if (data === undefined) {
							const error = { code: UNUSABLE_RESPONSE_CODE, text: 'unreadable wrapped segment' };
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
			this.#inner.abort();
			this.#restore?.();
		}

		destroy(): void {
			this.#inner.destroy();
			this.#restore?.();
		}
	};
}
