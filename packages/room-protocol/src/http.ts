/**
 * The backend's HTTP routes as the app and the backend both know them: their paths, the reply
 * to creating a room, and the error body every refused request carries,
 * `{ "error": { "code", "message" } }`, with a stable code per case. Like the room's error
 * codes, these codes are frozen: a new case gets a new code, and no code ever changes meaning.
 * @module
 */

import * as v from 'valibot';
import { roomCodeSchema, type RoomCode } from './room-code.ts';
import { ROUTE_PREFIX } from './version.ts';

/** `POST`: creates a room. */
export const ROOMS_PATH = `${ROUTE_PREFIX}/rooms`;

/** The path of the room `code`'s socket (`GET`, a WebSocket upgrade). */
export function roomSocketPath(code: RoomCode): string {
	return `${ROOMS_PATH}/${code}/socket`;
}

/** Validates the reply to creating a room. */
export const createdRoomSchema = v.strictObject({ code: roomCodeSchema });

/** The reply to creating a room. */
export type CreatedRoom = v.InferOutput<typeof createdRoomSchema>;

/** Every HTTP error code, with its status. Frozen: see above. */
export const HTTP_ERROR_STATUSES = {
	/** No such route. */
	notFound: 404,
	/** The route exists, not with this method. */
	methodNotAllowed: 405,
	/** The request didn't come from one of the apps. */
	originNotAllowed: 403,
	/** The body isn't JSON. */
	unsupportedMediaType: 415,
	/** The body is over the route's limit. */
	payloadTooLarge: 413,
	/** The body isn't what the route takes. */
	invalidRequest: 400,
	/** This network made too many requests lately: `Retry-After` says when to try again. */
	rateLimited: 429,
	/** Room creation is switched off (the kill switch). */
	roomCreationDisabled: 503,
	/** The free allowances for the day are spent: rooms work again at midnight UTC. */
	capacityExhausted: 503,
	/** No free room code was found in a few draws. */
	noFreeCode: 503,
	/** Something failed on the backend's side. */
	internalError: 500
} as const;

/** A reason the backend refuses a request. */
export type HttpErrorCode = keyof typeof HTTP_ERROR_STATUSES;

/** Whether `value` is a code this version knows. */
export function isHttpErrorCode(value: string): value is HttpErrorCode {
	return Object.hasOwn(HTTP_ERROR_STATUSES, value);
}

/** Validates an error body, whatever its code (a newer backend may send codes we don't know). */
export const httpErrorBodySchema = v.object({
	error: v.object({
		code: v.pipe(v.string(), v.maxLength(64)),
		message: v.pipe(v.string(), v.maxLength(1024))
	})
});

/** An error body as the backend writes it. */
export interface HttpErrorBody {
	readonly error: { readonly code: HttpErrorCode; readonly message: string };
}
