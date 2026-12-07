/**
 * Tests of the hls.js loader: every request goes to the stream proxy, hls.js sees the real URLs,
 * and wrapped segments arrive unwrapped.
 * @module
 */

import Hls, {
	LoaderContextType,
	type Loader,
	type LoaderCallbacks,
	type LoaderConfiguration,
	type LoaderContext,
	type LoaderResponse,
	type LoaderStats
} from 'hls.js';
import { describe, expect, it } from 'vitest';
import { proxyLoaderClass } from './proxy-loader.ts';

/** Empty load statistics. */
function emptyStats(): LoaderStats {
	return {
		aborted: false,
		loaded: 0,
		retry: 0,
		total: 0,
		chunkCount: 0,
		bwEstimate: 0,
		loading: { start: 0, first: 0, end: 0 },
		parsing: { start: 0, end: 0 },
		buffering: { start: 0, first: 0, end: 0 }
	};
}

/** What the fake base loader saw, and the answer it gives. */
const seen: string[] = [];
let answer: (callbacks: LoaderCallbacks<LoaderContext>, context: LoaderContext) => void = () =>
	undefined;

/** A base loader that records the URL it is asked for and answers as the test says. */
class FakeLoader implements Loader<LoaderContext> {
	context: LoaderContext | null = null;
	stats = emptyStats();
	load(
		context: LoaderContext,
		_config: LoaderConfiguration,
		callbacks: LoaderCallbacks<LoaderContext>
	) {
		this.context = context;
		seen.push(context.url);
		answer(callbacks, context);
	}
	abort(): void {
		// Nothing in flight.
	}
	destroy(): void {
		this.context = null;
	}
}

/** The fields hls.js's type still requires, though hls.js no longer reads them. */
const legacyFields = { maxRetry: 0, timeout: 1000, retryDelay: 0, maxRetryDelay: 0 };
const configuration: LoaderConfiguration = {
	loadPolicy: {
		maxTimeToFirstByteMs: 1000,
		maxLoadTimeMs: 1000,
		timeoutRetry: null,
		errorRetry: null
	},
	...legacyFields
};

const proxyUrl = (url: string): string => `/stream?url=${encodeURIComponent(url)}`;

/** Loads `context` through a proxy loader and returns what hls.js receives. */
function load(
	context: LoaderContext,
	unwrapSegment: ((data: ArrayBuffer) => ArrayBuffer | undefined) | undefined
): { success?: LoaderResponse; error?: string; context?: LoaderContext } {
	const Loader = proxyLoaderClass(FakeLoader, { proxyUrl, unwrapSegment });
	const loader = new Loader(Hls.DefaultConfig);
	const received: { success?: LoaderResponse; error?: string; context?: LoaderContext } = {};
	loader.load(context, configuration, {
		onSuccess: (response, _stats, loaded) => {
			received.success = response;
			received.context = loaded;
		},
		onError: (error) => {
			received.error = error.text;
		},
		onTimeout: () => {
			received.error = 'timeout';
		}
	});
	return received;
}

describe('proxyLoaderClass', () => {
	it('asks the proxy, and hands hls.js the real URL back', () => {
		seen.length = 0;
		answer = (callbacks, context) => {
			callbacks.onSuccess({ url: context.url, data: '#EXTM3U' }, emptyStats(), context, null);
		};
		const url = 'https://cdn.example.com/hls/master.m3u8?token=a';
		const received = load(
			{ url, type: LoaderContextType.MANIFEST, responseType: 'text' },
			undefined
		);
		expect(seen).toEqual([
			'/stream?url=https%3A%2F%2Fcdn.example.com%2Fhls%2Fmaster.m3u8%3Ftoken%3Da'
		]);
		expect(received.success?.url).toBe(url);
		expect(received.context?.url).toBe(url);
	});

	it('unwraps segments, and only segments', () => {
		const wrapped = new Uint8Array([9, 9, 1, 2]).buffer;
		answer = (callbacks, context) => {
			callbacks.onSuccess({ url: context.url, data: wrapped }, emptyStats(), context, null);
		};
		const unwrap = (data: ArrayBuffer): ArrayBuffer => data.slice(2);
		const segment = load(
			{
				url: 'https://cdn.example.com/seg-1.png',
				type: LoaderContextType.MEDIA_FRAGMENT,
				responseType: 'arraybuffer'
			},
			unwrap
		);
		const data = segment.success?.data;
		expect(data instanceof ArrayBuffer ? [...new Uint8Array(data)] : data).toEqual([1, 2]);

		const key = load(
			{
				url: 'https://cdn.example.com/key',
				type: LoaderContextType.KEY,
				responseType: 'arraybuffer'
			},
			unwrap
		);
		expect(key.success?.data).toBe(wrapped);
	});

	it('fails a segment that can’t be unwrapped', () => {
		answer = (callbacks, context) => {
			callbacks.onSuccess(
				{ url: context.url, data: new ArrayBuffer(4) },
				emptyStats(),
				context,
				null
			);
		};
		const received = load(
			{
				url: 'https://cdn.example.com/seg-1.png',
				type: LoaderContextType.MEDIA_FRAGMENT,
				responseType: 'arraybuffer'
			},
			() => undefined
		);
		expect(received.error).toBe('unreadable wrapped segment');
	});

	it('fails a ranged request answered with the whole file', () => {
		answer = (callbacks, context) => {
			callbacks.onSuccess(
				{ url: context.url, data: new ArrayBuffer(4), code: 200 },
				emptyStats(),
				context,
				null
			);
		};
		const segment = {
			url: 'https://cdn.example.com/video.mp4',
			type: LoaderContextType.MEDIA_FRAGMENT,
			responseType: 'arraybuffer'
		} as const;
		const ranged = load({ ...segment, rangeStart: 0, rangeEnd: 1000 }, undefined);
		expect(ranged.error).toBe('whole file for a range');
		expect(load(segment, undefined).success?.code).toBe(200);
	});

	it('restores the real URL on errors too', () => {
		const context: LoaderContext = {
			url: 'https://cdn.example.com/a.m3u8',
			type: LoaderContextType.LEVEL,
			responseType: 'text'
		};
		answer = (callbacks, loaded) => {
			callbacks.onError({ code: 403, text: 'Forbidden' }, loaded, null, emptyStats());
		};
		expect(load(context, undefined).error).toBe('Forbidden');
		expect(context.url).toBe('https://cdn.example.com/a.m3u8');
	});
});
