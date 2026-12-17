/**
 * Tests of the hls.js loader: every request goes to the stream proxy, hls.js sees the real URLs,
 * segments arrive as the stream's changes leave them, some files are answered without a request,
 * and a URL the proxy would refuse fails without asking it.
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
import { failure, success, type Result } from '#lib/result.ts';
import { proxyLoaderClass, type LoaderFile, type ProxyLoaderOptions } from './proxy-loader.ts';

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

/** The proxy's URL for `url`, refusing any host but `cdn.example.com`. */
function proxyUrl(url: string): Result<string, 'notAllowed'> {
	return url.startsWith('https://cdn.example.com/')
		? success(`/stream?url=${encodeURIComponent(url)}`)
		: failure('notAllowed');
}

/** A proxy loader with the stream's changes `files` says. */
function proxyLoader(
	files: Partial<Pick<ProxyLoaderOptions, 'segmentData' | 'localFile'>> = {}
): Loader<LoaderContext> {
	const Loader = proxyLoaderClass(FakeLoader, {
		proxyUrl,
		segmentData: files.segmentData,
		localFile: files.localFile
	});
	return new Loader(Hls.DefaultConfig);
}

/** Loads `context` through a proxy loader and returns what hls.js receives. */
function load(
	context: LoaderContext,
	segmentData: ProxyLoaderOptions['segmentData'],
	loader = proxyLoader({ segmentData })
): { success?: LoaderResponse; error?: string; context?: LoaderContext } {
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

	it('changes segments, and only segments', () => {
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
		expect(received.error).toBe('unreadable segment');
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

	it('fails a URL the proxy would refuse, after loading returns, without asking it', async () => {
		seen.length = 0;
		const context: LoaderContext = {
			url: 'https://192.168.1.1/a.m3u8',
			type: LoaderContextType.LEVEL,
			responseType: 'text'
		};
		const received = load(context, undefined);
		expect(received.error).toBeUndefined();
		await Promise.resolve();
		expect(received.error).toBe('stream URL refused');
		expect(seen).toEqual([]);
		expect(context.url).toBe('https://192.168.1.1/a.m3u8');
	});

	it('hands a segment’s change where its range starts', () => {
		answer = (callbacks, context) => {
			callbacks.onSuccess(
				{ url: context.url, data: new ArrayBuffer(4), code: 206 },
				emptyStats(),
				context,
				null
			);
		};
		const files: LoaderFile[] = [];
		const segment = {
			url: 'https://cdn.example.com/video.mp4',
			type: LoaderContextType.MEDIA_FRAGMENT,
			responseType: 'arraybuffer'
		} as const;
		const record = (data: ArrayBuffer, file: LoaderFile): ArrayBuffer => {
			files.push(file);
			return data;
		};
		load({ ...segment, rangeStart: 6242, rangeEnd: 15292 }, record);
		load(segment, record);
		const { url, type } = segment;
		expect(files).toEqual([
			{ url, type, rangeStart: 6242 },
			{ url, type, rangeStart: undefined }
		]);
	});

	it('answers a local file after loading returns, without asking the proxy', async () => {
		seen.length = 0;
		const playlist = '#EXTM3U\n#EXT-X-ENDLIST\n';
		const loader = proxyLoader({
			localFile: ({ url, type }) =>
				url === 'https://cdn.example.com/video.mp4' && type === LoaderContextType.MANIFEST
					? playlist
					: undefined
		});
		const received = load(
			{
				url: 'https://cdn.example.com/video.mp4',
				type: LoaderContextType.MANIFEST,
				responseType: 'text'
			},
			undefined,
			loader
		);
		expect(received.success).toBeUndefined();
		await Promise.resolve();
		expect(received.success).toEqual({
			url: 'https://cdn.example.com/video.mp4',
			data: playlist,
			code: 200
		});
		expect(loader.stats.loaded).toBe(playlist.length);
		expect(seen).toEqual([]);
	});

	it('gives no local answer once aborted', async () => {
		const loader = proxyLoader({ localFile: () => new ArrayBuffer(8) });
		const received = load(
			{
				url: 'https://cdn.example.com/video.mp4',
				type: LoaderContextType.MEDIA_FRAGMENT,
				responseType: 'arraybuffer'
			},
			undefined,
			loader
		);
		loader.abort();
		await Promise.resolve();
		expect(received.success).toBeUndefined();
	});

	it('reports no refusal once aborted', async () => {
		const loader = proxyLoader();
		const received = load(
			{ url: 'https://192.168.1.1/a.m3u8', type: LoaderContextType.LEVEL, responseType: 'text' },
			undefined,
			loader
		);
		loader.abort();
		await Promise.resolve();
		expect(received.error).toBeUndefined();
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
