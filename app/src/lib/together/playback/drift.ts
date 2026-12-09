/**
 * Drift correction (AGENTS.md, Playback sync): compared with where the room says playback should
 * be at each `timeupdate`. Under {@link DRIFT_TOLERANCE}, nothing; up to {@link SEEK_THRESHOLD},
 * the playback rate is nudged {@link NUDGE_RATE} above or below the room's speed until within
 * {@link NUDGE_TARGET}, then back to the room's speed; beyond it, a seek.
 * @module
 */

/** The drift left alone, in seconds. */
export const DRIFT_TOLERANCE = 0.3;

/** The drift beyond which the player seeks, in seconds. */
export const SEEK_THRESHOLD = 2;

/** How close a nudge brings playback before it stops, in seconds. */
export const NUDGE_TARGET = 0.15;

/** How far a nudge moves the rate from the room's speed, as a fraction of it. */
export const NUDGE_RATE = 0.05;

/** What to do about the drift: play at `rate` (the room's speed, or a nudge), or seek. */
export type DriftCorrection =
	| { readonly kind: 'rate'; readonly rate: number }
	| { readonly kind: 'seek'; readonly position: number };

/**
 * The correction for playback at `actual` when the room expects `expected` (seconds), at the
 * room's `speed`, `nudging` when a nudge is under way.
 */
export function correctDrift(
	actual: number,
	expected: number,
	speed: number,
	nudging: boolean
): DriftCorrection {
	const drift = actual - expected;
	const size = Math.abs(drift);
	if (size > SEEK_THRESHOLD) return { kind: 'seek', position: expected };
	if (size >= DRIFT_TOLERANCE || (nudging && size > NUDGE_TARGET)) {
		// Ahead plays slower, behind plays faster.
		return { kind: 'rate', rate: speed * (drift > 0 ? 1 - NUDGE_RATE : 1 + NUDGE_RATE) };
	}
	return { kind: 'rate', rate: speed };
}
