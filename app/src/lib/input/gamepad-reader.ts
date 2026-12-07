/**
 * Turns a controller's state, read on each frame, into actions (AGENTS.md, Input, focus and
 * navigation): the standard mapping's buttons, the D-pad and the left stick (past a dead zone),
 * one action per press, and directions and seeks held down repeating after a delay, then faster
 * and faster. Pure: the time of each reading is given, so tests need no clock.
 * @module
 */

import type { Direction, InputAction } from './actions.ts';

/** What a reading of a controller holds: which buttons are pressed, and where the axes are. */
export interface GamepadState {
	readonly buttons: readonly boolean[];
	readonly axes: readonly number[];
}

/**
 * The standard mapping's buttons (https://w3c.github.io/gamepad/#remapping), by index: A selects,
 * B and View go back, X plays or pauses, Y and Menu open the menu, the bumpers seek, the D-pad
 * moves.
 */
const BUTTON_ACTIONS: ReadonlyMap<number, InputAction> = new Map([
	[0, 'select'],
	[1, 'back'],
	[2, 'playPause'],
	[3, 'menu'],
	[4, 'seekBackward'],
	[5, 'seekForward'],
	[8, 'back'],
	[9, 'menu'],
	[12, 'up'],
	[13, 'down'],
	[14, 'left'],
	[15, 'right']
]);

/** How far the left stick must lean, along its main axis, to count as a direction. */
export const STICK_PRESS_THRESHOLD = 0.5;

/**
 * How far back it must come to let go of it: below the press threshold, so a stick resting
 * near it doesn't press again and again.
 */
export const STICK_RELEASE_THRESHOLD = 0.35;

/** How long a held direction or seek waits before it repeats. */
export const REPEAT_DELAY_MS = 400;

/** The time between the first repeats. */
export const FIRST_REPEAT_INTERVAL_MS = 160;

/** How much shorter each repeat interval is than the one before. */
export const REPEAT_ACCELERATION = 0.85;

/** The shortest time between repeats, which acceleration stops at. */
export const MINIMUM_REPEAT_INTERVAL_MS = 50;

const REPEATING: ReadonlySet<InputAction> = new Set<InputAction>([
	'up',
	'down',
	'left',
	'right',
	'seekForward',
	'seekBackward'
]);

/** A held action's next repeat. */
interface Hold {
	readonly nextRepeatAt: number;
	readonly interval: number;
}

/** One controller's actions, from reading after reading. */
export class GamepadReader {
	readonly #holds = new Map<InputAction, Hold>();
	#stick: Direction | undefined;

	/** The actions held down at the last reading. */
	get held(): ReadonlySet<InputAction> {
		return new Set(this.#holds.keys());
	}

	/** The actions of a reading taken at `now` (in milliseconds): new presses and repeats. */
	read(state: GamepadState, now: number): InputAction[] {
		const held = this.#heldActions(state);
		for (const action of this.#holds.keys()) {
			if (!held.has(action)) this.#holds.delete(action);
		}
		const actions: InputAction[] = [];
		for (const action of held) {
			const hold = this.#holds.get(action);
			if (hold === undefined) {
				this.#holds.set(action, {
					nextRepeatAt: now + REPEAT_DELAY_MS,
					interval: FIRST_REPEAT_INTERVAL_MS
				});
				actions.push(action);
			} else if (REPEATING.has(action) && now >= hold.nextRepeatAt) {
				this.#holds.set(action, {
					nextRepeatAt: now + hold.interval,
					interval: Math.max(MINIMUM_REPEAT_INTERVAL_MS, hold.interval * REPEAT_ACCELERATION)
				});
				actions.push(action);
			}
		}
		return actions;
	}

	#heldActions(state: GamepadState): Set<InputAction> {
		const held = new Set<InputAction>();
		for (const [index, action] of BUTTON_ACTIONS) {
			if (state.buttons[index] === true) held.add(action);
		}
		this.#stick = stickDirection(state.axes[0] ?? 0, state.axes[1] ?? 0, this.#stick);
		if (this.#stick !== undefined) held.add(this.#stick);
		return held;
	}
}

/**
 * The direction the left stick leans to, at `x` and `y` (each from -1 to 1, down and right
 * positive), given the one it leaned to before.
 */
function stickDirection(
	x: number,
	y: number,
	previous: Direction | undefined
): Direction | undefined {
	if (previous !== undefined && lean(x, y, previous) >= STICK_RELEASE_THRESHOLD) return previous;
	if (Math.max(Math.abs(x), Math.abs(y)) < STICK_PRESS_THRESHOLD) return undefined;
	if (Math.abs(x) >= Math.abs(y)) return x > 0 ? 'right' : 'left';
	return y > 0 ? 'down' : 'up';
}

/** How far the stick leans towards `direction`. */
function lean(x: number, y: number, direction: Direction): number {
	switch (direction) {
		case 'up':
			return -y;
		case 'down':
			return y;
		case 'left':
			return -x;
		case 'right':
			return x;
		default: {
			const unknownDirection: never = direction;
			return unknownDirection;
		}
	}
}
