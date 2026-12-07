/**
 * Tests of the remembered window state: its file, its validation, and where the window opens.
 * @module
 */

import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	loadWindowState,
	parseWindowState,
	placeWindow,
	saveWindowState,
	serializeWindowState
} from './window-state.ts';

const STATE = { bounds: { x: 100, y: 50, width: 1200, height: 700 }, maximized: true };
const DISPLAY = { x: 0, y: 0, width: 1920, height: 1040 };
const SECOND_DISPLAY = { x: 1920, y: 0, width: 1280, height: 1000 };

describe('the window state file', () => {
	it('round-trips through its text', () => {
		expect(parseWindowState(serializeWindowState(STATE))).toEqual(STATE);
	});

	it('carries its format name and version', () => {
		expect(JSON.parse(serializeWindowState(STATE))).toEqual({
			format: 'stargazing-window-state',
			version: 0,
			...STATE
		});
	});

	it.each([
		['', 'empty'],
		['{', 'not JSON'],
		['null', 'not an object'],
		[JSON.stringify({ ...JSON.parse(serializeWindowState(STATE)), version: 1 }), 'another version'],
		[
			JSON.stringify({
				format: 'stargazing-window-state',
				version: 0,
				bounds: { x: 0, y: 0, width: 0, height: 10 },
				maximized: false
			}),
			'a zero width'
		],
		[
			JSON.stringify({
				format: 'stargazing-window-state',
				version: 0,
				bounds: { x: 0.5, y: 0, width: 10, height: 10 },
				maximized: false
			}),
			'a fractional position'
		],
		[
			JSON.stringify({
				format: 'stargazing-window-state',
				version: 0,
				bounds: { x: 0, y: 0, width: 10, height: 10 },
				maximized: 'yes'
			}),
			'a wrong type'
		],
		[JSON.stringify({ ...JSON.parse(serializeWindowState(STATE)), extra: 1 }), 'an extra field']
	])('ignores %j (%s)', (text) => {
		expect(parseWindowState(text)).toBeUndefined();
	});
});

describe('placeWindow', () => {
	it('keeps bounds that lie on a display', () => {
		expect(placeWindow(STATE.bounds, [DISPLAY])).toEqual(STATE.bounds);
	});

	it('keeps bounds on a second display', () => {
		const bounds = { x: 2000, y: 100, width: 1000, height: 800 };
		expect(placeWindow(bounds, [DISPLAY, SECOND_DISPLAY])).toEqual(bounds);
	});

	it('shrinks a window larger than its display', () => {
		const bounds = { x: 0, y: 0, width: 3000, height: 2000 };
		expect(placeWindow(bounds, [DISPLAY])).toEqual({ x: 0, y: 0, width: 1920, height: 1040 });
	});

	it('keeps only the size when the title bar is off every display', () => {
		expect(placeWindow({ x: 5000, y: 100, width: 1000, height: 800 }, [DISPLAY])).toEqual({
			width: 1000,
			height: 800
		});
		expect(placeWindow({ x: 1850, y: 100, width: 1000, height: 800 }, [DISPLAY])).toEqual({
			width: 1000,
			height: 800
		});
		expect(placeWindow({ x: 100, y: -500, width: 1000, height: 400 }, [DISPLAY])).toEqual({
			width: 1000,
			height: 400
		});
	});

	it('never goes below the minimum size', () => {
		expect(placeWindow({ x: 0, y: 0, width: 100, height: 100 }, [DISPLAY])).toEqual({
			x: 0,
			y: 0,
			width: 480,
			height: 360
		});
	});
});

describe('saving and loading', () => {
	let folder: string;

	beforeEach(() => {
		folder = mkdtempSync(join(tmpdir(), 'stargazing-window-'));
	});

	afterEach(() => {
		rmSync(folder, { recursive: true, force: true });
	});

	it('loads what it saved, leaving no temporary file', () => {
		saveWindowState(folder, STATE);
		expect(loadWindowState(folder)).toEqual(STATE);
		expect(readdirSync(folder)).toEqual(['window-state.json']);
	});

	it('loads nothing from a missing or corrupt file', () => {
		expect(loadWindowState(folder)).toBeUndefined();
		writeFileSync(join(folder, 'window-state.json'), '{"format":');
		expect(loadWindowState(folder)).toBeUndefined();
	});
});
