/**
 * Seeking with taps, on touch screens: a tap shows or hides the controls; a second tap on the
 * left or right third, soon after the first, seeks back or forward by the seek step, and each
 * further quick tap there adds another step. Pure: the player feeds it each tap with its time.
 * @module
 */

import { seconds, type Seconds } from '#lib/seconds.ts';

/** The longest pause between two taps of one double tap (or of a run of taps), in milliseconds. */
export const DOUBLE_TAP_WINDOW_MS = 300;

/** Where a tap lands: the left third seeks backward, the right third forward. */
export type TapZone = 'backward' | 'middle' | 'forward';

/** A tap: where, and when (milliseconds, any monotonic clock). */
export interface Tap {
	readonly zone: TapZone;
	readonly at: number;
}

/** What taps so far have done. */
export interface TapState {
	readonly lastTap: Tap | undefined;
	/** How far the current run of seeking taps has moved, signed; 0 when none runs. */
	readonly seekTotal: Seconds;
}

/** What a tap does: toggle the controls, or seek `by` (signed), with the run's `total` so far. */
export type TapAction =
	| { readonly kind: 'toggleControls' }
	| { readonly kind: 'seek'; readonly by: Seconds; readonly total: Seconds };

/** Before any tap. */
export const NO_TAPS: TapState = { lastTap: undefined, seekTotal: seconds(0) };

/** The zone of a tap `x` pixels from the left of a `width`-wide player. */
export function tapZone(x: number, width: number): TapZone {
	if (x < width / 3) return 'backward';
	return x > (width * 2) / 3 ? 'forward' : 'middle';
}

/** What `tap` does after `state`, and the state after it. `step` is the seek step. */
export function registerTap(
	state: TapState,
	tap: Tap,
	step: Seconds
): { readonly state: TapState; readonly action: TapAction } {
	const previous = state.lastTap;
	const continues =
		tap.zone !== 'middle' &&
		previous?.zone === tap.zone &&
		tap.at - previous.at <= DOUBLE_TAP_WINDOW_MS;
	if (!continues) {
		return { state: { lastTap: tap, seekTotal: seconds(0) }, action: { kind: 'toggleControls' } };
	}
	const by = seconds((tap.zone === 'backward' ? -1 : 1) * step);
	const total = seconds(state.seekTotal + by);
	return { state: { lastTap: tap, seekTotal: total }, action: { kind: 'seek', by, total } };
}
