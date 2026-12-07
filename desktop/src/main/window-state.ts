/**
 * The main window's size, position and maximized state, remembered between launches in
 * `window-state.json` in the app's data folder. The file is validated like any input (a corrupt
 * or foreign file is ignored), and a remembered position is used only if it is still on a
 * display, so a window never opens off screen after a monitor was unplugged.
 * @module
 */

import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as v from 'valibot';

/** The window's minimum size, in device-independent pixels: the app is responsive below it. */
export const MINIMUM_WINDOW_SIZE = { width: 480, height: 360 } as const;

/** The size of a window opened for the first time. */
export const DEFAULT_WINDOW_SIZE = { width: 1280, height: 800 } as const;

/** How much of a window's top edge must lie on a display for its position to be kept. */
const MINIMUM_VISIBLE = { width: 120, height: 48 } as const;

/** The file's name, in the app's data folder. */
const WINDOW_STATE_FILE = 'window-state.json';

/** The file's format name and version (`AGENTS.md`, Formats). */
const WINDOW_STATE_FORMAT = 'stargazing-window-state';
const WINDOW_STATE_VERSION = 0;

/** A rectangle on the screen, in device-independent pixels. */
export interface Rectangle {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
}

const coordinateSchema = v.pipe(v.number(), v.safeInteger());
const lengthSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(1), v.maxValue(100_000));

const windowStateSchema = v.strictObject({
	format: v.literal(WINDOW_STATE_FORMAT),
	version: v.literal(WINDOW_STATE_VERSION),
	bounds: v.strictObject({
		x: coordinateSchema,
		y: coordinateSchema,
		width: lengthSchema,
		height: lengthSchema
	}),
	maximized: v.boolean()
});

/** The remembered state of the window. */
export interface WindowState {
	/** The window's bounds when not maximized. */
	readonly bounds: Rectangle;
	/** Whether the window was maximized. */
	readonly maximized: boolean;
}

/** The state in a file's `text`, or `undefined` if it isn't a valid window state. */
export function parseWindowState(text: string): WindowState | undefined {
	let json: unknown;
	try {
		json = JSON.parse(text);
	} catch {
		return undefined;
	}
	const result = v.safeParse(windowStateSchema, json);
	if (!result.success) return undefined;
	return { bounds: result.output.bounds, maximized: result.output.maximized };
}

/** The file's text for `state`. */
export function serializeWindowState(state: WindowState): string {
	return JSON.stringify({
		format: WINDOW_STATE_FORMAT,
		version: WINDOW_STATE_VERSION,
		bounds: state.bounds,
		maximized: state.maximized
	});
}

/** The overlap of two rectangles' areas, as a width and a height (zero when apart). */
function overlap(a: Rectangle, b: Rectangle): { width: number; height: number } {
	return {
		width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)),
		height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
	};
}

/**
 * The bounds to open the window with: the remembered ones (at least the minimum size), shrunk to
 * fit their display, if enough of their top edge (where the title bar is) lies on one of
 * `workAreas`; otherwise only the remembered size, for the system to place.
 */
export function placeWindow(
	bounds: Rectangle,
	workAreas: readonly Rectangle[]
): Rectangle | { readonly width: number; readonly height: number } {
	const width = Math.max(MINIMUM_WINDOW_SIZE.width, bounds.width);
	const height = Math.max(MINIMUM_WINDOW_SIZE.height, bounds.height);
	const titleBar = { x: bounds.x, y: bounds.y, width, height: MINIMUM_VISIBLE.height };
	const display = workAreas.find((area) => {
		const visible = overlap(titleBar, area);
		return visible.width >= MINIMUM_VISIBLE.width && visible.height >= MINIMUM_VISIBLE.height;
	});
	if (display === undefined) return { width, height };
	return {
		x: bounds.x,
		y: bounds.y,
		width: Math.max(MINIMUM_WINDOW_SIZE.width, Math.min(width, display.width)),
		height: Math.max(MINIMUM_WINDOW_SIZE.height, Math.min(height, display.height))
	};
}

/** Reads the remembered state from `dataFolder`, or `undefined` if there is none usable. */
export function loadWindowState(dataFolder: string): WindowState | undefined {
	try {
		return parseWindowState(readFileSync(join(dataFolder, WINDOW_STATE_FILE), 'utf8'));
	} catch {
		// No file yet, or one that can't be read: open with the default size.
		return undefined;
	}
}

/**
 * Writes `state` to `dataFolder`, atomically (a temporary file, then renamed), so a crash never
 * leaves half a file. Synchronous, since it runs as the window closes and the app may quit.
 *
 * @throws {Error} When the file can't be written; the caller reports it and goes on.
 */
export function saveWindowState(dataFolder: string, state: WindowState): void {
	const file = join(dataFolder, WINDOW_STATE_FILE);
	const temporaryFile = `${file}.partial`;
	writeFileSync(temporaryFile, serializeWindowState(state));
	renameSync(temporaryFile, file);
}
