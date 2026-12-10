/**
 * `GET /v0/rooms/{code}/socket`: a room's WebSocket, routed to its Durable Object. Refusals
 * before the room (too many sockets from this network, a code that can't be a room's, the day's
 * capacity spent) open the socket and say why, as the room does (AGENTS.md, Errors the app can
 * read).
 * @module
 */

import { roomCodeSchema } from '@stargazing/room-protocol';
import * as v from 'valibot';
import { logError } from '../log.ts';
import { withinNetworkLimit } from '../rate-limits/network-limit.ts';
import { isCapacityExhausted } from './capacity.ts';
import { refusedSocket } from './refuse-socket.ts';
import type { BackendEnvironment } from '../environment.ts';

/** Opens the socket of the room `code` (the path's segment, not yet validated). */
export async function openRoomSocket(
	request: Request,
	environment: BackendEnvironment,
	code: string
): Promise<Response> {
	if (!(await withinNetworkLimit(environment.ROOM_SOCKET_LIMIT, request))) {
		return refusedSocket('rateLimited');
	}
	const roomCode = v.safeParse(roomCodeSchema, code);
	if (!roomCode.success) return refusedSocket('roomNotFound');
	try {
		return await environment.ROOMS.get(environment.ROOMS.idFromName(roomCode.output)).fetch(
			request
		);
	} catch (error) {
		if (isCapacityExhausted(error)) return refusedSocket('capacityExhausted');
		logError('opening a room socket', error);
		return refusedSocket('unavailable');
	}
}
