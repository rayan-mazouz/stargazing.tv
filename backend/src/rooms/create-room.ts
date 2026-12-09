/**
 * `POST /v0/rooms`: creates a room (AGENTS.md, Overview). Refused when room creation is switched
 * off (the kill switch), when the network created too many rooms lately, or when the day's
 * capacity is spent. The body is an empty JSON object, read under a small limit. A drawn code
 * already in use is drawn again, a few times at most.
 * @module
 */

import type { CreatedRoom } from '@stargazing/room-protocol';
import * as v from 'valibot';
import type { Configuration } from '../configuration.ts';
import { errorResponse } from '../http/error-response.ts';
import { readJsonBody } from '../http/json-body.ts';
import { logError } from '../log.ts';
import { withinNetworkLimit } from '../rate-limits/network-limit.ts';
import { isCapacityExhausted } from './capacity.ts';
import { drawRoomCode } from './room-code-draw.ts';
import type { BackendEnvironment } from '../environment.ts';

/** The largest body the route reads: an empty object needs two bytes. */
export const CREATE_ROOM_MAX_BODY_BYTES = 1024;

/** How many codes are drawn before giving up: with a trillion codes, one is almost always free. */
const MAX_CODE_DRAWS = 5;

/** How long a rate-limited network waits: the binding's period. */
const RATE_LIMIT_RETRY_SECONDS = 60;

const bodySchema = v.strictObject({});

/** Answers a request to create a room, with `cors` on every response. */
export async function createRoom(
	request: Request,
	environment: BackendEnvironment,
	configuration: Configuration,
	cors: Headers
): Promise<Response> {
	if (!configuration.roomCreation) return errorResponse('roomCreationDisabled', cors);
	const body = await readJsonBody(request, CREATE_ROOM_MAX_BODY_BYTES);
	if (!body.ok) return errorResponse(body.code, cors);
	// Valibot's objects take arrays too: an empty array would pass as an empty object.
	if (Array.isArray(body.value) || !v.is(bodySchema, body.value)) {
		return errorResponse('invalidRequest', cors);
	}
	if (!(await withinNetworkLimit(environment.ROOM_CREATION_LIMIT, request))) {
		const headers = new Headers(cors);
		headers.set('Retry-After', String(RATE_LIMIT_RETRY_SECONDS));
		return errorResponse('rateLimited', headers);
	}
	try {
		for (let draw = 0; draw < MAX_CODE_DRAWS; draw++) {
			const code = drawRoomCode();
			const room = environment.ROOMS.get(environment.ROOMS.idFromName(code));
			if (!(await room.create())) continue;
			const created: CreatedRoom = { code };
			const response = Response.json(created, { status: 201, headers: cors });
			response.headers.set('Cache-Control', 'no-store');
			return response;
		}
		return errorResponse('noFreeCode', cors);
	} catch (error) {
		if (isCapacityExhausted(error)) return errorResponse('capacityExhausted', cors);
		logError('creating a room', error);
		return errorResponse('internalError', cors);
	}
}
