/**
 * Who joined and who left between two lists of a room's participants, this participant aside:
 * the notices the others see ("Alex joined").
 * @module
 */

import type { ParticipantId, RoomParticipant } from '@stargazing/room-protocol';

/** The names of those who joined and those who left. */
export interface Arrivals {
	readonly joined: readonly string[];
	readonly left: readonly string[];
}

/** Who joined and left from `before` to `after`, `self` aside. */
export function roomArrivals(
	before: readonly RoomParticipant[],
	after: readonly RoomParticipant[],
	self: ParticipantId | undefined
): Arrivals {
	const others = (list: readonly RoomParticipant[]): readonly RoomParticipant[] =>
		list.filter((participant) => participant.id !== self);
	const beforeIds = new Set(before.map((participant) => participant.id));
	const afterIds = new Set(after.map((participant) => participant.id));
	return {
		joined: others(after)
			.filter((participant) => !beforeIds.has(participant.id))
			.map((participant) => participant.displayName),
		left: others(before)
			.filter((participant) => !afterIds.has(participant.id))
			.map((participant) => participant.displayName)
	};
}

/** The invite link of the room `code`: the website's invite page, which opens the app. */
export function inviteLink(websiteOrigin: string, code: string): string {
	return new URL(`/together/${code}`, websiteOrigin).href;
}
