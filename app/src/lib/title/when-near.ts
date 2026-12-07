/**
 * An attachment that calls back when its element comes near the screen, through an
 * `IntersectionObserver`: what makes a list load its next page as the user reaches its end, and a
 * row below the fold load its first page as it scrolls into view. Focus moving onto the last
 * items scrolls them into view, so it works with a keyboard, a remote or a controller too.
 * @module
 */

import type { Attachment } from 'svelte/attachments';

/** How close an element must come, as an `IntersectionObserver` root margin. */
export interface Nearness {
	/** The margin around the viewport, or around the scrolling row. */
	readonly margin: string;
	/** Measure against the closest ancestor marked `data-scroll-row` rather than the viewport. */
	readonly withinRow?: boolean;
}

/** Calls `callback` each time the element comes within `nearness` of the screen. */
export function whenNear(
	callback: () => void,
	nearness: Nearness = { margin: '600px 0px' }
): Attachment<HTMLElement> {
	return (element) => {
		const root = nearness.withinRow === true ? element.closest('[data-scroll-row]') : null;
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) callback();
			},
			{ root, rootMargin: nearness.margin }
		);
		observer.observe(element);
		return () => {
			observer.disconnect();
		};
	};
}
