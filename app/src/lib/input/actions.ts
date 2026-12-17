/**
 * The actions every input turns into (AGENTS.md, Input, focus and navigation): keyboards,
 * remotes and controllers all end up as these, and components react to actions, never to key
 * names or controller buttons. Keys are matched by `KeyboardEvent.key`; a key pressed with a
 * modifier is left to the browser and the system (text selection, shortcuts).
 * @module
 */

/** A direction focus moves in. */
export type Direction = 'up' | 'down' | 'left' | 'right';

/** What a key, a remote button or a controller button asks for. */
export type InputAction =
	Direction | 'select' | 'back' | 'playPause' | 'seekForward' | 'seekBackward' | 'menu';

/**
 * Where an action came from: keys (a keyboard, a remote, or a controller the system shows as
 * keys), or a controller through the Gamepad API.
 */
export type InputSource = 'keys' | 'gamepad';

/**
 * A mouse's Back and Forward buttons (`MouseEvent.button`): the browser would go back or forward
 * in history on its own; the app takes Back as its `back` action, and neither is a press on the
 * page.
 */
export const MOUSE_BACK_BUTTON = 3;
export const MOUSE_FORWARD_BUTTON = 4;

/** Whether `button` (a `MouseEvent.button`) is a mouse's Back or Forward button. */
export function isNavigationButton(button: number): boolean {
	return button === MOUSE_BACK_BUTTON || button === MOUSE_FORWARD_BUTTON;
}

/** The parts of a `KeyboardEvent` an action depends on. */
export interface KeyPress {
	readonly key: string;
	readonly altKey: boolean;
	readonly ctrlKey: boolean;
	readonly metaKey: boolean;
	readonly shiftKey: boolean;
}

const KEY_ACTIONS: ReadonlyMap<string, InputAction> = new Map([
	['ArrowUp', 'up'],
	['ArrowDown', 'down'],
	['ArrowLeft', 'left'],
	['ArrowRight', 'right'],
	['Enter', 'select'],
	['Escape', 'back'],
	// Some remotes have a Back key of their own, which the browser names so.
	['GoBack', 'back'],
	['BrowserBack', 'back'],
	['MediaPlayPause', 'playPause'],
	['MediaFastForward', 'seekForward'],
	['MediaRewind', 'seekBackward'],
	// A remote's Menu key, and the keyboard's context menu key.
	['ContextMenu', 'menu']
]);

/** The action of a key press, or `undefined` for a key that is no action or has a modifier. */
export function keyAction(press: KeyPress): InputAction | undefined {
	if (press.altKey || press.ctrlKey || press.metaKey || press.shiftKey) return undefined;
	return KEY_ACTIONS.get(press.key);
}

/**
 * Whether `action` repeats while its key or button is held down: the directions and the seeks.
 * The others (`select`, `back`, `playPause`, `menu`) act once per press, so a held key never
 * presses a button again and again, goes back page after page, or toggles playback on and off.
 */
export function repeatsWhenHeld(action: InputAction): boolean {
	return isDirection(action) || action === 'seekForward' || action === 'seekBackward';
}

/** Whether `action` moves focus. */
export function isDirection(action: InputAction): action is Direction {
	return action === 'up' || action === 'down' || action === 'left' || action === 'right';
}
