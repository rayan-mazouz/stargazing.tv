/**
 * One action per press when a controller reaches the app twice (AGENTS.md, Input, focus and
 * navigation): on Android, a controller's D-pad and buttons also arrive as keys (and its B
 * button as the system's Back), besides the Gamepad API. A key action and a controller action
 * that are the same and come within {@link DUPLICATE_WINDOW_MS} of each other, in either order,
 * are one press; and while the controller holds a direction, the system's key repeats are
 * dropped, since the controller repeats it itself.
 * @module
 */

import type { InputAction, InputSource } from './actions.ts';

/** How close in time a key and a controller action must be to count as one press. */
export const DUPLICATE_WINDOW_MS = 150;

/** An action that reached the app, which a later duplicate from the other source may match. */
interface Arrival {
	readonly action: InputAction;
	readonly source: InputSource;
	readonly time: number;
}

/** A press as it arrives. */
export interface Press {
	readonly action: InputAction;
	readonly source: InputSource;
	/** When it arrived, in milliseconds. */
	readonly time: number;
	/** Whether it is the system's repeat of a key held down. */
	readonly repeat: boolean;
}

/** Tells first arrivals from duplicates. */
export class PressDeduplication {
	/** Arrivals no duplicate has matched yet, within the window. */
	#arrivals: Arrival[] = [];
	#gamepadHeld: ReadonlySet<InputAction> = new Set();

	/** Records what the controllers hold down now. */
	setGamepadHeld(held: ReadonlySet<InputAction>): void {
		this.#gamepadHeld = held;
	}

	/** Whether `press` is a new press, rather than the other source's copy of one. */
	accept(press: Press): boolean {
		this.#arrivals = this.#arrivals.filter(
			(arrival) => press.time - arrival.time <= DUPLICATE_WINDOW_MS
		);
		if (press.source === 'keys' && press.repeat && this.#gamepadHeld.has(press.action)) {
			return false;
		}
		const original = this.#arrivals.findIndex(
			(arrival) => arrival.action === press.action && arrival.source !== press.source
		);
		if (original !== -1) {
			this.#arrivals.splice(original, 1);
			return false;
		}
		this.#arrivals.push({ action: press.action, source: press.source, time: press.time });
		return true;
	}
}
