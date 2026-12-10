/**
 * The Worker's routes (AGENTS.md, The backend), all under the protocol's version prefix:
 * `POST /v0/rooms` and `GET /v0/rooms/{code}/socket`. Every request must come from one of the
 * apps' origins; every response carries `Cache-Control: no-store` and, for those origins, the
 * CORS headers (errors included). A path a later version adds or drops is still answered here
 * with a readable error, so an older app always learns why (the socket route of each version is
 * kept to refuse it).
 * @module
 */

import { ROOMS_PATH } from '@stargazing/room-protocol';
import { readConfiguration, type Configuration } from '../configuration.ts';
import { logError } from '../log.ts';
import { createRoom } from '../rooms/create-room.ts';
import { openRoomSocket } from '../rooms/open-socket.ts';
import { corsHeaders, preflightHeaders } from './cors.ts';
import { errorResponse } from './error-response.ts';
import type { BackendEnvironment } from '../environment.ts';

/** The socket route, with the room code as its one segment. */
const SOCKET_PATH = new RegExp(`^${ROOMS_PATH}/([^/]+)/socket$`, 'u');

/** Answers any request to the Worker. */
export async function handleRequest(
	request: Request,
	environment: BackendEnvironment
): Promise<Response> {
	let configuration: Configuration;
	try {
		configuration = readConfiguration(environment);
	} catch (error) {
		logError('reading the configuration', error);
		return errorResponse('internalError');
	}
	const origin = request.headers.get('Origin');
	const cors = corsHeaders(origin, configuration.allowedOrigins);
	const allowedOrigin =
		origin !== null && configuration.allowedOrigins.has(origin) ? origin : undefined;
	try {
		return await route(request, environment, configuration, cors, allowedOrigin);
	} catch (error) {
		logError('answering a request', error);
		return errorResponse('internalError', cors);
	}
}

async function route(
	request: Request,
	environment: BackendEnvironment,
	configuration: Configuration,
	cors: Headers,
	allowedOrigin: string | undefined
): Promise<Response> {
	const { pathname } = new URL(request.url);
	if (pathname === ROOMS_PATH) {
		if (request.method === 'OPTIONS') {
			if (allowedOrigin === undefined) return errorResponse('originNotAllowed', cors);
			return new Response(null, {
				status: 204,
				headers: preflightHeaders(allowedOrigin, ['POST'])
			});
		}
		if (request.method !== 'POST') return methodNotAllowed(cors, 'POST, OPTIONS');
		if (allowedOrigin === undefined) return errorResponse('originNotAllowed', cors);
		return createRoom(request, environment, configuration, cors);
	}
	const socket = SOCKET_PATH.exec(pathname);
	if (socket !== null) {
		if (request.method !== 'GET') return methodNotAllowed(cors, 'GET');
		if (allowedOrigin === undefined) return errorResponse('originNotAllowed', cors);
		if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
			return errorResponse('invalidRequest', cors);
		}
		return openRoomSocket(request, environment, socket[1] ?? '');
	}
	return errorResponse('notFound', cors);
}

function methodNotAllowed(cors: Headers, allow: string): Response {
	const headers = new Headers(cors);
	headers.set('Allow', allow);
	return errorResponse('methodNotAllowed', headers);
}
