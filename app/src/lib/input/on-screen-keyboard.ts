/**
 * The on-screen keyboard of a text field the arrows reach (a remote, a keyboard, a controller).
 * Android's opens as soon as a field takes the focus and then takes every arrow itself, so a remote
 * only passing over the search field would be held in its keyboard until Back. A field the arrows
 * focus is read-only, which opens no on-screen keyboard, until `select`, a tap, a typed character
 * (a physical keyboard's) or focus leaving it. Read-only rather than `inputmode="none"`: Android's
 * WebView keeps a remote's OK from the page on an editable field, so `select` would never come.
 * @module
 */

/** Set on a field read-only until its on-screen keyboard may open. */
const WAITING = 'data-keyboard-waiting';

/** Keeps `field`'s on-screen keyboard closed until `select`, a tap, typing, or focus leaving it. */
export function deferKeyboard(field: HTMLElement): void {
	const editable =
		field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field : undefined;
	if (editable === undefined || editable.readOnly) return;
	editable.readOnly = true;
	field.setAttribute(WAITING, '');
	const listening = new AbortController();
	const release = (): void => {
		listening.abort();
		editable.readOnly = false;
		field.removeAttribute(WAITING);
	};
	const { signal } = listening;
	// A tap opens the keyboard as on any field: the field is editable again before it lands.
	field.addEventListener('pointerdown', release, { signal });
	field.addEventListener('focusout', release, { signal });
	// A character typed on a physical keyboard goes in: the field is editable before it does.
	field.addEventListener(
		'keydown',
		(event) => {
			if (event.key.length === 1 && !event.ctrlKey && !event.metaKey) release();
		},
		{ signal }
	);
}

/** Whether `field`'s on-screen keyboard waits for `select`. */
export function keyboardWaits(field: Element): boolean {
	return field.hasAttribute(WAITING);
}
