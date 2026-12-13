/**
 * Tests of the player's keyboard shortcuts, a held key running its shortcut once.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { playerShortcut } from './player-shortcuts.ts';

const press = (
	key: string,
	modifiers: { ctrlKey?: boolean; shiftKey?: boolean; repeat?: boolean } = {}
) => ({
	key,
	altKey: false,
	ctrlKey: modifiers.ctrlKey ?? false,
	metaKey: false,
	shiftKey: modifiers.shiftKey ?? false,
	repeat: modifiers.repeat ?? false
});

describe('playerShortcut', () => {
	it.each([
		[' ', 'togglePlay'],
		['k', 'togglePlay'],
		['K', 'togglePlay'],
		['f', 'fullscreen'],
		['F', 'fullscreen'],
		['m', 'mute'],
		['c', 'subtitles'],
		['MediaTrackNext', 'nextEpisode'],
		['p', 'pictureInPicture']
	])('%j: %s', (key, shortcut) => {
		expect(playerShortcut(press(key))).toEqual({ shortcut, runs: true });
	});

	it('takes < and > with the Shift they need', () => {
		expect(playerShortcut(press('<', { shiftKey: true }))).toEqual({
			shortcut: 'slower',
			runs: true
		});
		expect(playerShortcut(press('>', { shiftKey: true }))).toEqual({
			shortcut: 'faster',
			runs: true
		});
	});

	it("takes a held key's repeats without running them", () => {
		expect(playerShortcut(press(' ', { repeat: true }))).toEqual({
			shortcut: 'togglePlay',
			runs: false
		});
		expect(playerShortcut(press('>', { shiftKey: true, repeat: true }))).toEqual({
			shortcut: 'faster',
			runs: false
		});
		expect(playerShortcut(press('m', { repeat: true }))).toEqual({ shortcut: 'mute', runs: false });
	});

	it('leaves presses with Ctrl, other keys, and the actions’ keys alone', () => {
		expect(playerShortcut(press('m', { ctrlKey: true }))).toBeUndefined();
		expect(playerShortcut(press('x'))).toBeUndefined();
		expect(playerShortcut(press('Enter'))).toBeUndefined();
		expect(playerShortcut(press('ArrowLeft'))).toBeUndefined();
		expect(playerShortcut(press('MediaPlayPause'))).toBeUndefined();
	});
});
