/**
 * Tests of the player's keyboard shortcuts.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { playerShortcut } from './player-shortcuts.ts';

const press = (key: string, modifiers: { ctrlKey?: boolean; shiftKey?: boolean } = {}) => ({
	key,
	altKey: false,
	ctrlKey: modifiers.ctrlKey ?? false,
	metaKey: false,
	shiftKey: modifiers.shiftKey ?? false
});

describe('playerShortcut', () => {
	it.each([
		[' ', 'togglePlay'],
		['k', 'togglePlay'],
		['K', 'togglePlay'],
		['MediaPlayPause', 'togglePlay'],
		['ArrowLeft', 'seekBackward'],
		['ArrowRight', 'seekForward'],
		['ArrowUp', 'volumeUp'],
		['ArrowDown', 'volumeDown'],
		['F', 'fullscreen'],
		['m', 'mute'],
		['c', 'subtitles'],
		['MediaTrackNext', 'nextEpisode'],
		['p', 'pictureInPicture'],
		['t', 'cinema']
	])('%j: %s', (key, shortcut) => {
		expect(playerShortcut(press(key))).toBe(shortcut);
	});

	it('takes < and > with the Shift they need', () => {
		expect(playerShortcut(press('<', { shiftKey: true }))).toBe('slower');
		expect(playerShortcut(press('>', { shiftKey: true }))).toBe('faster');
	});

	it('leaves presses with Ctrl, and other keys, to the system', () => {
		expect(playerShortcut(press('f', { ctrlKey: true }))).toBeUndefined();
		expect(playerShortcut(press('x'))).toBeUndefined();
		expect(playerShortcut(press('Enter'))).toBeUndefined();
	});
});
