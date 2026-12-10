/**
 * A room's life (AGENTS.md, Presence): its one alarm runs every minute from its creation to its
 * end. It frees the place of a participant whose keep-alives stopped, closes sockets that never
 * joined, ends a room nobody has been in for a minute (a room whose creator never connected
 * included), and ends every room after 24 hours. Pure, so every rule is tested without waiting.
 * @module
 */

import { PRESENCE_TIMEOUT_MS } from '@stargazing/room-protocol';

/** How often the room's alarm runs. */
export const ALARM_INTERVAL_MS = 60_000;

/** The longest a room lives. */
export const ROOM_LIFETIME_MS = 24 * 60 * 60 * 1000;

/** How long a room lives with nobody in it. */
export const EMPTY_ROOM_TIMEOUT_MS = 60_000;

/** How long a socket may stay open without joining. */
export const JOIN_TIMEOUT_MS = 30_000;

/** What the room keeps about its own life. */
export interface RoomLife {
	readonly createdAt: number;
	readonly endsAt: number;
	/** The last time a participant was connected: when the last one left, or the creation. */
	readonly lastConnectedAt: number;
	/** Whether a participant was connected when this was last written. */
	readonly occupied: boolean;
}

/** The life of a room created at `now`. */
export function newRoomLife(now: number): RoomLife {
	return { createdAt: now, endsAt: now + ROOM_LIFETIME_MS, lastConnectedAt: now, occupied: false };
}

/** A socket as the presence check sees it. */
export interface SocketPresence {
	readonly connectedAt: number;
	readonly joined: boolean;
	/** The last keep-alive the auto-response answered, if any. */
	readonly lastKeepAliveAt: number | undefined;
}

/** Why the presence check closes a socket at `now`, if it does. */
export function socketExpiry(
	socket: SocketPresence,
	now: number
): 'joinTimeout' | 'presenceTimeout' | undefined {
	if (!socket.joined) return now - socket.connectedAt > JOIN_TIMEOUT_MS ? 'joinTimeout' : undefined;
	const lastSeen = Math.max(socket.connectedAt, socket.lastKeepAliveAt ?? 0);
	return now - lastSeen > PRESENCE_TIMEOUT_MS ? 'presenceTimeout' : undefined;
}

/**
 * Whether the room is over at `now`, with `connected` participants: past its longest life, or
 * nobody in it for `EMPTY_ROOM_TIMEOUT_MS`. Any wake of the room ends it then, not only its alarm.
 */
export function roomIsOver(life: RoomLife, connected: number, now: number): boolean {
	if (now >= life.endsAt) return true;
	return connected === 0 && !life.occupied && now - life.lastConnectedAt >= EMPTY_ROOM_TIMEOUT_MS;
}

/**
 * What the alarm does with the room's life at `now`, with `joined` participants and `joining`
 * sockets that haven't joined yet (nor timed out): end it, or keep it with the life to store
 * (changed only when no participant is connected any more, which happens without a close event
 * when the runtime restarts), or keep it as it is. A joining socket keeps the room from ending
 * empty, as on the message path, so a join about to arrive still finds the room.
 */
export function lifeAtAlarm(
	life: RoomLife,
	{ joined, joining }: { readonly joined: number; readonly joining: number },
	now: number
): { readonly end: true } | { readonly end: false; readonly life: RoomLife | undefined } {
	if (roomIsOver(life, joined + joining, now)) return { end: true };
	if (joined > 0 || !life.occupied) return { end: false, life: undefined };
	return { end: false, life: { ...life, occupied: false, lastConnectedAt: now } };
}
