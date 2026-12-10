/**
 * Tests of the local pause's rules: what arriving states do (while it holds, with the player on
 * another movie or episode, and with the player closed), and what pressing play does.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { arrivingState, pressPlay, type PlayerHolding } from './local-pause.ts';

describe('arrivingState', () => {
	const arrival = (
		localPause: boolean,
		playsRoomMedia: boolean,
		holds: PlayerHolding,
		mediaChanged: boolean
	) => arrivingState({ localPause, playsRoomMedia, holds, mediaChanged });

	it("applies a state to the room's movie or episode playing, outside a local pause", () => {
		expect(arrival(false, true, 'room', false)).toBe('apply');
		expect(arrival(false, true, 'room', true)).toBe('apply');
	});

	it('records states during a local pause, switching to a new movie or episode (paused)', () => {
		expect(arrival(true, true, 'room', false)).toBe('record');
		expect(arrival(true, false, 'other', true)).toBe('switch');
		expect(arrival(true, false, 'nothing', true)).toBe('open');
	});

	it("switches an open player that holds another movie or episode than the room's", () => {
		expect(arrival(false, false, 'other', true)).toBe('switch');
		expect(arrival(false, false, 'other', false)).toBe('switch');
	});

	it('opens the page of a movie or episode the room changes to, with the player closed', () => {
		expect(arrival(false, false, 'nothing', true)).toBe('open');
	});

	it("only records a change to the same movie or episode with the player closed, or on its way to the room's", () => {
		expect(arrival(false, false, 'nothing', false)).toBe('record');
		expect(arrival(true, false, 'nothing', false)).toBe('record');
		expect(arrival(false, false, 'room', true)).toBe('record');
		expect(arrival(false, false, 'room', false)).toBe('record');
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
