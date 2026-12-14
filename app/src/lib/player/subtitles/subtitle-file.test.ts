/**
 * Tests of subtitle files: decoding their text, the size cap, and fetching them from the right
 * place, each failure as a value.
 * @module
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SubtitleSource } from '#lib/streams/subtitle-sources.ts';
import {
	decodeSubtitleText,
	fetchSubtitleFile,
	MAX_SUBTITLE_FILE_BYTES,
	parseSubtitleFile,
	readLocalSubtitleFile
} from './subtitle-file.ts';

const SRT = '1\n00:00:01,000 --> 00:00:02,000\nCafé\n';

/** A subtitle source of `origin`. */
function source(origin: 'provider' | 'service', url: string): SubtitleSource {
	const file = { id: url, url, language: 'en', format: 'srt', hearingImpaired: false } as const;
	return origin === 'provider' ? { ...file, origin, headerSet: 'cinejoy' } : { ...file, origin };
}

describe('decodeSubtitleText', () => {
	it('reads UTF-8, UTF-16 with its mark, and falls back on Windows-1252', () => {
		expect(decodeSubtitleText(new TextEncoder().encode('Café'))).toBe('Café');
		expect(decodeSubtitleText(new Uint8Array([0xff, 0xfe, 0x43, 0x00, 0xe9, 0x00]))).toBe('Cé');
		expect(decodeSubtitleText(new Uint8Array([0xfe, 0xff, 0x00, 0x43, 0x00, 0xe9]))).toBe('Cé');
		expect(decodeSubtitleText(new Uint8Array([0x43, 0x61, 0x66, 0xe9]))).toBe('Café');
	});
});

describe('parseSubtitleFile', () => {
	it('reads WebVTT or SRT from the content, and refuses anything else', () => {
		const encode = (text: string): Uint8Array => new TextEncoder().encode(text);
		expect(parseSubtitleFile(encode(SRT))).toEqual({
			ok: true,
			value: [{ start: 1, end: 2, lines: ['Café'] }]
		});
		expect(parseSubtitleFile(encode('WEBVTT\n\n00:01.000 --> 00:02.000\nHi'))).toMatchObject({
			ok: true
		});
		expect(parseSubtitleFile(encode('<html></html>'))).toEqual({
			ok: false,
			error: { kind: 'invalid' }
		});
		expect(parseSubtitleFile(new Uint8Array(MAX_SUBTITLE_FILE_BYTES + 1))).toEqual({
			ok: false,
			error: { kind: 'tooLarge' }
		});
	});
});

describe('readLocalSubtitleFile', () => {
	it('reads a file from the device, refusing one over the cap before reading it', async () => {
		expect(await readLocalSubtitleFile(new Blob([SRT]))).toMatchObject({ ok: true });
		const huge = new Blob([new Uint8Array(MAX_SUBTITLE_FILE_BYTES + 1)]);
		expect(await readLocalSubtitleFile(huge)).toEqual({
			ok: false,
			error: { kind: 'tooLarge' }
		});
	});
});

describe('fetchSubtitleFile', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('fetches a provider’s captions through the stream proxy, and the service’s directly', async () => {
		const asked: string[] = [];
		vi.stubGlobal('fetch', (url: string) => {
			asked.push(url);
			return Promise.resolve(new Response(SRT));
		});
		const signal = new AbortController().signal;
		await fetchSubtitleFile(source('provider', 'https://light.example.com/sub-en.vtt'), signal);
		await fetchSubtitleFile(source('service', 'https://subs2.wing.st/file/1.srt'), signal);
		expect(asked).toEqual([
			'/stream?url=https%3A%2F%2Flight.example.com%2Fsub-en.vtt&headers=cinejoy',
			'https://subs2.wing.st/file/1.srt'
		]);
	});

	it('stops reading a body over the cap, and reports errors as values', async () => {
		const chunk = new Uint8Array(1024 * 1024);
		let pulled = 0;
		const endless = new ReadableStream<Uint8Array>({
			pull(controller) {
				pulled++;
				controller.enqueue(chunk);
			}
		});
		vi.stubGlobal('fetch', () => Promise.resolve(new Response(endless)));
		const signal = new AbortController().signal;
		const service = source('service', 'https://subs2.wing.st/file/1.srt');
		expect(await fetchSubtitleFile(service, signal)).toEqual({
			ok: false,
			error: { kind: 'tooLarge' }
		});
		expect(pulled).toBeLessThan(8);

		vi.stubGlobal('fetch', () => Promise.resolve(new Response('', { status: 403 })));
		expect(await fetchSubtitleFile(service, signal)).toEqual({
			ok: false,
			error: { kind: 'upstream' }
		});

		vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
		expect(await fetchSubtitleFile(service, signal)).toEqual({
			ok: false,
			error: { kind: 'network' }
		});

		const controller = new AbortController();
		controller.abort();
		vi.stubGlobal('fetch', (_url: string, init: RequestInit) =>
			init.signal?.aborted === true
				? Promise.reject(new DOMException('aborted', 'AbortError'))
				: Promise.resolve(new Response(SRT))
		);
		expect(await fetchSubtitleFile(service, controller.signal)).toEqual({
			ok: false,
			error: { kind: 'aborted' }
		});
	});

	it('gives up on a file that takes too long', async () => {
		vi.useFakeTimers();
		vi.stubGlobal(
			'fetch',
			(_url: string, init: RequestInit) =>
				new Promise((_resolve, reject) => {
					init.signal?.addEventListener('abort', () => {
						reject(new DOMException('aborted', 'AbortError'));
					});
				})
		);
		const result = fetchSubtitleFile(
			source('service', 'https://subs2.wing.st/file/1.srt'),
			new AbortController().signal
		);
		await vi.advanceTimersByTimeAsync(15_000);
		expect(await result).toEqual({ ok: false, error: { kind: 'timeout' } });
		vi.useRealTimers();
	});
});
