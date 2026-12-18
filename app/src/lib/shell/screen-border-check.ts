/**
 * The first start's screen-border check (AGENTS.md, Input, focus and navigation): TVs may crop
 * the picture's edges, so when the first input is a direction or `select` from keys or a
 * controller, the screen-border setup shows before anything else. Keys count whatever else the
 * device has: TVs often report a pointing device (a remote's Bluetooth profile, an "air mouse"),
 * so a remote's keys can't be told from a keyboard's, and a keyboard user who starts with them
 * only meets a setup that Back or Done closes. Measured from the input, never from the device.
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

/** Whether `first`, the session's first input, shows the screen-border setup. */
export function offersScreenBorderSetup(first: FirstInput): boolean {
	if (first.action === undefined || !SETUP_ACTIONS.has(first.action)) return false;
	switch (first.kind) {
		case 'gamepad':
		case 'keys':
			return true;
		case 'pointer':
			return false;
		default: {
			const unknownKind: never = first.kind;
			return unknownKind;
		}
	}
}
