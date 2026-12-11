/**
 * What the focused element does with the arrows and Escape itself, so spatial navigation leaves
 * them to it: a text field moves its caret left and right until it reaches an end; a slider, a
 * segmented control or tabs change along their orientation, and focus leaves them across it; the
 * items of a menu or list move among themselves; a search field with text clears it on Escape. A
 * select field (the button of `horizon-design`'s `Select`) keeps nothing: its arrows would change
 * its value unseen, so focus moves instead and `select` opens its list. Radio buttons in a column
 * keep nothing either: focus moves along them, and `select` checks one. A control marked to adjust
 * on `select` (`ADJUST_ON_SELECT`: the player's seek bar and volume, set among other controls)
 * keeps nothing either until `select` starts adjusting it (`ADJUSTING`); it is then a choice.
 * @module
 */

import type { Direction } from './actions.ts';

/**
 * Marks a control (or its container) the arrows only move focus from, until `select` starts
 * adjusting it: it sits among other controls, which its own arrows would trap focus away from.
 */
const ADJUST_ON_SELECT_ATTRIBUTE = 'data-adjust-on-select';

/** The attributes of a control that adjusts on `select` (see the module). */
export const ADJUST_ON_SELECT = { [ADJUST_ON_SELECT_ATTRIBUTE]: '' } as const;

/** The attribute the input module sets on an `ADJUST_ON_SELECT` control while it is adjusted. */
export const ADJUSTING = 'data-adjusting';

/**
 * The event `select` or `back` dispatches on an `ADJUST_ON_SELECT` control as it ends its
 * adjusting: its `detail` is `true` for `select` (keep what was adjusted, as the seek bar seeks
 * to its preview), `false` for `back` (drop it). It bubbles from the control (the player counts it as input), and no
 * page's action handler runs.
 */
export const ADJUST_END_EVENT = 'adjustend';

/** The orientation of a control that changes with the arrows. */
export type Orientation = 'horizontal' | 'vertical';

/** The focused element, as far as the arrows and Escape go. */
export type FocusedControl =
	| {
			readonly kind: 'text';
			readonly caretAtStart: boolean;
			readonly caretAtEnd: boolean;
			readonly multiline: boolean;
			/** Whether Escape clears it: a search field with text. */
			readonly clearsOnEscape: boolean;
	  }
	/** A slider, a radio of a group, a tab: the arrows along it change it. */
	| { readonly kind: 'choice'; readonly orientation: Orientation }
	/** A select field: the button that opens a list box (ARIA's `combobox`). */
	| { readonly kind: 'select' }
	/** A control that adjusts on `select`, not adjusted now: the arrows move focus. */
	| { readonly kind: 'adjustable' }
	/** A menu, a list box, their items: the arrows move among the items. */
	| { readonly kind: 'list' }
	| { readonly kind: 'other' };

/** Whether `control` uses `direction` itself, so focus must not move. */
export function keepsDirection(control: FocusedControl, direction: Direction): boolean {
	switch (control.kind) {
		case 'text':
			if (direction === 'left') return !control.caretAtStart;
			if (direction === 'right') return !control.caretAtEnd;
			return control.multiline;
		case 'choice':
			return control.orientation === 'horizontal'
				? direction === 'left' || direction === 'right'
				: direction === 'up' || direction === 'down';
		case 'list':
			return true;
		case 'select':
		case 'adjustable':
		case 'other':
			return false;
		default: {
			const unknownControl: never = control;
			return unknownControl;
		}
	}
}

/** Whether `control` uses Escape itself, so it doesn't go back. */
export function keepsEscape(control: FocusedControl): boolean {
	return control.kind === 'text' && control.clearsOnEscape;
}

const TEXT_INPUT_TYPES: ReadonlySet<string> = new Set([
	'text',
	'search',
	'email',
	'url',
	'tel',
	'password'
]);

const LIST_ROLES: ReadonlySet<string> = new Set([
	'menu',
	'menuitem',
	'menuitemcheckbox',
	'menuitemradio',
	'listbox',
	'option',
	'tree',
	'treeitem',
	'grid',
	'gridcell'
]);

/** The `ADJUST_ON_SELECT` control `element` is, or is in. */
export function adjustableOf(element: Element): HTMLElement | undefined {
	const adjustable = element.closest(`[${ADJUST_ON_SELECT_ATTRIBUTE}]`);
	return adjustable instanceof HTMLElement ? adjustable : undefined;
}

/** Describes the focused `element`. */
export function describeControl(element: Element): FocusedControl {
	if (adjustableOf(element)?.hasAttribute(ADJUSTING) === false) return { kind: 'adjustable' };
	if (element instanceof HTMLTextAreaElement) return textControl(element, true);
	if (element instanceof HTMLInputElement) {
		if (TEXT_INPUT_TYPES.has(element.type)) return textControl(element, false);
		if (element.type === 'range') return { kind: 'choice', orientation: 'horizontal' };
		if (element.type === 'radio') return radioControl(element);
		return { kind: 'other' };
	}
	if (element instanceof HTMLElement && element.isContentEditable) {
		return {
			kind: 'text',
			caretAtStart: false,
			caretAtEnd: false,
			multiline: true,
			clearsOnEscape: false
		};
	}
	const role = element.getAttribute('role') ?? '';
	if (role === 'combobox') return { kind: 'select' };
	if (role === 'slider') return { kind: 'choice', orientation: orientationOf(element) };
	if (role === 'radio') return radioControl(element);
	if (role === 'tab') {
		return { kind: 'choice', orientation: orientationOf(element.closest('[role="tablist"]')) };
	}
	if (LIST_ROLES.has(role)) return { kind: 'list' };
	return { kind: 'other' };
}

/**
 * A radio button: a choice along a row (a segmented control), whose arrows change it; in a column
 * (the player's quality or provider), the arrows only move focus along it and past it, and
 * `select` checks one, since checking each on the way would switch the stream at every step.
 */
function radioControl(radio: Element): FocusedControl {
	const orientation = orientationOf(radio.closest('[role="radiogroup"]'));
	return orientation === 'vertical' ? { kind: 'other' } : { kind: 'choice', orientation };
}

function textControl(
	field: HTMLInputElement | HTMLTextAreaElement,
	multiline: boolean
): FocusedControl {
	// Some input types (email) have no caret position: they keep both arrows.
	const start = field.selectionStart;
	const end = field.selectionEnd;
	const length = field.value.length;
	return {
		kind: 'text',
		caretAtStart: start === 0 && end === 0,
		caretAtEnd: start === length && end === length,
		multiline,
		clearsOnEscape: field.type === 'search' && length > 0
	};
}

/**
 * The orientation `element` declares (ARIA's, or Ark's `data-orientation`): horizontal unless it
 * says vertical, as ARIA's default for sliders, radio groups and tab lists.
 */
function orientationOf(element: Element | null): Orientation {
	const declared =
		element?.getAttribute('aria-orientation') ?? element?.getAttribute('data-orientation');
	return declared === 'vertical' ? 'vertical' : 'horizontal';
}
