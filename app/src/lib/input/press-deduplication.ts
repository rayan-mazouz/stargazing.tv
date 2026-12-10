/**
 * One action per press when a controller reaches the app twice (AGENTS.md, Input, focus and
 * navigation): on Android, a controller's D-pad and buttons also arrive as keys (and its B
 * button as the system's Back), besides the Gamepad API. A key action and a controller action
 * that are the same and come within {@link DUPLICATE_WINDOW_MS} of each other, in either order,
 * are one press, and the copy does what the original did: when the app did something with the
 * original, the copy's key is cancelled; when it didn't, the copy's key is left to the browser and
 * the control, as the original was. While the controller holds a direction, the system's key
 * repeats are dropped, since the controller repeats it itself. A key held down repeats only the
 * actions that repeat (`repeatsWhenHeld`): the system's repeats of any other do nothing, from a
 * keyboard as from a remote, as a controller's held button does.
 * @module
 */

import { repeatsWhenHeld, type InputAction, type InputSource } from './actions.ts';

/** How close in time a key and a controller action must be to count as one press. */
export const DUPLICATE_WINDOW_MS = 150;

/** An action that reached the app, which a later duplicate from the other source may match. */
interface Arrival {
	readonly action: InputAction;
	readonly source: InputSource;
	readonly time: number;
	/** Whether the app did something with it; until it says, as if it did. */
	handled: boolean;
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

/**
 * A press is new, and its taker reports whether the app did something with it; or it is the other
 * source's copy of one (or a key repeat the controller repeats itself), and does what its
 * original did; or it is the system's repeat of a key held down whose action doesn't repeat, and
 * does nothing, its key included.
 */
export type PressVerdict =
	| { readonly kind: 'new'; readonly settle: (handled: boolean) => void }
	| { readonly kind: 'copy'; readonly originalHandled: boolean }
	| { readonly kind: 'held' };

/** Tells first arrivals from duplicates. */
export class PressDeduplication {
	/** Arrivals no duplicate has matched yet, within the window. */
	#arrivals: Arrival[] = [];
	#gamepadHeld: ReadonlySet<InputAction> = new Set();

	/** Records what the controllers hold down now. */
	setGamepadHeld(held: ReadonlySet<InputAction>): void {
		this.#gamepadHeld = held;
	}

	/** Whether `press` is a new press, or the other source's copy of one. */
	accept(press: Press): PressVerdict {
		this.#arrivals = this.#arrivals.filter(
			(arrival) => press.time - arrival.time <= DUPLICATE_WINDOW_MS
		);
		if (press.repeat && !repeatsWhenHeld(press.action)) return { kind: 'held' };
		if (press.source === 'keys' && press.repeat && this.#gamepadHeld.has(press.action)) {
			return { kind: 'copy', originalHandled: true };
		}
		const index = this.#arrivals.findIndex(
			(arrival) => arrival.action === press.action && arrival.source !== press.source
		);
		const original = this.#arrivals[index];
		if (original !== undefined) {
			this.#arrivals.splice(index, 1);
			return { kind: 'copy', originalHandled: original.handled };
		}
		const arrival: Arrival = {
			action: press.action,
			source: press.source,
			time: press.time,
			handled: true
		};
		this.#arrivals.push(arrival);
		return {
			kind: 'new',
			settle: (handled) => {
				arrival.handled = handled;
			}
		};
	}
}
