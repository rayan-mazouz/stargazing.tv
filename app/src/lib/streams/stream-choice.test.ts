/**
 * Tests of the early-start rule: when the best stream so far can start, and which stream comes
 * next once one failed to play.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { playable } from './fixtures/streams.ts';
import { decideStream, type PendingProvider } from './stream-choice.ts';

const none: ReadonlySet<string> = new Set();

/** A pending provider. */
function pending(
	name: string,
	supports4k: boolean,
	unreliable = false,
	dub = false
): PendingProvider {
	return { name, supports4k, unreliable, dub };
}

describe('decideStream', () => {
	it('starts the original version before the dub of the same quality', () => {
		const vega = { ...playable('Vega', 1080), audio: 'original' } as const;
		const dub = {
			...playable('Vega Dub', 1080, { bandwidth: 9_000_000 }),
			audio: 'englishDub'
		} as const;
		expect(decideStream([dub, vega], [], none)).toEqual({ kind: 'start', stream: vega });
		// The dub waits for the original version, and starts without it once it can't come.
		expect(decideStream([dub], [pending('Vega', false)], none)).toEqual({ kind: 'wait' });
		expect(decideStream([dub], [pending('Vega', false, true)], none)).toEqual({
			kind: 'start',
			stream: dub
		});
		expect(decideStream([dub], [], new Set(['Vega']))).toEqual({ kind: 'start', stream: dub });
		// A better quality still comes first, dubbed or not.
		const nebula = playable('Nebula', 720);
		expect(decideStream([nebula, dub], [], none)).toEqual({ kind: 'start', stream: dub });
		// Another dub pending doesn't hold a dub back.
		expect(decideStream([dub], [pending('Other Dub', false, false, true)], none)).toEqual({
			kind: 'start',
			stream: dub
		});
	});

	it('waits while nothing playable has arrived, and gives up once nobody is left', () => {
		expect(decideStream([], [pending('Light', true)], none)).toEqual({ kind: 'wait' });
		expect(decideStream([], [pending('Light', true, true)], none)).toEqual({ kind: 'wait' });
		expect(decideStream([], [], none)).toEqual({ kind: 'exhausted' });
	});

	it('starts a 1080p stream at once when only providers without 4K are pending', () => {
		const nebula = playable('Nebula', 1080);
		expect(decideStream([nebula], [pending('Polaris', false)], none)).toEqual({
			kind: 'start',
			stream: nebula
		});
	});

	it('starts a letterboxed 1080p at once when only providers without 4K are pending', () => {
		// A probed 1916×800: a nominal height of 1078, a "1080p" all the same.
		const nebula = playable('Nebula', 800, { width: 1916, nominalHeight: 1078 });
		expect(decideStream([nebula], [pending('Polaris', false)], none)).toEqual({
			kind: 'start',
			stream: nebula
		});
		expect(decideStream([nebula], [pending('Light', true)], none)).toEqual({ kind: 'wait' });
	});

	it('waits for a provider that could offer a higher resolution', () => {
		expect(decideStream([playable('Nebula', 1080)], [pending('Light', true)], none)).toEqual({
			kind: 'wait'
		});
		expect(decideStream([playable('Nebula', 720)], [pending('Polaris', false)], none)).toEqual({
			kind: 'wait'
		});
	});

	it('waits on anyone while the best stream’s resolution is unknown', () => {
		expect(
			decideStream([playable('Polaris', undefined)], [pending('Nebula', false)], none)
		).toEqual({ kind: 'wait' });
	});

	it('doesn’t let an unreliable provider hold the start back', () => {
		const nebula = playable('Nebula', 1080);
		expect(decideStream([nebula], [pending('Light', true, true)], none)).toEqual({
			kind: 'start',
			stream: nebula
		});
	});

	it('starts the best stream received, whatever the order they came in', () => {
		const light = playable('Light', 2160);
		expect(
			decideStream([playable('Nebula', 1080), light], [pending('Polaris', false)], none)
		).toEqual({
			kind: 'start',
			stream: light
		});
	});

	it('leaves out the providers whose stream failed to play', () => {
		const nebula = playable('Nebula', 1080);
		const light = playable('Light', 2160);
		const failed = new Set(['Light']);
		expect(decideStream([light, nebula], [], failed)).toEqual({ kind: 'start', stream: nebula });
		expect(decideStream([light], [pending('Nebula', false)], failed)).toEqual({ kind: 'wait' });
		expect(decideStream([light], [], failed)).toEqual({ kind: 'exhausted' });
	});
});
