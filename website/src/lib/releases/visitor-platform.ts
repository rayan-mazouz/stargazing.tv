/**
 * Guesses the visitor's platform, so the download page and the invite page can suggest its
 * builds first. A convenience only: every build stays listed, and a wrong or missing guess
 * costs nothing. Reads `navigator.userAgentData.platform` where the browser has it (Chromium),
 * otherwise the user agent string. iPhones, iPads and ChromeOS have no build, so they get no
 * suggestion.
 * @module
 */

import * as v from 'valibot';
import type { Platform } from '@stargazing/releases/release-manifest';

/** What the guess reads from `navigator`. */
export interface NavigatorClues {
	/** `navigator.userAgentData`, which only Chromium has: read only if it has a `platform`. */
	readonly userAgentData?: unknown;
	readonly userAgent: string;
	/** Tells an iPad, whose Safari says it is a Mac, from a Mac. */
	readonly maxTouchPoints: number;
}

const userAgentDataSchema = v.object({ platform: v.string() });

/** The platforms `userAgentData.platform` names, as Chromium names them. */
const CLIENT_HINT_PLATFORMS: ReadonlyMap<string, Platform> = new Map([
	['Windows', 'windows'],
	['macOS', 'macos'],
	['Linux', 'linux'],
	['Android', 'android']
]);

/** The visitor's platform, or `undefined` when it has no build or can't be told. */
export function detectPlatform(clues: NavigatorClues): Platform | undefined {
	const hints = v.safeParse(userAgentDataSchema, clues.userAgentData);
	if (hints.success && hints.output.platform !== '') {
		return CLIENT_HINT_PLATFORMS.get(hints.output.platform);
	}
	return platformFromUserAgent(clues.userAgent, clues.maxTouchPoints);
}

/** The platform a user agent string names. Order matters: Android's says Linux too. */
function platformFromUserAgent(userAgent: string, maxTouchPoints: number): Platform | undefined {
	if (userAgent.includes('Android')) return 'android';
	if (/iPhone|iPad|iPod|CrOS/.test(userAgent)) return undefined;
	if (userAgent.includes('Windows')) return 'windows';
	// iPadOS's Safari asks for desktop sites as a Mac; only the touch screen gives it away.
	if (userAgent.includes('Macintosh')) return maxTouchPoints > 1 ? undefined : 'macos';
	if (/Linux|X11/.test(userAgent)) return 'linux';
	return undefined;
}
