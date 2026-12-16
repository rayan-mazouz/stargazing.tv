/**
 * Spatial navigation: where focus goes for each direction, through `@bbc/tv-lrud-spatial`, which
 * nothing else imports. It moves real DOM focus to the nearest focusable element that way, and
 * is configured by HTML attributes, which components set:
 *
 * - `nav`, `section` and the {@link FOCUS_GROUP} class make a group: a direction prefers the
 *   group's own elements, and entering a group focuses the element last focused in it, named by
 *   its `data-focus` attribute (the id of that element; a group can name its first one), or else
 *   its first element. So a row of cards remembers the card the user left.
 * - `data-block-exit="down"` (directions, space-separated) on a group keeps focus in it that way,
 *   as a list still loading its next page does.
 * - The {@link NOT_NAVIGABLE} class takes an element, and what it holds, out of navigation.
 * - {@link WHOLE_AREA} on a group measures it by its whole box, whose element it focuses: a
 *   slider, whose thumb alone is small and wherever its value puts it.
 * - An element scrolled out of sight in a list focus isn't in is never a candidate: its place past
 *   the list's edge could be nearer than what shows. Within its own list, it is, and focusing it
 *   scrolls to it.
 * - From the page's content (`<main>`), a direction prefers the page's own elements, even scrolled
 *   away: the header, always in view, is reached only when the page has nothing that way. From
 *   the header, likewise, the header's own elements come first. The sidebar, marked by
 *   {@link SIDE_NAVIGATION}, keeps its own: left from the page or the header, once they have
 *   nothing that way, enters it at the current page's link; right leaves it for the nearest of
 *   the two; up and down stay in it, and the page and the header never cross into it that way.
 * - {@link NAVIGATION_ROW} on a bar of controls makes left and right step through its elements
 *   in document order, whatever their places: a bar that wraps onto two rows (the player's, in a
 *   narrow window) is still one row to the arrows. Up and down stay spatial.
 * - `data-always-in-view` marks a sticky bar (the header, the sidebar), whose elements are never scrolled to:
 *   the page would scroll for nothing.
 *
 * The library counts links, buttons, inputs and elements with a `tabindex` as focusable.
 *
 * A group of radio buttons is entered at its checked one, as Tab enters it. While a modal dialog
 * is open, navigation stays in it; while a select's or a menu's open list has focus, in that list,
 * even when it shows over a dialog from outside it (`horizon-design` puts it in a portal). When
 * nothing has focus, a direction
 * focuses the first element of the page on screen. The element focused is scrolled into view
 * with room around it, from the `scroll-margin` the stylesheet gives every focusable element:
 * smoothly, or at once when presses follow each other quickly, so the scroll keeps up; an element
 * the page's first screen holds scrolls the page back to its top.
 * @module
 */

import { getNextFocus } from '@bbc/tv-lrud-spatial';
import type { Direction } from './actions.ts';

/** The class that groups elements (see the module). */
export const FOCUS_GROUP = 'lrud-container';

/** The class that takes an element out of navigation (see the module). */
export const NOT_NAVIGABLE = 'lrud-ignore';

const WHOLE_AREA_ATTRIBUTE = 'data-lrud-consider-container-distance';

/** The attributes of a group measured by its whole box (see the module), with {@link FOCUS_GROUP}. */
export const WHOLE_AREA = { [WHOLE_AREA_ATTRIBUTE]: '' } as const;

const NAVIGATION_ROW_ATTRIBUTE = 'data-navigation-row';

/** The attributes of a bar the arrows go through in document order (see the module). */
export const NAVIGATION_ROW = { [NAVIGATION_ROW_ATTRIBUTE]: '' } as const;

const SIDE_NAVIGATION_ATTRIBUTE = 'data-side-navigation';

/** The attributes of the app's sidebar (see the module). */
export const SIDE_NAVIGATION = { [SIDE_NAVIGATION_ATTRIBUTE]: '' } as const;

/** The library's types take the directions as key codes, which it maps to directions. */
const DIRECTION_CODES: Readonly<Record<Direction, number>> = {
	left: 37,
	up: 38,
	right: 39,
	down: 40
};

/** Every element that may take focus, as the library sees them. */
const FOCUSABLE = 'a[href], button, input, textarea, [tabindex]';

/** An open modal dialog: horizon-design's (Ark UI marks an open one), or one of ours. */
const OPEN_MODAL = '[aria-modal="true"]:not([data-state="closed"])';

/** The open list of a select or a menu (Ark UI marks an open one). */
const OPEN_LIST = '[role="listbox"][data-state="open"], [role="menu"][data-state="open"]';

/**
 * Whether `element` is one spatial navigation moves to, rather than a container focused by
 * script.
 */
export function isNavigable(element: Element): boolean {
	return element instanceof HTMLElement && element.tabIndex >= 0 && element.matches(FOCUSABLE);
}

/**
 * The element navigation stays in: the open list that has focus, else the topmost open modal
 * dialog, else the whole page.
 */
export function navigationScope(): HTMLElement {
	const list = document.activeElement?.closest(OPEN_LIST);
	if (list instanceof HTMLElement) return list;
	const modals = [...document.querySelectorAll<HTMLElement>(OPEN_MODAL)].filter(isShown);
	return modals.at(-1) ?? document.body;
}

/** The element focus moves to from `from` in `direction`, within `scope`, if there is one. */
export function nextFocus(
	from: Element,
	direction: Direction,
	scope: HTMLElement
): HTMLElement | undefined {
	const row =
		direction === 'left' || direction === 'right'
			? from.closest(`[${NAVIGATION_ROW_ATTRIBUTE}]`)
			: null;
	if (row instanceof HTMLElement) {
		const items = focusables(row);
		const index = items.findIndex((item) => item === from);
		// At either end of the row, focus stays.
		if (index !== -1) return items[index + (direction === 'right' ? 1 : -1)];
	}
	// Leaving a group measured by its whole box starts from that box: from its element, the library
	// would find the group itself, which it doesn't focus.
	const origin = from.closest(`[${WHOLE_AREA_ATTRIBUTE}]`) ?? from;
	const finish = (next: HTMLElement | undefined): HTMLElement | undefined =>
		next === undefined ? undefined : (checkedRadioFor(next, from) ?? next);
	const find = (within: HTMLElement): HTMLElement | undefined =>
		withoutHiddenElsewhere(from, () => getNextFocus(origin, DIRECTION_CODES[direction], within));
	// The region's own elements come first. From the page, the header, always in view, would be
	// nearer than what the page has scrolled away above (a banner's buttons), and is reached only
	// past the page's top; from the header, the page below would be nearer than the header's far
	// end, and is reached only going down.
	const sidebar = scope.querySelector<HTMLElement>(`[${SIDE_NAVIGATION_ATTRIBUTE}]`) ?? undefined;
	const region = [scope.querySelector('main'), scope.querySelector('header'), sidebar].find(
		(candidate) => candidate?.contains(from) === true
	);
	if (region === undefined || region === null) return finish(find(scope));
	const within = find(region);
	if (within !== undefined) return finish(within);
	// The sidebar is left only to the right; the rest of the window is entered from it the same way.
	const outside = (): HTMLElement | undefined =>
		sidebar === undefined ? find(scope) : withoutElement(sidebar, () => find(scope));
	if (region === sidebar) return direction === 'right' ? finish(outside()) : undefined;
	if (direction === 'left') return sidebar === undefined ? undefined : enteredSidebar(sidebar);
	// Only up and down cross between the header and the page.
	return direction === 'right' ? undefined : finish(outside());
}

/** The sidebar's link to the current page, where entering it starts, else its first element. */
function enteredSidebar(sidebar: HTMLElement): HTMLElement | undefined {
	const links = focusables(sidebar);
	return links.find((link) => link.getAttribute('aria-current') === 'page') ?? links[0];
}

/** What `find` gives while `element`, and what it holds, are out of navigation. */
function withoutElement(
	element: HTMLElement,
	find: () => HTMLElement | undefined
): HTMLElement | undefined {
	element.classList.add(NOT_NAVIGABLE);
	try {
		return find();
	} finally {
		element.classList.remove(NOT_NAVIGABLE);
	}
}

/** How many scrolled lists a direction may look past before it gives up. */
const MAXIMUM_HIDDEN_RETRIES = 4;

/**
 * The library's next element (`find`), never one scrolled out of sight in a list that `from`
 * isn't in: such an element still has its place, past the list's edge, which may be nearer than
 * what shows (the button under a scrolled list of languages). Within its own list, moving on to
 * an element out of sight scrolls to it, as a row of cards does.
 */
function withoutHiddenElsewhere(
	from: Element,
	find: () => HTMLElement | null
): HTMLElement | undefined {
	const ignored: Element[] = [];
	try {
		let next = find() ?? undefined;
		for (let tries = 0; next !== undefined && tries < MAXIMUM_HIDDEN_RETRIES; tries++) {
			const list = hidingList(next, from);
			if (list === undefined) return next;
			for (const element of focusables(list)) {
				if (isHiddenIn(element, list)) {
					element.classList.add(NOT_NAVIGABLE);
					ignored.push(element);
				}
			}
			next = find() ?? undefined;
		}
		return next;
	} finally {
		for (const element of ignored) element.classList.remove(NOT_NAVIGABLE);
	}
}

/** The scrolling ancestor that hides `element` from sight, unless `from` is in it too. */
function hidingList(element: Element, from: Element): HTMLElement | undefined {
	for (let ancestor = element.parentElement; ancestor !== null; ancestor = ancestor.parentElement) {
		if (ancestor.contains(from)) return undefined;
		const style = getComputedStyle(ancestor);
		if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
		if (isHiddenIn(element, ancestor)) return ancestor;
	}
	return undefined;
}

/** Whether `element` lies wholly outside `list`'s box, scrolled out of sight. */
function isHiddenIn(element: Element, list: Element): boolean {
	const own = element.getBoundingClientRect();
	const box = list.getBoundingClientRect();
	return (
		own.bottom <= box.top || own.top >= box.bottom || own.right <= box.left || own.left >= box.right
	);
}

/** The checked radio button of `next`'s group, when focus enters that group from `from`. */
function checkedRadioFor(next: HTMLElement, from: Element): HTMLInputElement | undefined {
	if (!isRadio(next) || next.checked || (isRadio(from) && sameGroup(from, next))) return undefined;
	return [...document.querySelectorAll('input[type="radio"]')]
		.filter(isRadio)
		.find((radio) => radio.checked && sameGroup(radio, next));
}

function isRadio(element: Element): element is HTMLInputElement {
	return element instanceof HTMLInputElement && element.type === 'radio';
}

/** Whether two radio buttons are of one group: one name, one form. */
export function sameGroup(first: HTMLInputElement, second: HTMLInputElement): boolean {
	return first.name === second.name && first.form === second.form;
}

/** The elements of `scope` that can take focus now: shown, enabled, and navigable. */
export function focusables(scope: HTMLElement): HTMLElement[] {
	return [...scope.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
		(element) =>
			element.tabIndex >= 0 &&
			!element.matches(':disabled') &&
			element.closest(`.${NOT_NAVIGABLE}, [inert]`) === null &&
			isShown(element)
	);
}

/**
 * Where focus starts in `scope` when nothing has it: the first element of the page's content on
 * screen, else its first element (which then scrolls into view), else the scope's first element
 * on screen, else its first.
 */
export function startElement(scope: HTMLElement): HTMLElement | undefined {
	const candidates = focusables(scope);
	const content = document.getElementById('content');
	const inContent = candidates.filter((element) => content?.contains(element) === true);
	return inContent.find(isOnScreen) ?? inContent[0] ?? candidates.find(isOnScreen) ?? candidates[0];
}

/**
 * Focuses `element` for a key, a remote or a controller, with the focus style, and scrolls it
 * into view with room around it.
 */
export function moveFocus(element: HTMLElement): void {
	element.focus({ preventScroll: true, focusVisible: true });
	revealFocused(element);
}

/**
 * How soon after the last reveal another one scrolls at once rather than smoothly: presses that
 * follow each other (a held arrow, a quick run along a list) would each restart a smooth scroll,
 * which then trails behind the focus.
 */
const QUICK_REVEAL_MS = 300;

let lastReveal = Number.NEGATIVE_INFINITY;

/** Scrolls `element` into view, by the least, keeping its `scroll-margin` around it in view. */
export function revealFocused(element: Element): void {
	if (element.closest('[data-always-in-view]') !== null) return;
	const now = performance.now();
	const quick = now - lastReveal < QUICK_REVEAL_MS;
	lastReveal = now;
	const smooth = !quick && !matchMedia('(prefers-reduced-motion: reduce)').matches;
	const behavior = smooth ? 'smooth' : 'instant';
	element.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior });
	// Back near the top of the page, it goes all the way up: what sits above the element (the
	// page's top, a banner's artwork) shows again, as it did before the user moved down.
	const box = element.getBoundingClientRect();
	const inPage = element.closest('[role="dialog"], [role="alertdialog"]') === null;
	if (inPage && scrollY > 0 && box.bottom + scrollY + TOP_ROOM_PX <= innerHeight) {
		scrollTo({ top: 0, behavior });
	}
}

/** The room below an element that, near the top of the page, still sends the page to its top. */
const TOP_ROOM_PX = 64;

function isOnScreen(element: Element): boolean {
	const box = element.getBoundingClientRect();
	return box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth;
}

function isShown(element: Element): boolean {
	const box = element.getBoundingClientRect();
	return box.width > 0 || box.height > 0;
}
