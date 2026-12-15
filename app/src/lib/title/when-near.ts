/**
 * An attachment that calls back when its element comes near the screen, through
 * an `IntersectionObserver`: what makes a list load its next page as the user reaches its end, and a
 * row below the fold load its first page as it scrolls into view. Focus moving onto the last
 * items scrolls them into view, so it works with a keyboard, a remote or a controller too.
 * @module
 */

import type { Attachment } from 'svelte/attachments';

/** How close an element must come, as an `IntersectionObserver` root margin around the viewport. */
export interface Nearness {
	readonly margin: string;
}

/** How close to the viewport an element must come: a screenful ahead, or so. */
export const SCREEN_MARGIN = '600px 0px';

/** Calls `callback` each time the element comes within `nearness` of the screen. */
export function whenNear(
	callback: () => void,
	nearness: Nearness = { margin: SCREEN_MARGIN }
): Attachment<HTMLElement> {
	return (element) => {
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.at(-1)?.isIntersecting === true) callback();
			},
			{ rootMargin: nearness.margin }
		);
		observer.observe(element);
		return () => {
			observer.disconnect();
		};
	};
}
