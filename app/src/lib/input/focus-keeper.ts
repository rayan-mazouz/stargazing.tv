/**
 * Focus is never lost (AGENTS.md, Input, focus and navigation): when the focused element leaves
 * the page (a list replaced, a button that hides once pressed), its nearest neighbour takes focus,
 * so the next press of a remote starts from where the user was. A focus given that way is brought
 * into view for a keyboard, a remote or a controller, whose focus is the only way to the page, and
 * never after a tap or a click, where scrolling would take the page from under the user.
 * Navigations are left alone: SvelteKit puts focus at the start of the new page itself, and going
 * back gives focus to the element nearest where it was when the user left (see
 * {@link FocusKeeper.place}).
 * @module
 */

import { nearestItem, type Box } from './nearest-box.ts';
import { focusables, navigationScope, revealFocused } from './spatial-navigation.ts';

/**
 * How long focus may stay on nothing after the focused element left the page before a neighbour
 * takes it: time enough for a closing dialog or menu to give it back to its trigger itself.
 */
export const FOCUS_RECOVERY_DELAY_MS = 100;

/** Where the focused element was, in the page's coordinates (its scroll included). */
export type FocusPlace = Box;

/** Where `element` is, in the page's coordinates. */
function placeOf(element: Element): FocusPlace {
	const box = element.getBoundingClientRect();
	return {
		left: box.left + scrollX,
		top: box.top + scrollY,
		right: box.right + scrollX,
		bottom: box.bottom + scrollY
	};
}

/** Whether nothing has focus: the page's body, or an element that left the page. */
function focusIsLost(): boolean {
	const active = document.activeElement;
	return active === null || active === document.body || !active.isConnected;
}

/** Keeps focus on the page. */
export class FocusKeeper {
	/**
	 * Whether a focus the keeper gives back may scroll the page to show it: for a keyboard, a
	 * remote or a controller, whose focus is the only way to the page; never for a tap or a
	 * click, where the page moving under the finger is the page leaving the user's place.
	 */
	readonly #reveals: () => boolean;
	#focused: { readonly element: Element; readonly place: FocusPlace } | undefined;
	#recovery: ReturnType<typeof setTimeout> | undefined;
	#navigating = false;

	constructor(reveals: () => boolean = () => true) {
		this.#reveals = reveals;
	}

	/** Starts keeping focus, until the returned function is called. */
	attach = (): (() => void) => {
		const onFocusIn = (event: FocusEvent): void => {
			if (event.target instanceof Element) {
				this.#focused = { element: event.target, place: placeOf(event.target) };
			}
		};
		const observer = new MutationObserver(() => {
			if (this.#focused?.element.isConnected === false && this.#recovery === undefined) {
				this.#recovery = setTimeout(this.#recover, FOCUS_RECOVERY_DELAY_MS);
			}
		});
		addEventListener('focusin', onFocusIn, { capture: true });
		observer.observe(document.body, { childList: true, subtree: true });
		return () => {
			removeEventListener('focusin', onFocusIn, { capture: true });
			observer.disconnect();
			this.#cancelRecovery();
		};
	};

	/** A navigation starts: the old page's elements leave, which loses nothing. */
	navigationStarts(): void {
		this.#navigating = true;
		this.#cancelRecovery();
	}

	/** The navigation ended: the new page starts with nothing focused. */
	navigationEnded(): void {
		this.#navigating = false;
		this.#focused = undefined;
		this.#cancelRecovery();
	}

	/** Where focus is now, to give it back on returning to this page. */
	place(): FocusPlace | undefined {
		const active = document.activeElement;
		return active === null || focusIsLost() ? undefined : placeOf(active);
	}

	/** Focuses the element nearest `place`, unless something has taken focus meanwhile. */
	restore(place: FocusPlace): void {
		if (focusIsLost()) this.#focusNearest(place, false);
	}

	readonly #recover = (): void => {
		this.#recovery = undefined;
		const lost = this.#focused;
		if (this.#navigating || lost === undefined || lost.element.isConnected || !focusIsLost()) {
			return;
		}
		this.#focusNearest(lost.place, true);
	};

	#focusNearest(place: FocusPlace, reveal: boolean): void {
		const element = nearestItem(place, focusables(navigationScope()), placeOf);
		if (element === undefined) return;
		element.focus({ preventScroll: true });
		if (reveal && this.#reveals()) revealFocused(element);
	}

	#cancelRecovery(): void {
		clearTimeout(this.#recovery);
		this.#recovery = undefined;
	}
}
