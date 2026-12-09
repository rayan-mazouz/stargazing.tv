/**
 * The visitor's platform, as a state the download and invite pages show their suggestion from.
 * It can only be read in the browser, once the page is shown: before that (and when the website
 * is prerendered) it is unknown, and the pages show nothing platform-specific.
 * @module
 */

import { detectPlatform } from './visitor-platform.ts';
import type { Platform } from '@stargazing/releases/release-manifest';

/** The visitor's platform, once it has been read. */
export class VisitorPlatform {
	#platform = $state<Platform | undefined>();
	#known = $state(false);

	/** The platform, or `undefined` while unknown or when it has no build. */
	get platform(): Platform | undefined {
		return this.#platform;
	}

	/** Whether the platform has been read (it may still be `undefined`: no build for it). */
	get known(): boolean {
		return this.#known;
	}

	/**
	 * Reads the platform from `navigator`. An attachment (`{@attach visitor.detect}`) on the
	 * element that shows the suggestion, so it runs in the browser, after the page is shown.
	 */
	readonly detect = (): void => {
		this.#platform = detectPlatform(navigator);
		this.#known = true;
	};
}
