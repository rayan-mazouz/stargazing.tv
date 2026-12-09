/**
 * What a room keeps, and its schemas: its life, its state, the participants it has known (for
 * rejoining) in its storage; and on each socket, in its attachment (which survives hibernation),
 * who joined on it and their status. Everything read back is validated, as any input is. The
 * room stores nothing else, and deletes it all when it ends.
 * @module
 */

import {
	displayNameSchema,
	participantIdSchema,
	providerNameSchema,
	rejoinTokenSchema,
	revisedStateSchema
} from '@stargazing/room-protocol';
import * as v from 'valibot';

/** The storage key of the room's life (`RoomLife`). */
export const LIFE_KEY = 'life';

/** The storage key of the room's state (`RevisedState`). */
export const STATE_KEY = 'state';

/** The prefix of each known participant's key. */
export const PARTICIPANT_PREFIX = 'participant:';

/** The most participants a room remembers for rejoining; the oldest gone ones are forgotten. */
export const MAX_KNOWN_PARTICIPANTS = 32;

const timeSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(0));

/** Validates the room's life. */
export const roomLifeSchema = v.strictObject({
	createdAt: timeSchema,
	endsAt: timeSchema,
	lastConnectedAt: timeSchema,
	occupied: v.boolean()
});

/** Validates the room's state. */
export const storedStateSchema = revisedStateSchema;

/** Validates a participant the room knows. */
export const knownParticipantSchema = v.strictObject({
	displayName: displayNameSchema,
	token: rejoinTokenSchema,
	joinedAt: timeSchema
});

/** A participant the room knows: its name, its rejoin token, when it last joined. */
export type KnownParticipant = v.InferOutput<typeof knownParticipantSchema>;

/** Validates a socket's attachment. */
export const socketAttachmentSchema = v.strictObject({
	connectedAt: timeSchema,
	/** When its participant joined, which orders the participants. */
	joinedAt: v.optional(timeSchema),
	/** Who joined on this socket, once they did. */
	participant: v.optional(
		v.strictObject({
			id: participantIdSchema,
			displayName: displayNameSchema,
			buffering: v.boolean(),
			provider: v.optional(providerNameSchema)
		})
	),
	invalidMessages: v.pipe(v.number(), v.safeInteger(), v.minValue(0))
});

/** What a socket keeps across hibernation. */
export type SocketAttachment = v.InferOutput<typeof socketAttachmentSchema>;

/** The storage key of participant `id`. */
export function participantKey(id: string): string {
	return `${PARTICIPANT_PREFIX}${id}`;
}
