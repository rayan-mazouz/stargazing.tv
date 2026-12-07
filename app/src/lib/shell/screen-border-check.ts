/**
 * The first start's screen-border check (AGENTS.md, Input, focus and navigation): TVs may crop
 * the picture's edges, so when the first input looks like a TV's (a direction or `select` from a
 * controller, or from keys on a device with no pointing device at all, as a TV's remote is), the
 * screen-border setup shows before anything else. Measured from the input, never from the device.
 * @module
 */

import type { FirstInput } from '#lib/input/input-controller.ts';
import type { InputAction } from '#lib/input/actions.ts';

const SETUP_ACTIONS: ReadonlySet<InputAction> = new Set<InputAction>([
	'up',
	'down',
	'left',
	'right',
	'select'
]);

/**
 * Whether `first`, the session's first input, shows the screen-border setup, on a device that
 * has a pointing device (a mouse, a touch screen) or not.
 */
export function offersScreenBorderSetup(first: FirstInput, hasPointingDevice: boolean): boolean {
	if (first.action === undefined || !SETUP_ACTIONS.has(first.action)) return false;
	switch (first.kind) {
		case 'gamepad':
			return true;
		case 'keys':
			return !hasPointingDevice;
		case 'pointer':
			return false;
		default: {
			const unknownKind: never = first.kind;
			return unknownKind;
		}
	}
}
