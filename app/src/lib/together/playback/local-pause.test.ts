/**
 * Tests of the local pause's rules: what arriving states do while it holds, and what pressing
 * play does.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { arrivingState, pressPlay } from './local-pause.ts';

describe('arrivingState', () => {
	it('applies every state outside a local pause', () => {
		expect(arrivingState(false, false)).toBe('apply');
		expect(arrivingState(false, true)).toBe('apply');
	});

	it('records states during a local pause, loading a new media paused', () => {
		expect(arrivingState(true, false)).toBe('record');
		expect(arrivingState(true, true)).toBe('loadPaused');
	});
});

describe('pressPlay', () => {
	it('catches up without a request while the room plays', () => {
		expect(pressPlay(true, true)).toEqual({ catchUp: true, requestPlay: false });
		expect(pressPlay(false, true)).toEqual({ catchUp: true, requestPlay: false });
	});

	it('catches up, then asks the room to play, while the room is paused', () => {
		expect(pressPlay(true, false)).toEqual({ catchUp: true, requestPlay: true });
	});

	it('only asks the room to play when nothing is out of sync', () => {
		expect(pressPlay(false, false)).toEqual({ catchUp: false, requestPlay: true });
	});
});
