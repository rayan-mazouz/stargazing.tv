/**
 * Where a movie or episode with saved progress starts again: where it stopped, a few seconds
 * earlier so the viewer finds the thread again. Whether it counts as watched (and starts over)
 * is the library's rule.
 * @module
 */

import { seconds, type Seconds } from '#lib/seconds.ts';

/** How far before the saved position playback resumes. */
export const RESUME_REWIND = 5;

/** The position to start at, given the saved one (`undefined`: none, start at the beginning). */
export function resumePosition(saved: Seconds | undefined, duration: Seconds | undefined): Seconds {
	if (saved === undefined) return seconds(0);
	const resumed = Math.max(0, saved - RESUME_REWIND);
	return seconds(duration === undefined ? resumed : Math.min(resumed, duration));
}
