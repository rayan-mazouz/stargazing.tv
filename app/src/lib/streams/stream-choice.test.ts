/**
 * Tests of the early-start rule: when the best stream so far can start, and which stream comes
 * next once one failed to play.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { playable } from './fixtures/streams.ts';
import type { StreamAudio } from './stream-audio.ts';
import { decideStream, type PendingProvider } from './stream-choice.ts';

const none: ReadonlySet<string> = new Set();

/** A pending provider. */
function pending(
	name: string,
	supports4k: boolean,
	unreliable = false,
	audio?: StreamAudio,
	tier: 1 | 2 = 1,
	language?: string
): PendingProvider {
	return {
		name,
		supports4k,
		unreliable,
		audio,
		preferred: name.startsWith('Vega'),
		tier,
		language
	};
}

describe('decideStream', () => {
	it('plays a French-dubbed stream only when nothing else plays, or French is picked', () => {
		const vf = {
			...playable('Betelgeuse', 1080),
			tier: 2,
			audioLanguages: ['fr'],
			inAudioLanguage: false
		} as const;
		const english = { ...playable('Rigel', 480), tier: 2, audioLanguages: ['en'] } as const;
		expect(decideStream([vf, english], [], none, 'original')).toEqual({
			kind: 'start',
			stream: english
		});
		expect(decideStream([vf, english], [], none, 'original', 'fr')).toEqual({
			kind: 'start',
			stream: vf
		});
		const light = playable('Light', 2160);
		expect(decideStream([vf, light], [], none, 'original', 'fr')).toEqual({
			kind: 'start',
			stream: vf
		});
	});

	it('waits for a provider known to play the language picked, and only for one', () => {
		const light = playable('Light', 1080);
		const betelgeuse = pending('Betelgeuse', false, false, undefined, 2, 'fr');
		expect(decideStream([light], [betelgeuse], none, 'original', 'fr')).toEqual({ kind: 'wait' });
		expect(decideStream([light], [pending('Nebula', false)], none, 'original', 'fr')).toEqual({
			kind: 'start',
			stream: light
		});
		expect(decideStream([light], [betelgeuse], none, 'original')).toEqual({
			kind: 'start',
			stream: light
		});
	});

	it('plays a dub in the audio language first, waiting for a provider known to dub in it', () => {
		const vf = { ...playable('Betelgeuse', 720), tier: 2, audioLanguages: ['fr'] } as const;
		const light = { ...playable('Light', 1080), inAudioLanguage: false } as const;
		expect(decideStream([light, vf], [], none, 'original', undefined, 'fr')).toEqual({
			kind: 'start',
			stream: vf
		});
		const betelgeuse = pending('Betelgeuse', false, false, undefined, 2, 'fr');
		expect(decideStream([light], [betelgeuse], none, 'original', undefined, 'fr')).toEqual({
			kind: 'wait'
		});
		// Nor does a provider of unknown language hold a tier-one stream back for a tier-two one.
		expect(
			decideStream(
				[light],
				[pending('Rigel', false, false, undefined, 2)],
				none,
				'original',
				undefined,
				'fr'
			)
		).toEqual({ kind: 'start', stream: light });
	});

	it('plays a stream in the audio language before a tier-one one in another', () => {
		const korean = { ...playable('Light', 1080), inAudioLanguage: false } as const;
		const english = { ...playable('Rigel', 720), tier: 2 } as const;
		expect(decideStream([korean, english], [], none, 'original')).toEqual({
			kind: 'start',
			stream: english
		});
	});

	it('never waits on a tier-two provider for its quality alone', () => {
		const rigel = { ...playable('Rigel', 480), tier: 2 } as const;
		expect(
			decideStream([rigel], [pending('Capella', true, false, undefined, 2)], none, 'original')
		).toEqual({ kind: 'start', stream: rigel });
	});

	it('waits for the provider whose track played the language picked, though it declares none', () => {
		const light = playable('Light', 1080);
		const rigel = pending('Rigel', false, false, undefined, 2);
		expect(decideStream([light], [rigel], none, 'original', 'hi', 'en', 'Rigel')).toEqual({
			kind: 'wait'
		});
		expect(decideStream([light], [rigel], none, 'original', 'hi', 'en')).toEqual({
			kind: 'start',
			stream: light
		});
	});

	it('never waits on a tier-two provider when a tier-one provider has a stream', () => {
		const nebula = playable('Nebula', 720);
		expect(
			decideStream([nebula], [pending('Rigel', false, false, undefined, 2)], none, 'original')
		).toEqual({ kind: 'start', stream: nebula });
	});

	it('plays a tier-one stream before a better tier-two one, and waits on tier one for tier two', () => {
		const polaris = playable('Polaris', 480);
		const rigel = { ...playable('Rigel', 720), tier: 2 } as const;
		expect(decideStream([rigel, polaris], [], none, 'original')).toEqual({
			kind: 'start',
			stream: polaris
		});
		expect(decideStream([rigel], [pending('Nebula', false)], none, 'original')).toEqual({
			kind: 'wait'
		});
		expect(decideStream([rigel], [], none, 'original')).toEqual({ kind: 'start', stream: rigel });
	});

	it('starts Vega’s version in the audio picked before the other, whatever their quality', () => {
		const vega = { ...playable('Vega', 1080), preferred: true, audio: 'original' } as const;
		const dub = {
			...playable('Vega Dub', 1080, { bandwidth: 9_000_000 }),
			preferred: true,
			audio: 'englishDub'
		} as const;
		expect(decideStream([dub, vega], [], none, 'original')).toEqual({
			kind: 'start',
			stream: vega
		});
		expect(decideStream([vega, dub], [], none, 'englishDub')).toEqual({
			kind: 'start',
			stream: dub
		});
		// The dub waits for the original version, and starts without it once it can't come.
		const original = pending('Vega', false, false, 'original');
		expect(decideStream([dub], [original], none, 'original')).toEqual({ kind: 'wait' });
		expect(decideStream([dub], [{ ...original, unreliable: true }], none, 'original')).toEqual({
			kind: 'start',
			stream: dub
		});
		expect(decideStream([dub], [], new Set(['Vega']), 'original')).toEqual({
			kind: 'start',
			stream: dub
		});
		// Picked, the dub doesn't wait for the original version, which waits for it.
		expect(decideStream([dub], [original], none, 'englishDub')).toEqual({
			kind: 'start',
			stream: dub
		});
		const dubbing = pending('Vega Dub', false, false, 'englishDub');
		expect(decideStream([vega], [dubbing], none, 'englishDub')).toEqual({ kind: 'wait' });
		// The audio picked decides between Vega's versions, whatever their quality.
		const dubIn720 = { ...dub, startVariant: playable('Vega Dub', 720).startVariant } as const;
		expect(decideStream([vega, dubIn720], [], none, 'englishDub')).toEqual({
			kind: 'start',
			stream: dubIn720
		});
		// Another provider's better quality never beats Vega.
		const nebula = playable('Nebula', 2160);
		expect(decideStream([nebula, dub], [], none, 'original')).toEqual({
			kind: 'start',
			stream: dub
		});
		// A provider in the same audio pending doesn't hold it back.
		expect(decideStream([dub], [dubbing], none, 'original')).toEqual({
			kind: 'start',
			stream: dub
		});
	});

	it('starts Vega whenever it has a stream, whatever quality the others offer', () => {
		const vega = { ...playable('Vega', 720), preferred: true, audio: 'original' } as const;
		const light = playable('Light', 2160);
		expect(decideStream([light, vega], [], none, 'original')).toEqual({
			kind: 'start',
			stream: vega
		});
		// Vega answers first: the others, even with 4K, can't beat it.
		expect(decideStream([vega], [pending('Light', true)], none, 'original')).toEqual({
			kind: 'start',
			stream: vega
		});
		// Another provider's 4K waits for Vega, unless Vega's last lookups failed.
		const vegaPending = pending('Vega', false, false, 'original');
		expect(decideStream([light], [vegaPending], none, 'original')).toEqual({ kind: 'wait' });
		expect(decideStream([light], [{ ...vegaPending, unreliable: true }], none, 'original')).toEqual(
			{ kind: 'start', stream: light }
		);
		// Once Vega's stream failed to play, the others take over.
		expect(decideStream([light, vega], [], new Set(['Vega']), 'original')).toEqual({
			kind: 'start',
			stream: light
		});
	});

	it('waits while nothing playable has arrived, and gives up once nobody is left', () => {
		expect(decideStream([], [pending('Light', true)], none, 'original')).toEqual({ kind: 'wait' });
		expect(decideStream([], [pending('Light', true, true)], none, 'original')).toEqual({
			kind: 'wait'
		});
		expect(decideStream([], [], none, 'original')).toEqual({ kind: 'exhausted' });
	});

	it('starts a 1080p stream at once when only providers without 4K are pending', () => {
		const nebula = playable('Nebula', 1080);
		expect(decideStream([nebula], [pending('Polaris', false)], none, 'original')).toEqual({
			kind: 'start',
			stream: nebula
		});
	});

	it('starts a letterboxed 1080p at once when only providers without 4K are pending', () => {
		// A probed 1916×800: a nominal height of 1078, a "1080p" all the same.
		const nebula = playable('Nebula', 800, { width: 1916, nominalHeight: 1078 });
		expect(decideStream([nebula], [pending('Polaris', false)], none, 'original')).toEqual({
			kind: 'start',
			stream: nebula
		});
		expect(decideStream([nebula], [pending('Light', true)], none, 'original')).toEqual({
			kind: 'wait'
		});
	});

	it('waits for a provider that could offer a higher resolution', () => {
		expect(
			decideStream([playable('Nebula', 1080)], [pending('Light', true)], none, 'original')
		).toEqual({
			kind: 'wait'
		});
		expect(
			decideStream([playable('Nebula', 720)], [pending('Polaris', false)], none, 'original')
		).toEqual({
			kind: 'wait'
		});
	});

	it('waits on anyone while the best stream’s resolution is unknown', () => {
		expect(
			decideStream([playable('Polaris', undefined)], [pending('Nebula', false)], none, 'original')
		).toEqual({ kind: 'wait' });
	});

	it('doesn’t let an unreliable provider hold the start back', () => {
		const nebula = playable('Nebula', 1080);
		expect(decideStream([nebula], [pending('Light', true, true)], none, 'original')).toEqual({
			kind: 'start',
			stream: nebula
		});
	});

	it('starts the best stream received, whatever the order they came in', () => {
		const light = playable('Light', 2160);
		expect(
			decideStream([playable('Nebula', 1080), light], [pending('Polaris', false)], none, 'original')
		).toEqual({
			kind: 'start',
			stream: light
		});
	});

	it('leaves out the providers whose stream failed to play', () => {
		const nebula = playable('Nebula', 1080);
		const light = playable('Light', 2160);
		const failed = new Set(['Light']);
		expect(decideStream([light, nebula], [], failed, 'original')).toEqual({
			kind: 'start',
			stream: nebula
		});
		expect(decideStream([light], [pending('Nebula', false)], failed, 'original')).toEqual({
			kind: 'wait'
		});
		expect(decideStream([light], [], failed, 'original')).toEqual({ kind: 'exhausted' });
	});
});
