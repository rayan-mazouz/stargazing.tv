/**
 * The room socket's messages (AGENTS.md, Protocol over the room socket). Every message is JSON,
 * `{ type, ... }`, at most 16 KiB (`MAX_MESSAGE_BYTES`), validated by its schema on arrival on
 * either side; the keep-alive (`keep-alive.ts`) is outside the protocol and never reaches these
 * readers.
 *
 * Participant to room: `join`, `request`, `clockSample`, `status`, `leave`.
 * Room to participants: `welcome`, `state`, `participants`, `clockReply`, `error`.
 * @module
 */

import * as v from 'valibot';
import { displayNameSchema } from './display-name.ts';
import { KEEP_ALIVE_MESSAGE, KEEP_ALIVE_REPLY } from './keep-alive.ts';
import { isWithinMessageLimit, MAX_PARTICIPANTS } from './limits.ts';
import { readRoomErrorCode, roomErrorMessageSchema, type RoomErrorCode } from './room-errors.ts';
import {
	positionSchema,
	providerNameSchema,
	roomMediaSchema,
	roomSpeedSchema,
	roomStateSchema,
	roomTimeSchema
} from './room-state.ts';
import { ROOM_PROTOCOL_VERSION } from './version.ts';

/** Validates a participant id: a UUID the room draws when a participant first joins. */
export const participantIdSchema = v.pipe(v.string(), v.uuid(), v.brand('ParticipantId'));

/** A participant's id within its room. */
export type ParticipantId = v.InferOutput<typeof participantIdSchema>;

/** Validates a rejoin token: 32 random bytes in base64url, without padding. */
export const rejoinTokenSchema = v.pipe(
	v.string(),
	v.regex(/^[A-Za-z0-9_-]{43}$/, 'expected 32 bytes in base64url'),
	v.brand('RejoinToken')
);

/** The secret that lets a participant come back after a drop as the same participant. */
export type RejoinToken = v.InferOutput<typeof rejoinTokenSchema>;

/** Validates a clock sample's id, which pairs it with its reply. */
const sampleIdSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(0));

/**
 * Validates a request's number: the participant numbers its requests, increasing on each socket,
 * and the room echoes the number in the state the request made. Since the room applies one
 * socket's requests in order, a state answering request `n` tells the participant that every
 * earlier request of its own was processed (applied, or changing nothing).
 */
export const requestNumberSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(0));

/**
 * Validates a change a participant asks for:
 * - `play` from where the room is paused (it carries no position);
 * - `pause` at the requester's position;
 * - `seek` to a position, playing or paused as the room was;
 * - `speed`, from where playback stands;
 * - `provider`, the provider everyone plays, from where playback stands;
 * - `firstProvider`, the provider the first stream of `media` started on: applied only while the
 *   room plays `media` and has no provider yet, so the first to start sets it and nobody's later
 *   start changes it;
 * - `media`, another movie or episode, from `position` (the start by default), playing unless
 *   `playing` is false, on `provider` when given.
 */
export const roomChangeSchema = v.variant('kind', [
	v.strictObject({ kind: v.literal('play') }),
	v.strictObject({ kind: v.literal('pause'), position: positionSchema }),
	v.strictObject({ kind: v.literal('seek'), position: positionSchema }),
	v.strictObject({ kind: v.literal('speed'), speed: roomSpeedSchema }),
	v.strictObject({ kind: v.literal('provider'), provider: providerNameSchema }),
	v.strictObject({
		kind: v.literal('firstProvider'),
		media: roomMediaSchema,
		provider: providerNameSchema
	}),
	v.strictObject({
		kind: v.literal('media'),
		media: roomMediaSchema,
		position: v.optional(positionSchema),
		playing: v.optional(v.boolean()),
		provider: v.optional(providerNameSchema)
	})
]);

/** A change a participant asks for. */
export type RoomChange = v.InferOutput<typeof roomChangeSchema>;

/** Every kind of change. */
export const ROOM_CHANGE_KINDS = [
	'play',
	'pause',
	'seek',
	'speed',
	'provider',
	'firstProvider',
	'media'
] as const satisfies readonly RoomChange['kind'][];

/** What kind of change made a state: the notice others see ("Alex paused"). */
export type RoomChangeKind = (typeof ROOM_CHANGE_KINDS)[number];

/** Validates a message from a participant, once its version is known to be ours. */
export const participantMessageSchema = v.variant('type', [
	v.strictObject({
		type: v.literal('join'),
		version: v.literal(ROOM_PROTOCOL_VERSION),
		displayName: displayNameSchema,
		/** To come back after a drop as the same participant. */
		rejoin: v.optional(
			v.strictObject({ participantId: participantIdSchema, token: rejoinTokenSchema })
		)
	}),
	v.strictObject({
		type: v.literal('request'),
		requestNumber: requestNumberSchema,
		change: roomChangeSchema
	}),
	v.strictObject({ type: v.literal('clockSample'), id: sampleIdSchema }),
	v.strictObject({
		type: v.literal('status'),
		buffering: v.boolean(),
		provider: v.optional(providerNameSchema)
	}),
	v.strictObject({ type: v.literal('leave') })
]);

/** A message from a participant to the room. */
export type ParticipantMessage = v.InferOutput<typeof participantMessageSchema>;

/** Validates a participant as the room lists it. */
const participantSchema = v.strictObject({
	id: participantIdSchema,
	displayName: displayNameSchema,
	buffering: v.boolean(),
	provider: v.optional(providerNameSchema)
});

/** A participant, as the room lists it. */
export type RoomParticipant = v.InferOutput<typeof participantSchema>;

/** Validates the participants, at most {@link MAX_PARTICIPANTS}. */
const participantsSchema = v.pipe(v.array(participantSchema), v.maxLength(MAX_PARTICIPANTS));

/** Increases with every new state; a participant applies only states newer than its own. */
const revisionSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(0));

/**
 * Validates a room state as messages carry it, with its revision: either the room's first state,
 * which no request made, or a state a request made, with all of what made it. A state carrying
 * only part of it is refused.
 */
export const revisedStateSchema = v.union([
	v.strictObject({ revision: revisionSchema, state: roomStateSchema }),
	v.strictObject({
		revision: revisionSchema,
		/** The participant whose request made it. */
		changedBy: participantIdSchema,
		/** The kind of that request. */
		change: v.picklist(ROOM_CHANGE_KINDS),
		/** The number of that request, as its participant sent it. */
		requestNumber: requestNumberSchema,
		state: roomStateSchema
	})
]);

/** A room state with its revision, and what made it unless it is the room's first. */
export type RevisedState = v.InferOutput<typeof revisedStateSchema>;

/** Validates a message from the room, except `error` (see {@link readRoomMessage}). */
const roomMessageSchema = v.variant('type', [
	v.strictObject({
		type: v.literal('welcome'),
		participantId: participantIdSchema,
		rejoinToken: rejoinTokenSchema,
		revised: revisedStateSchema,
		participants: participantsSchema
	}),
	v.strictObject({ type: v.literal('state'), revised: revisedStateSchema }),
	v.strictObject({ type: v.literal('participants'), participants: participantsSchema }),
	v.strictObject({ type: v.literal('clockReply'), id: sampleIdSchema, roomTime: roomTimeSchema })
]);

/** A message from the room to a participant. */
export type RoomMessage = v.InferOutput<typeof roomMessageSchema> | RoomErrorMessage;

/** The `error` message, with the codes this version knows. */
export interface RoomErrorMessage {
	readonly type: 'error';
	readonly code: RoomErrorCode | 'unknown';
}

/**
 * What a text frame turned out to be: a valid message, the keep-alive (or its reply), a `join`
 * of another protocol version (participant side only), or nothing valid.
 */
export type ReadResult<Message> =
	| { readonly kind: 'message'; readonly message: Message }
	| { readonly kind: 'keepAlive' }
	| { readonly kind: 'versionMismatch'; readonly version: number }
	| { readonly kind: 'invalid' };

const INVALID = { kind: 'invalid' } as const;
const KEEP_ALIVE = { kind: 'keepAlive' } as const;

/** `text` parsed as JSON, after the size check; `undefined` when it isn't JSON or is too large. */
function parseJson(text: string): unknown {
	if (!isWithinMessageLimit(text)) return undefined;
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}

/** Reads every `join`'s version, whatever else a newer version's `join` holds. */
const joinVersionSchema = v.looseObject({
	type: v.literal('join'),
	version: v.pipe(v.number(), v.safeInteger())
});

/**
 * Reads a text frame a participant sent. The keep-alive is told apart before anything else;
 * a `join` of another version is told apart from an invalid message, so the room can say the
 * app needs an update.
 */
export function readParticipantMessage(text: string): ReadResult<ParticipantMessage> {
	if (text === KEEP_ALIVE_MESSAGE) return KEEP_ALIVE;
	const value = parseJson(text);
	if (value === undefined) return INVALID;
	const join = v.safeParse(joinVersionSchema, value);
	if (join.success && join.output.version !== ROOM_PROTOCOL_VERSION) {
		return { kind: 'versionMismatch', version: join.output.version };
	}
	const result = v.safeParse(participantMessageSchema, value);
	return result.success ? { kind: 'message', message: result.output } : INVALID;
}

/**
 * Reads a text frame the room sent. An `error` is read whatever its code, so a newer backend's
 * refusals still close the room with a message ({@link readRoomErrorCode}).
 */
export function readRoomMessage(text: string): ReadResult<RoomMessage> {
	if (text === KEEP_ALIVE_REPLY) return KEEP_ALIVE;
	const value = parseJson(text);
	if (value === undefined) return INVALID;
	const error = v.safeParse(roomErrorMessageSchema, value);
	if (error.success) {
		return {
			kind: 'message',
			message: { type: 'error', code: readRoomErrorCode(error.output.code) }
		};
	}
	const result = v.safeParse(roomMessageSchema, value);
	return result.success ? { kind: 'message', message: result.output } : INVALID;
}

/** A message as sent on the socket: JSON, within 16 KiB (`MAX_MESSAGE_BYTES`) by construction. */
export function encodeMessage(message: ParticipantMessage | RoomMessage): string {
	return JSON.stringify(message);
}
