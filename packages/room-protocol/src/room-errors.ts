/**
 * Why the room refuses or closes a socket: a stable code, sent in an `error` message just before
 * the socket closes, and the application close code (4000 to 4999) it closes with. A page can't
 * read why a WebSocket was refused before it opened, so every refusal opens the socket first and
 * says why this way (AGENTS.md, Errors the app can read).
 *
 * These values are frozen: an app installed long ago must still read the refusals of a newer
 * backend (a version it no longer speaks, a full room). A new reason gets a new code and a new
 * close code; no value here ever changes or is reused. A reader that meets a code it doesn't know
 * treats it as {@link UNKNOWN_ROOM_ERROR}.
 * @module
 */

import * as v from 'valibot';

/** Every reason, with its close code. Frozen: see above. */
export const ROOM_ERROR_CLOSE_CODES = {
	/** No room has this code: it was never created, or it has ended. */
	roomNotFound: 4000,
	/** The room holds its most participants already. */
	roomFull: 4001,
	/** The participant speaks another version of the protocol: the app must be updated. */
	versionMismatch: 4002,
	/** This network opened too many room sockets lately. */
	rateLimited: 4003,
	/** The backend's free allowances for the day are spent (rooms work again at midnight UTC). */
	capacityExhausted: 4004,
	/** The room ended: nobody was in it for a while, or it reached its longest life. */
	roomEnded: 4005,
	/** The rejoin token doesn't match a participant of this room: join as a new participant. */
	rejoinRefused: 4006,
	/** The socket kept sending messages that aren't valid. */
	invalidMessages: 4007,
	/** The socket sent messages faster than the room allows. */
	tooManyMessages: 4008,
	/** The socket never joined in time. */
	joinTimeout: 4009,
	/** No keep-alive arrived for too long: the participant left the room. */
	presenceTimeout: 4010,
	/** The same participant joined again on another socket, which replaces this one. */
	replaced: 4011,
	/** Something failed on the backend's side: try again later. */
	unavailable: 4012
} as const;

/** A reason the room refuses or closes a socket. */
export type RoomErrorCode = keyof typeof ROOM_ERROR_CLOSE_CODES;

/** A code a newer backend may send that this version doesn't know. */
export const UNKNOWN_ROOM_ERROR = 'unknown';

/** Every known code. */
export const ROOM_ERROR_CODES = Object.keys(ROOM_ERROR_CLOSE_CODES).filter(isRoomErrorCode);

/** Whether `value` is a code this version knows. */
export function isRoomErrorCode(value: string): value is RoomErrorCode {
	return Object.hasOwn(ROOM_ERROR_CLOSE_CODES, value);
}

/** The code `value` names, or {@link UNKNOWN_ROOM_ERROR} for any code this version doesn't know. */
export function readRoomErrorCode(value: string): RoomErrorCode | typeof UNKNOWN_ROOM_ERROR {
	return isRoomErrorCode(value) ? value : UNKNOWN_ROOM_ERROR;
}

/**
 * The `error` message as every version reads it: a `code` string (any, so a newer backend's
 * codes still parse) and nothing else required.
 */
export const roomErrorMessageSchema = v.object({
	type: v.literal('error'),
	code: v.pipe(v.string(), v.maxLength(64))
});
