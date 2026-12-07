/**
 * Tests of a stream reduced to what this device decodes, and of the order of streams.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { playable, telescopeStream, telescopeVariant } from './fixtures/streams.ts';
import { comparePlayableStreams, playableStream } from './playable-stream.ts';

describe('playableStream', () => {
	const stream = telescopeStream('Light', [
		telescopeVariant(2160, { hdr: true }),
		telescopeVariant(1080),
		telescopeVariant(720)
	]);

	it('keeps the decodable variants and starts with the best smooth one', () => {
		const result = playableStream(stream, ['supported', 'smooth', 'unsupported']);
		expect(result?.variants.map((variant) => [variant.height, variant.smooth])).toEqual([
			[2160, false],
			[1080, true]
		]);
		expect(result?.startVariant.height).toBe(1080);
		expect(result?.duration).toBe(3600);
	});

	it('starts with the best variant when none is smooth', () => {
		expect(
			playableStream(stream, ['supported', 'supported', 'supported'])?.startVariant.height
		).toBe(2160);
	});

	it('gives nothing when no variant decodes', () => {
		expect(playableStream(stream, ['unsupported', 'unsupported', 'unsupported'])).toBeUndefined();
		expect(playableStream(stream, [])).toBeUndefined();
	});
});

describe('comparePlayableStreams', () => {
	it('orders by resolution, then bandwidth, an unknown resolution last', () => {
		const streams = [
			playable('Polaris', undefined),
			playable('Nebula', 720),
			playable('Light', 1080)
		];
		expect(streams.toSorted(comparePlayableStreams).map((stream) => stream.provider)).toEqual([
			'Light',
			'Nebula',
			'Polaris'
		]);
	});
});
