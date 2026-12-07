/**
 * Tests of seeking with taps: zones, double taps, runs of taps.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { seconds } from '#lib/seconds.ts';
import { NO_TAPS, registerTap, tapZone, type Tap, type TapAction } from './double-tap-seek.ts';

/** The actions of `taps`, in order, with a 10 s step. */
function actions(taps: readonly Tap[]): TapAction[] {
	let state = NO_TAPS;
	return taps.map((tap) => {
		const result = registerTap(state, tap, seconds(10));
		state = result.state;
		return result.action;
	});
}

describe('tapZone', () => {
	it('splits the player in thirds', () => {
		expect(tapZone(10, 900)).toBe('backward');
		expect(tapZone(450, 900)).toBe('middle');
		expect(tapZone(890, 900)).toBe('forward');
	});
});

describe('registerTap', () => {
	it('toggles the controls on a single tap', () => {
		expect(actions([{ zone: 'forward', at: 0 }])).toEqual([{ kind: 'toggleControls' }]);
	});

	it('seeks on a double tap, and adds a step with each further quick tap', () => {
		expect(
			actions([
				{ zone: 'forward', at: 0 },
				{ zone: 'forward', at: 200 },
				{ zone: 'forward', at: 450 },
				{ zone: 'forward', at: 700 }
			])
		).toEqual([
			{ kind: 'toggleControls' },
			{ kind: 'seek', by: 10, total: 10 },
			{ kind: 'seek', by: 10, total: 20 },
			{ kind: 'seek', by: 10, total: 30 }
		]);
		expect(
			actions([
				{ zone: 'backward', at: 0 },
				{ zone: 'backward', at: 100 }
			])
		).toEqual([{ kind: 'toggleControls' }, { kind: 'seek', by: -10, total: -10 }]);
	});

	it('starts over after a pause, on another side, or in the middle', () => {
		expect(
			actions([
				{ zone: 'forward', at: 0 },
				{ zone: 'forward', at: 400 },
				{ zone: 'backward', at: 500 },
				{ zone: 'middle', at: 600 },
				{ zone: 'middle', at: 700 }
			])
		).toEqual([
			{ kind: 'toggleControls' },
			{ kind: 'toggleControls' },
			{ kind: 'toggleControls' },
			{ kind: 'toggleControls' },
			{ kind: 'toggleControls' }
		]);
	});
});
