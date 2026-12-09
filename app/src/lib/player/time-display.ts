/**
 * What the player's time shows. Pressing it cycles through the elapsed and total time, the time
 * remaining, "ends at" (the local clock time the video ends, at the current speed) and "ends at,
 * without the credits" (the outro's start, when TheIntroDB has it). The choice is remembered, so
 * a mode that doesn't apply to this video (no outro known) shows the nearest one that does.
 * @module
 */

import { seconds, type Seconds } from '#lib/seconds.ts';

/** The modes of the time display, in the order a press cycles through them. */
export const TIME_DISPLAY_MODES = [
	'elapsed',
	'remaining',
	'endsAt',
	'endsAtWithoutCredits'
] as const;

/** One of {@link TIME_DISPLAY_MODES}. */
export type TimeDisplayMode = (typeof TIME_DISPLAY_MODES)[number];

/** What the time display shows, ready for the interface to format. */
export type TimeDisplay =
	| { readonly kind: 'elapsed'; readonly position: Seconds; readonly duration: Seconds }
	| { readonly kind: 'remaining'; readonly remaining: Seconds }
	| {
			readonly kind: 'endsAt';
			/** The clock time it ends, in milliseconds since the Unix epoch. */
			readonly time: number;
			/** Whether that is the end of the video before its credits. */
			readonly withoutCredits: boolean;
	  };

/** What the time display depends on. */
export interface TimeDisplayInput {
	readonly position: Seconds;
	readonly duration: Seconds;
	/** The playback speed: "ends at" is clock time, so it ends sooner at a higher speed. */
	readonly speed: number;
	/** The current time, in milliseconds since the Unix epoch. */
	readonly now: number;
	/** Where the credits start, when known. */
	readonly outroStart: Seconds | undefined;
}

/** The mode after `mode`, leaving out "ends at, without the credits" when no outro is known. */
export function nextTimeDisplayMode(mode: TimeDisplayMode, hasOutro: boolean): TimeDisplayMode {
	const modes = TIME_DISPLAY_MODES.filter((each) => hasOutro || each !== 'endsAtWithoutCredits');
	const index = modes.indexOf(mode);
	return modes[(index + 1) % modes.length] ?? 'elapsed';
}

/** What the time display shows in `mode`. */
export function timeDisplay(mode: TimeDisplayMode, input: TimeDisplayInput): TimeDisplay {
	const { position, duration, speed, now, outroStart } = input;
	switch (mode) {
		case 'elapsed':
			return { kind: 'elapsed', position, duration };
		case 'remaining':
			return { kind: 'remaining', remaining: seconds(Math.max(0, duration - position)) };
		case 'endsAt':
		case 'endsAtWithoutCredits': {
			const withoutCredits = mode === 'endsAtWithoutCredits' && outroStart !== undefined;
			const end = withoutCredits ? outroStart : duration;
			const left = Math.max(0, end - position) / speed;
			return { kind: 'endsAt', time: now + left * 1000, withoutCredits };
		}
		default: {
			const unhandled: never = mode;
			throw new Error(`Unhandled time display mode: ${String(unhandled)}`);
		}
	}
}
