/**
 * The app's input (AGENTS.md, Input, focus and navigation): keys (keyboards, remotes, and
 * controllers the system shows as keys), a mouse's Back button (taken as Back, not the browser's
 * own history back) and controllers (the Gamepad API, loaded on demand when one connects) become
 * actions, one per press, and each action goes to the handlers the app
 * registers (the latest first), then to its default:
 *
 * - a direction moves focus spatially, unless the focused control uses that arrow itself (a
 *   text field, a slider, a menu), or focuses the page's first element when nothing has focus;
 *   a control that adjusts on `select` (the player's seek bar and volume) keeps no arrow until
 *   `select` starts adjusting it, and `select`, `back` or focus leaving it ends that;
 * - `select` activates the focused element where the browser doesn't (a controller's button or
 *   text field, a text field the arrows reached, whose on-screen keyboard it opens, a switch, a
 *   list's highlighted item); on an element that takes a held `select`
 *   ({@link HOLD_SELECT}: a title card), a short press activates it as it is let go, and one held
 *   {@link HOLD_SELECT_MS} dispatches {@link HOLD_SELECT_EVENT} on it instead;
 * - `back` closes the open dialog or menu (leaving Escape untouched to it), then lets a handler
 *   close what it has open (a title's preview), then goes back: in history, or as the shell
 *   decides (see `goBackWith`; `back-step`).
 *
 * Focus is never lost meanwhile (see `focus-keeper`). The first input of the session is reported
 * to one listener, which may take it (the screen-border setup on a TV).
 * @module
 */

import { createContext } from 'svelte';
import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import {
	isDirection,
	keyAction,
	MOUSE_BACK_BUTTON,
	type Direction,
	type InputAction,
	type InputSource
} from './actions.ts';
import { backStep } from './back-step.ts';
import { FocusKeeper, type FocusPlace } from './focus-keeper.ts';
import {
	ADJUST_END_EVENT,
	ADJUSTING,
	adjustableOf,
	describeControl,
	keepsDirection,
	keepsEscape
} from './focused-control.ts';
import type { GamepadListener } from './gamepad-loop.ts';
import { keyboardWaits } from './on-screen-keyboard.ts';
import { PressDeduplication, type Press } from './press-deduplication.ts';
import {
	isNavigable,
	moveFocus,
	navigationScope,
	nextFocus,
	sameGroup,
	startElement
} from './spatial-navigation.ts';

/** An action's handler: whether it did something with it, which ends the action. */
export type ActionHandler = () => boolean;

/** The first input of the session: its kind, and its action if it had one. */
export interface FirstInput {
	readonly kind: 'pointer' | InputSource;
	readonly action?: InputAction | undefined;
}

/**
 * The layers `back` closes first: horizon-design's dialogs, menus and lists, built on Ark UI,
 * which marks an open one with `data-state="open"` and closes it on Escape.
 */
const OPEN_LAYER = ['dialog', 'alertdialog', 'menu', 'listbox']
	.map((role) => `[role="${role}"][data-state="open"]`)
	.join(', ');

/** The arrow key of each direction, for the controls that read keys themselves. */
const ARROW_KEYS: Readonly<Record<Direction, string>> = {
	up: 'ArrowUp',
	down: 'ArrowDown',
	left: 'ArrowLeft',
	right: 'ArrowRight'
};

/** What `back` does when nothing in the app takes it: the shell's rules, or history's. */
export interface BackRules {
	readonly goBack: () => void;
	/** Whether going back now leaves the app. */
	readonly leavesApp: () => boolean;
}

/**
 * What `back` does by default, when nothing takes it: back to the latest page that is neither
 * the one shown nor a player's page (see `history-back`, loaded on the first Back, off the first
 * screen), or home when there is none, never out of the app.
 */
const HISTORY_BACK: BackRules = {
	goBack: () => {
		void import('#lib/shell/history-back.ts').then(({ goBackInHistory }) => {
			const home = resolve('/');
			if (!goBackInHistory() && location.pathname !== home) void goto(home, { replace: true });
		});
	},
	leavesApp: () => false
};

/** The enabled radio buttons of `radio`'s group, in document order. */
function radioGroup(radio: HTMLInputElement): HTMLInputElement[] {
	return [...document.querySelectorAll<HTMLInputElement>('input[type="radio"]')].filter(
		(other) => sameGroup(other, radio) && !other.disabled
	);
}

function stepOf(direction: Direction): -1 | 1 {
	return direction === 'left' || direction === 'up' ? -1 : 1;
}

/**
 * Whether `element` is a radio button with no other in its group `direction`'s way on its line:
 * a group wrapped onto several lines (the colour themes, two to a line) ends each line, so the
 * arrow never jumps to the far side of the next one.
 */
function radioGroupEnd(element: HTMLElement, direction: Direction): boolean {
	if (!isRadio(element)) return false;
	const group = radioGroup(element);
	const next = group[group.indexOf(element) + stepOf(direction)];
	return next === undefined || !onOneLine(radioItem(element), radioItem(next));
}

function isRadio(element: Element): element is HTMLInputElement {
	return element instanceof HTMLInputElement && element.type === 'radio';
}

function sideways(direction: Direction): boolean {
	return direction === 'left' || direction === 'right';
}

/** Whether `element` shares any height with `line`'s box. */
function overlapsLine(line: Element, element: Element): boolean {
	const one = line.getBoundingClientRect();
	const other = element.getBoundingClientRect();
	return other.top < one.bottom && other.bottom > one.top;
}

/** The box a radio button shows as: its label, as the input itself is often hidden. */
function radioItem(radio: HTMLInputElement): Element {
	return radio.closest('label') ?? radio.labels?.[0] ?? radio;
}

/** Whether two elements sit on one line: the middle of each is within the other's height. */
function onOneLine(first: Element, second: Element): boolean {
	const one = first.getBoundingClientRect();
	const other = second.getBoundingClientRect();
	const middle = (box: DOMRect): number => box.top + box.height / 2;
	return (
		middle(one) >= other.top &&
		middle(one) <= other.bottom &&
		middle(other) >= one.top &&
		middle(other) <= one.bottom
	);
}

/** Dispatches a key press of `key` to `target`, for controls that read keys themselves. */
function sendKey(target: Element, key: string): boolean {
	return target.dispatchEvent(
		new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
	);
}

/**
 * The focused element, unless nothing in `scope` has focus, or only a container focused by script
 * (the page's content after the skip link, a dialog as it opens) that isn't a menu or a list
 * moving among its items itself.
 */
function focusedIn(scope: HTMLElement): HTMLElement | undefined {
	const active = document.activeElement;
	if (!(active instanceof HTMLElement) || active === document.body || !scope.contains(active)) {
		return undefined;
	}
	return isNavigable(active) || describeControl(active).kind === 'list' ? active : undefined;
}

/** How long `select` is held on an element that takes a held `select` before it counts as held. */
export const HOLD_SELECT_MS = 500;

const HOLD_SELECT_ATTRIBUTE = 'data-hold-select';

/** The attributes of an element that takes a held `select` (see the module). */
export const HOLD_SELECT = { [HOLD_SELECT_ATTRIBUTE]: '' } as const;

/** The event a held `select` dispatches on an element that takes it (see the module). */
export const HOLD_SELECT_EVENT = 'holdselect';

/** A `select` held on an element that takes it, until it is let go. */
interface Hold {
	readonly element: HTMLElement;
	readonly source: InputSource;
	readonly timer: ReturnType<typeof setTimeout>;
	/** Whether it was held long enough, and dispatched its event. */
	held: boolean;
}

/** The app's input. Create one in the root layout and share it by context. */
export class InputController {
	readonly #handlers = new Map<InputAction, ActionHandler[]>();
	readonly #presses = new PressDeduplication();
	#firstInput: ((input: FirstInput) => boolean) | undefined;
	#sawInput = false;
	#lastInput: FirstInput['kind'] | undefined;
	readonly #focus = new FocusKeeper(() => this.#lastInput !== 'pointer');
	#hold: Hold | undefined;
	#back: BackRules = HISTORY_BACK;

	/**
	 * What the user used last: a pointer (mouse, touch), keys (a keyboard or a remote) or a
	 * controller; `undefined` before any input. What only a remote, keyboard or controller user
	 * needs (the focus brought to a button that just showed) follows it.
	 */
	get lastInput(): FirstInput['kind'] | undefined {
		return this.#lastInput;
	}

	/**
	 * Lets `handler` take `action` before the default, until the returned function is called. The
	 * handler registered last goes first.
	 */
	handle(action: InputAction, handler: ActionHandler): () => void {
		const handlers = this.#handlers.get(action) ?? [];
		this.#handlers.set(action, [...handlers, handler]);
		return () => {
			this.#handlers.set(
				action,
				(this.#handlers.get(action) ?? []).filter((entry) => entry !== handler)
			);
		};
	}

	/**
	 * Makes `rules` what `back` does when nothing else takes it, instead of going back in history,
	 * until the returned function is called: the Android shell's rules (leave the app from the home
	 * page).
	 */
	goBackWith(rules: BackRules): () => void {
		this.#back = rules;
		return () => {
			if (this.#back === rules) this.#back = HISTORY_BACK;
		};
	}

	/**
	 * Goes back as a `back` nothing took does: back in history, or the shell's own rules (see
	 * `goBackWith`). For a Back that asked first (leaving a watch-together room).
	 */
	goBack(): void {
		this.#back.goBack();
	}

	/** Whether a `back` nothing takes leaves the app now (Android, from the home page). */
	backLeavesApp(): boolean {
		return this.#back.leavesApp();
	}

	/**
	 * A Back the system reports outside the page's keys (Android's Back button, gesture or remote
	 * key), taken as a `back` key press. A controller's B also reaches the app through the Gamepad
	 * API on Android, and the two are one press (see `press-deduplication`).
	 */
	systemBack = (): void => {
		this.#press({ action: 'back', source: 'keys', time: performance.now(), repeat: false });
	};

	/**
	 * Calls `listener` with the session's first input, unless it has happened. When the listener
	 * returns `true`, the input does nothing else.
	 */
	onFirstInput(listener: (input: FirstInput) => boolean): void {
		if (!this.#sawInput) this.#firstInput = listener;
	}

	/** Where focus is, for going back to this page later. */
	focusPlace(): FocusPlace | undefined {
		return this.#focus.place();
	}

	/** Gives focus back near `place` on returning to a page. */
	restoreFocus(place: FocusPlace): void {
		this.#focus.restore(place);
	}

	/** A navigation starts. */
	navigationStarts(): void {
		this.#focus.navigationStarts();
	}

	/** A navigation ended. */
	navigationEnded(): void {
		this.#focus.navigationEnded();
	}

	/**
	 * Listens to the page's input, until the returned function is called: the root layout's
	 * attachment.
	 */
	attach = (): (() => void) => {
		let stopGamepads: (() => void) | undefined;
		let detached = false;
		const onGamepadConnected = (): void => {
			removeEventListener('gamepadconnected', onGamepadConnected);
			void import('./gamepad-loop.ts').then(({ startGamepadLoop }) => {
				if (!detached) stopGamepads = startGamepadLoop(this.#gamepadListener);
			});
		};
		const stopKeeping = this.#focus.attach();
		addEventListener('keydown', this.#onKeyDown, { capture: true });
		addEventListener('keyup', this.#onKeyUp, { capture: true });
		addEventListener('pointerdown', this.#onPointerDown, { capture: true });
		addEventListener('mouseup', this.#onMouseUp, { capture: true });
		addEventListener('focusout', this.#onFocusOut, { capture: true });
		addEventListener('gamepadconnected', onGamepadConnected);
		return () => {
			detached = true;
			stopKeeping();
			stopGamepads?.();
			removeEventListener('keydown', this.#onKeyDown, { capture: true });
			removeEventListener('keyup', this.#onKeyUp, { capture: true });
			removeEventListener('pointerdown', this.#onPointerDown, { capture: true });
			removeEventListener('mouseup', this.#onMouseUp, { capture: true });
			this.#cancelHold();
			removeEventListener('focusout', this.#onFocusOut, { capture: true });
			removeEventListener('gamepadconnected', onGamepadConnected);
		};
	};

	readonly #gamepadListener: GamepadListener = {
		action: (action, time) => {
			this.#lastInput = 'gamepad';
			if (action === 'select' && this.#takesHold('gamepad')) return;
			this.#press({ action, source: 'gamepad', time, repeat: false });
		},
		held: (actions) => {
			if (!actions.has('select')) this.#letGo('gamepad');
			this.#presses.setGamepadHeld(actions);
		}
	};

	readonly #onPointerDown = (event: PointerEvent): void => {
		if (!event.isTrusted) return;
		this.#lastInput = 'pointer';
		this.#takeFirstInput({ kind: 'pointer' });
	};

	/**
	 * A mouse's Back button, which the browser would take as a history back of its own on its
	 * release: it is the app's `back` instead (a preview or a dialog closes first; then the app's
	 * own Back, which never brings a stream back).
	 */
	readonly #onMouseUp = (event: MouseEvent): void => {
		if (!event.isTrusted || event.button !== MOUSE_BACK_BUTTON) return;
		event.preventDefault();
		this.#press({ action: 'back', source: 'keys', time: performance.now(), repeat: false });
	};

	readonly #onKeyDown = (event: KeyboardEvent): void => {
		// Keys the app sends to the controls itself (see `sendKey`) are theirs.
		if (!event.isTrusted || event.isComposing) return;
		this.#lastInput = 'keys';
		const action = keyAction(event);
		if (action === 'select' && this.#takesHold('keys')) {
			event.preventDefault();
			event.stopPropagation();
			return;
		}
		if (action === undefined) {
			this.#takeFirstInput({ kind: 'keys' });
			return;
		}
		const press: Press = { action, source: 'keys', time: event.timeStamp, repeat: event.repeat };
		if (!this.#press(press, event.key)) return;
		// The action is done: nothing else may act on the key (a slider's own arrows, the browser's
		// scrolling).
		event.preventDefault();
		event.stopPropagation();
	};

	readonly #onKeyUp = (event: KeyboardEvent): void => {
		if (event.isTrusted && keyAction(event) === 'select') this.#letGo('keys');
	};

	/**
	 * Whether a `select` from `source` goes to a hold: a press on an element that takes a held
	 * `select` starts one, and while one lasts, every `select` (a key's repeats, the copy a
	 * controller sends as a key on Android) is its own.
	 */
	#takesHold(source: InputSource): boolean {
		if (this.#hold !== undefined) return true;
		const target = document.activeElement?.closest(`[${HOLD_SELECT_ATTRIBUTE}]`);
		if (!(target instanceof HTMLElement)) return false;
		const hold: Hold = {
			element: target,
			source,
			held: false,
			timer: setTimeout(() => {
				hold.held = true;
				target.dispatchEvent(new CustomEvent(HOLD_SELECT_EVENT, { bubbles: true }));
			}, HOLD_SELECT_MS)
		};
		this.#hold = hold;
		return true;
	}

	/** `source` let `select` go: a press too short to be held activates its element. */
	#letGo(source: InputSource): void {
		const hold = this.#hold;
		if (hold?.source !== source) return;
		this.#cancelHold();
		if (!hold.held && hold.element.contains(document.activeElement)) hold.element.click();
	}

	/** Ends the hold under way, if any, without activating anything. */
	#cancelHold(): void {
		if (this.#hold === undefined) return;
		clearTimeout(this.#hold.timer);
		this.#hold = undefined;
	}

	/** Reports the session's first input; whether its listener took it. */
	#takeFirstInput(input: FirstInput): boolean {
		if (this.#sawInput) return false;
		this.#sawInput = true;
		const listener = this.#firstInput;
		this.#firstInput = undefined;
		return listener?.(input) ?? false;
	}

	/**
	 * Performs a new press, unless it is the session's first input and its listener takes it, or
	 * does what the press a copy repeats did, or nothing for a held key's repeat of an action that
	 * doesn't repeat (see `press-deduplication`): whether the app did
	 * something with it, so the key it came from must do nothing else. A press the listener takes
	 * is recorded like any other, so its copy from the other source does nothing either.
	 */
	#press(press: Press, key?: string): boolean {
		const verdict = this.#presses.accept(press);
		if (verdict.kind === 'held') return true;
		if (verdict.kind === 'copy') return verdict.originalHandled;
		const handled =
			this.#takeFirstInput({ kind: press.source, action: press.action }) ||
			this.#perform(press.action, press.source, key);
		verdict.settle(handled);
		return handled;
	}

	/** Performs `action`; whether it did something, so the key it came from must do nothing else. */
	#perform(action: InputAction, source: InputSource, key?: string): boolean {
		if (action === 'select' || action === 'back') {
			const adjusted = this.#adjust(action);
			if (adjusted !== undefined) return adjusted;
		}
		if (action === 'back') {
			const active = document.activeElement;
			const step = backStep({
				layerOpen: document.querySelector(OPEN_LAYER) !== null,
				escapeKey: key === 'Escape',
				controlKeepsEscape: active !== null && keepsEscape(describeControl(active))
			});
			if (step === 'leaveKey') return false;
			if (step === 'closeLayer') {
				sendKey(active ?? document.body, 'Escape');
				return true;
			}
		}
		const handlers = this.#handlers.get(action) ?? [];
		if (handlers.toReversed().some((handler) => handler())) return true;
		if (isDirection(action)) return this.#move(action, source);
		switch (action) {
			case 'select':
				return this.#select(source);
			case 'back':
				this.#back.goBack();
				return true;
			case 'playPause':
			case 'seekForward':
			case 'seekBackward':
			case 'menu':
				return false;
			default: {
				const unknownAction: never = action;
				return unknownAction;
			}
		}
	}

	/**
	 * `select` on a control that adjusts on it starts adjusting it; `select` or `back` while it is
	 * adjusted ends that with an event (`ADJUST_END_EVENT`: the seek bar seeks, or cancels its
	 * preview; the player, an ancestor, counts it as input), and no page's action handler. `undefined` when the focused element isn't such a control, or `back` reaches one
	 * not adjusted.
	 */
	#adjust(action: 'select' | 'back'): boolean | undefined {
		const active = document.activeElement;
		const adjustable = active === null ? undefined : adjustableOf(active);
		if (adjustable === undefined) return undefined;
		if (adjustable.hasAttribute(ADJUSTING)) {
			// No page's action handler (the player's Back, a room's) runs: only the event tells of it.
			adjustable.removeAttribute(ADJUSTING);
			adjustable.dispatchEvent(
				new CustomEvent<boolean>(ADJUST_END_EVENT, { detail: action === 'select', bubbles: true })
			);
			return true;
		}
		if (action === 'back') return undefined;
		adjustable.setAttribute(ADJUSTING, '');
		return true;
	}

	/** Focus leaving a control being adjusted ends that, and leaving a held element its hold. */
	readonly #onFocusOut = (event: FocusEvent): void => {
		if (!(event.target instanceof Element)) return;
		if (this.#hold?.element.contains(event.target) === true && !this.#hold.held) {
			this.#cancelHold();
		}
		const adjustable = adjustableOf(event.target);
		if (adjustable === undefined) return;
		if (event.relatedTarget instanceof Node && adjustable.contains(event.relatedTarget)) return;
		adjustable.removeAttribute(ADJUSTING);
	};

	#move(direction: Direction, source: InputSource): boolean {
		const scope = navigationScope();
		const focused = focusedIn(scope);
		if (focused === undefined) {
			const start = startElement(scope);
			if (start !== undefined) moveFocus(start);
			return start !== undefined;
		}
		const control = describeControl(focused);
		// A row of radio buttons never wraps around: past its last choice, the arrow leaves it.
		const atEnd = radioGroupEnd(focused, direction);
		// A controller sends a control the arrow it reads; text fields and select fields get no
		// arrows from a controller, which moves focus out of them. A radio button's arrows are the
		// app's for keys too: Android's WebView, whose own spatial navigation takes the arrows a
		// page leaves, never moves along a radio group, and would focus the radio's label instead.
		if (control.kind === 'choice' || control.kind === 'list') {
			if (keepsDirection(control, direction) && !atEnd) {
				const radio = isRadio(focused);
				if (source === 'gamepad' || radio) this.#sendArrow(focused, direction);
				return source === 'gamepad' || radio;
			}
		} else if (source === 'keys' && keepsDirection(control, direction)) {
			return false;
		}
		const found = nextFocus(focused, direction, scope);
		// Past a line's end, a radio button's arrow leaves its group only for something on that
		// line: the nearest element that side may be far above (the colour themes' last line
		// would reach the theme switch at the top).
		const next =
			atEnd && found !== undefined && isRadio(focused) && sideways(direction)
				? overlapsLine(radioItem(focused), found)
					? found
					: undefined
				: found;
		if (next !== undefined) moveFocus(next);
		// With nothing that way, focus stays: the key is still taken, or Android's WebView would
		// move focus by its own spatial navigation, to wherever it finds something (a label, the
		// far side of the screen).
		return true;
	}

	/**
	 * Sends `direction`'s arrow to a control that reads keys itself. A native radio button only
	 * moves on a real key, so its group's next radio button is checked here, as the key would.
	 */
	#sendArrow(control: HTMLElement, direction: Direction): void {
		if (!sendKey(control, ARROW_KEYS[direction])) return;
		if (!isRadio(control)) return;
		const group = radioGroup(control);
		const next = group[group.indexOf(control) + stepOf(direction)];
		if (next === undefined || next === control) return;
		next.focus({ focusVisible: true });
		next.click();
	}

	#select(source: InputSource): boolean {
		const scope = navigationScope();
		const focused = focusedIn(scope);
		if (focused === undefined) {
			const start = startElement(scope);
			if (start !== undefined) moveFocus(start);
			return start !== undefined;
		}
		const control = describeControl(focused);
		// Enter activates links and buttons by itself, and a text field or a list keeps it (a
		// search's "search" key, the list's highlighted item); a switch or a radio button only
		// toggles on Space, so it is clicked here.
		if (control.kind === 'text') {
			// A field the arrows reached opens its on-screen keyboard now; Enter would search.
			if (source === 'keys' && keyboardWaits(focused)) {
				activateField(focused);
				return true;
			}
			if (source === 'gamepad') activateField(focused);
			// Not counted as handled: the key a controller also sends on Android, which carries the
			// user activation the Gamepad API lacks, still reaches the field (see `#press`).
			return false;
		}
		// A list (a select's, a menu) chooses its highlighted item on Enter, which a controller sends.
		if (control.kind === 'list') {
			if (source === 'gamepad') sendKey(focused, 'Enter');
			return source === 'gamepad';
		}
		const toggles =
			focused instanceof HTMLInputElement &&
			(focused.type === 'checkbox' || focused.type === 'radio');
		if (source === 'keys' && !toggles) return false;
		focused.click();
		return true;
	}
}

/**
 * Activates a text field for a controller's A, as a tap would: focused anew and clicked, which opens
 * the system's on-screen keyboard where there is one, so a controller alone can type.
 */
function activateField(field: HTMLElement): void {
	field.blur();
	field.focus({ focusVisible: true });
	field.click();
}

/** Reads and provides the app's {@link InputController} through context. */
export const [getInput, setInput] = createContext<InputController>();
