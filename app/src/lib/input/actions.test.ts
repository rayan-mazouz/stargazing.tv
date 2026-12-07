/**
 * Tests of the key mapping: each key the app reacts to, and keys it leaves alone.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { isDirection, keyAction, type KeyPress } from './actions.ts';

function press(key: string, modifiers: Partial<KeyPress> = {}): KeyPress {
	return { key, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...modifiers };
}

describe('keyAction', () => {
	it.each([
		['ArrowUp', 'up'],
		['ArrowDown', 'down'],
		['ArrowLeft', 'left'],
		['ArrowRight', 'right'],
		['Enter', 'select'],
		['Escape', 'back'],
		['GoBack', 'back'],
		['BrowserBack', 'back'],
		['MediaPlayPause', 'playPause'],
		['MediaFastForward', 'seekForward'],
		['MediaRewind', 'seekBackward'],
		['ContextMenu', 'menu']
	])('maps %s to %s', (key, action) => {
		expect(keyAction(press(key))).toBe(action);
	});

	it('leaves other keys alone', () => {
		expect(keyAction(press('a'))).toBeUndefined();
		expect(keyAction(press(' '))).toBeUndefined();
		expect(keyAction(press('Tab'))).toBeUndefined();
		expect(keyAction(press('Unidentified'))).toBeUndefined();
	});

	it('leaves keys pressed with a modifier to the browser', () => {
		expect(keyAction(press('ArrowLeft', { altKey: true }))).toBeUndefined();
		expect(keyAction(press('ArrowRight', { shiftKey: true }))).toBeUndefined();
		expect(keyAction(press('Enter', { ctrlKey: true }))).toBeUndefined();
		expect(keyAction(press('ArrowUp', { metaKey: true }))).toBeUndefined();
	});
});

describe('isDirection', () => {
	it('tells directions from other actions', () => {
		expect(isDirection('left')).toBe(true);
		expect(isDirection('down')).toBe(true);
		expect(isDirection('select')).toBe(false);
		expect(isDirection('back')).toBe(false);
	});
});
