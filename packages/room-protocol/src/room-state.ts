/**
 * The room state: what the room plays and where, the same for every participant. A movie or an
 * episode (none until a participant picks one), the provider everyone plays (none until the
 * first stream starts), the playback speed, whether it plays, and the position at a moment of the
 * room's clock (the Durable Object's, in milliseconds since the Unix epoch). From those, every
 * participant works out where playback should stand at any moment ({@link expectedPosition}).
 * @module
 */

import * as v from 'valibot';
import { MAX_POSITION } from './limits.ts';

/** Validates a TMDB id: a positive safe integer. */
export const roomTmdbIdSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(1));

/** Validates a season or episode number: a non-negative safe integer. */
const numberInSeriesSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(0));

/** Validates what a room plays: a movie, or an episode of a series, by TMDB ids. */
export const roomMediaSchema = v.variant('kind', [
	v.strictObject({ kind: v.literal('movie'), id: roomTmdbIdSchema }),
	v.strictObject({
		kind: v.literal('episode'),
		seriesId: roomTmdbIdSchema,
		season: numberInSeriesSchema,
		episode: numberInSeriesSchema
	})
]);

/** What a room plays. */
export type RoomMedia = v.InferOutput<typeof roomMediaSchema>;

/** Whether two medias are the same movie or episode. */
export function sameRoomMedia(first: RoomMedia, second: RoomMedia): boolean {
	if (first.kind === 'movie') return second.kind === 'movie' && first.id === second.id;
	if (second.kind === 'movie') return false;
	return (
		first.seriesId === second.seriesId &&
		first.season === second.season &&
		first.episode === second.episode
	);
}

/** Validates a provider's name, as telescope names them ("Light", "Nebula"). */
export const providerNameSchema = v.pipe(
	v.string(),
	v.regex(/^[A-Za-z0-9][A-Za-z0-9 ._-]{0,31}$/, 'expected a provider name')
);

/** Every playback speed: 0.25 to 2 in steps of 0.25. */
export const ROOM_SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;

/** Validates a playback speed. */
export const roomSpeedSchema = v.picklist(ROOM_SPEEDS);

/** A playback speed. */
export type RoomSpeed = (typeof ROOM_SPEEDS)[number];

/** Validates a position in the video, in seconds. */
export const positionSchema = v.pipe(
	v.number(),
	v.finite(),
	v.minValue(0),
	v.maxValue(MAX_POSITION)
);

/** Validates a moment of the room's clock: milliseconds since the Unix epoch. */
export const roomTimeSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(0));

/** Validates a room state. */
export const roomStateSchema = v.strictObject({
	media: v.optional(roomMediaSchema),
	provider: v.optional(providerNameSchema),
	speed: roomSpeedSchema,
	playing: v.boolean(),
	/** Where playback stood at `at`, in seconds. */
	position: positionSchema,
	/** The moment of the room's clock `position` was true at. */
	at: roomTimeSchema
});

/** What the room plays and where. */
export type RoomState = v.InferOutput<typeof roomStateSchema>;

/** The state of a new room: nothing picked, paused at the start, at normal speed. */
export function initialRoomState(now: number): RoomState {
	return { speed: 1, playing: false, position: 0, at: now };
}

/**
 * Where playback should stand at `roomTime` (a moment of the room's clock): the state's
 * position, plus the time since then at the room's speed while it plays. Never before 0, and
 * never beyond {@link MAX_POSITION}.
 */
export function expectedPosition(state: RoomState, roomTime: number): number {
	if (!state.playing) return state.position;
	const elapsed = Math.max(0, roomTime - state.at) / 1000;
	return Math.min(MAX_POSITION, state.position + elapsed * state.speed);
}
