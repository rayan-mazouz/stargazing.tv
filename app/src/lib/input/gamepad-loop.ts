/**
 * Reads the connected controllers on each animation frame, through the Gamepad API, while one is
 * connected and the page is visible (AGENTS.md, Input, focus and navigation); the loop stops
 * otherwise, and starts again when a controller connects or the page shows again. Only
 * controllers with the standard mapping are read: other layouts have no known buttons. Loaded on
 * demand, when the first controller connects.
 * @module
 */

import type { InputAction } from './actions.ts';
import { GamepadReader } from './gamepad-reader.ts';

/** What the loop reports to. */
export interface GamepadListener {
	/** A controller's action, at `time` (the frame's, in the page's clock). */
	action(action: InputAction, time: number): void;
	/** What the controllers hold down, after each reading. */
	held(actions: ReadonlySet<InputAction>): void;
}

function standardGamepads(): Gamepad[] {
	return navigator
		.getGamepads()
		.filter((gamepad): gamepad is Gamepad => gamepad?.connected === true)
		.filter((gamepad) => gamepad.mapping === 'standard');
}

/** Starts reading controllers for `listener`, until the returned function is called. */
export function startGamepadLoop(listener: GamepadListener): () => void {
	const readers = new Map<number, GamepadReader>();
	let frame: number | undefined;

	const read = (time: number): void => {
		frame = undefined;
		const gamepads = document.visibilityState === 'visible' ? standardGamepads() : [];
		const held = new Set<InputAction>();
		for (const gamepad of gamepads) {
			const reader = readers.get(gamepad.index) ?? new GamepadReader();
			readers.set(gamepad.index, reader);
			const state = {
				buttons: gamepad.buttons.map((button) => button.pressed),
				axes: gamepad.axes
			};
			for (const action of reader.read(state, time)) listener.action(action, time);
			for (const action of reader.held) held.add(action);
		}
		for (const index of readers.keys()) {
			if (!gamepads.some((gamepad) => gamepad.index === index)) readers.delete(index);
		}
		listener.held(held);
		if (gamepads.length > 0) frame = requestAnimationFrame(read);
	};

	const start = (): void => {
		frame ??= requestAnimationFrame(read);
	};

	start();
	addEventListener('gamepadconnected', start);
	document.addEventListener('visibilitychange', start);
	return () => {
		if (frame !== undefined) cancelAnimationFrame(frame);
		removeEventListener('gamepadconnected', start);
		document.removeEventListener('visibilitychange', start);
		listener.held(new Set());
	};
}
