/**
 * Seeking: the "Seek step" setting's values, and positions kept within the video.
 * @module
 */

import { seconds, type Seconds } from '#lib/seconds.ts';

/** The "Seek step" setting's values: how far seeking backward or forward moves, in seconds. */
export const SEEK_STEPS = [5, 10, 15, 30] as const;

/** One of {@link SEEK_STEPS}. */
export type SeekStep = (typeof SEEK_STEPS)[number];

/** The seek step of a new installation. */
export const DEFAULT_SEEK_STEP: SeekStep = 10;

/** `position` kept between the start and `duration` (when known). */
export function clampPosition(position: number, duration: Seconds | undefined): Seconds {
	const latest = duration ?? Infinity;
	return seconds(Math.max(0, Math.min(position, latest)));
}
