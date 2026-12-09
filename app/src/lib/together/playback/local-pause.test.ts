/**
 * Tests of the local pause's rules: what arriving states do (while it holds, and away from the
 * player), and what pressing play does.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { arrivingState, pressPlay } from './local-pause.ts';

describe('arrivingState', () => {
	const arrival = (localPause: boolean, playsRoomMedia: boolean, mediaChanged: boolean) =>
		arrivingState({ localPause, playsRoomMedia, mediaChanged });

	it("applies a state to the room's movie or episode playing, outside a local pause", () => {
		expect(arrival(false, true, false)).toBe('apply');
		expect(arrival(false, true, true)).toBe('apply');
	});

	it('records states during a local pause, opening a new movie or episode (paused)', () => {
		expect(arrival(true, true, false)).toBe('record');
		expect(arrival(true, false, true)).toBe('open');
	});

	it('opens the page of a movie or episode the room changes to', () => {
		expect(arrival(false, false, true)).toBe('open');
	});

	it('only records a change to the same movie or episode while the player shows another, or none', () => {
		expect(arrival(false, false, false)).toBe('record');
		expect(arrival(true, false, false)).toBe('record');
	});
});

describe('pressPlay', () => {
	it('catches up without a request during a local pause while the room plays', () => {
		expect(pressPlay(true, true)).toEqual({ catchUp: true, requestPlay: false });
	});

	it('catches up, then asks the room to play, during a local pause while the room is paused', () => {
		expect(pressPlay(true, false)).toEqual({ catchUp: true, requestPlay: true });
	});

	it('always asks the room to play outside a local pause, its own pause maybe on its way', () => {
		expect(pressPlay(false, false)).toEqual({ catchUp: false, requestPlay: true });
		expect(pressPlay(false, true)).toEqual({ catchUp: false, requestPlay: true });
	});
});
