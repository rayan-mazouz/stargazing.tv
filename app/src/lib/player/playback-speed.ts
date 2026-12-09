/**
 * Playback speeds: 0.25 to 2 in steps of 0.25, for the current video only. The player applies
 * the speed itself (`playbackRate`); providers serve the same files at any speed.
 * @module
 */

/** Every speed offered, slowest first. */
export const PLAYBACK_SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;

/** One of {@link PLAYBACK_SPEEDS}. */
export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];

/** The speed every video starts at. */
export const NORMAL_SPEED: PlaybackSpeed = 1;

/** `value` as a playback speed, or `undefined` when it isn't one of {@link PLAYBACK_SPEEDS}. */
export function playbackSpeedOf(value: number): PlaybackSpeed | undefined {
	return PLAYBACK_SPEEDS.find((speed) => speed === value);
}

/** The next speed up (`>`), or `speed` itself at the fastest. */
export function fasterSpeed(speed: PlaybackSpeed): PlaybackSpeed {
	return PLAYBACK_SPEEDS.find((candidate) => candidate > speed) ?? speed;
}

/** The next speed down (`<`), or `speed` itself at the slowest. */
export function slowerSpeed(speed: PlaybackSpeed): PlaybackSpeed {
	return PLAYBACK_SPEEDS.findLast((candidate) => candidate < speed) ?? speed;
}
