/**
 * Tests of the Worker's routes: room creation and what it refuses (origins, bodies, methods, the
 * kill switch, the per-network limit, the day's capacity, no free code), CORS and its preflight,
 * `Cache-Control`, unknown routes, and the socket route's refusals before a room is reached.
 * @module
 */

import { HTTP_ERROR_STATUSES, ROOMS_PATH, type HttpErrorCode } from '@stargazing/room-protocol';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import type { BackendEnvironment } from '../src/environment.ts';
import { handleRequest } from '../src/http/routes.ts';
import {
	APP_ORIGIN,
	backendRequest,
	countingLimit,
	createRoom,
	RoomSocket,
	type BackendRequestInit
} from './backend-client.ts';

const JSON_HEADERS = { Origin: APP_ORIGIN, 'Content-Type': 'application/json' };

/** Any text, any room code: Vitest's matchers, typed as what they match. */
const anyText: unknown = expect.any(String);
const anyRoomCode: unknown = expect.stringMatching(/^[0-9A-HJKMNP-TV-Z]{8}$/u);

/** Checks `response` refuses with `code`, its status, and the error body. */
async function expectError(response: Response, code: HttpErrorCode): Promise<void> {
	expect(response.status).toBe(HTTP_ERROR_STATUSES[code]);
	expect(response.headers.get('Cache-Control')).toBe('no-store');
	const body: unknown = await response.json();
	expect(body).toEqual({ error: { code, message: anyText } });
}

/** The error every call to a Durable Object throws once the day's free allowance is spent. */
const SPENT = new Error('Exceeded allowed volume of requests in Durable Objects free tier.');

/** The Worker's environment with every call to a room failing with `error`. */
function roomsFailingWith(error: Error): BackendEnvironment {
	return {
		...env,
		ROOMS: {
			idFromName: (name: string) => env.ROOMS.idFromName(name),
			get: () => ({
				create: () => Promise.reject(error),
				fetch: () => Promise.reject(error)
			})
		}
	};
}

/** A POST creating a room from `address`, with `init` over the usual. */
function postRoom(address: string, init: BackendRequestInit = {}): Promise<Response> {
	return backendRequest(ROOMS_PATH, {
		method: 'POST',
		address,
		headers: JSON_HEADERS,
		body: '{}',
		...init
	});
}

describe('POST /v0/rooms', () => {
	it('creates a room, with CORS for the app and no caching', async () => {
		const response = await postRoom('10.0.0.1');
		expect(response.status).toBe(201);
		expect(response.headers.get('Access-Control-Allow-Origin')).toBe(APP_ORIGIN);
		expect(response.headers.get('Vary')).toBe('Origin');
		expect(response.headers.get('Cache-Control')).toBe('no-store');
		const body: unknown = await response.json();
		expect(body).toEqual({ code: anyRoomCode });
	});

	it("accepts the Android app's origin", async () => {
		const response = await postRoom('10.0.0.2', {
			headers: { ...JSON_HEADERS, Origin: 'https://localhost' }
		});
		expect(response.status).toBe(201);
		expect(response.headers.get('Access-Control-Allow-Origin')).toBe('https://localhost');
	});

	it('refuses other origins, and requests without one, without CORS headers', async () => {
		for (const headers of [
			{ ...JSON_HEADERS, Origin: 'https://example.com' },
			{ 'Content-Type': 'application/json' }
		]) {
			const response = await postRoom('10.0.0.3', { headers });
			expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
			await expectError(response, 'originNotAllowed');
		}
	});

	it("refuses a body that isn't declared as JSON", async () => {
		const response = await postRoom('10.0.0.4', {
			headers: { ...JSON_HEADERS, 'Content-Type': 'text/plain' }
		});
		await expectError(response, 'unsupportedMediaType');
	});

	it('refuses a body over its limit, declared or streamed, before parsing it', async () => {
		await expectError(
			await postRoom('10.0.0.5', { body: `{"padding":"${'x'.repeat(2000)}"}` }),
			'payloadTooLarge'
		);
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new TextEncoder().encode('{'.padEnd(1500, ' ')));
				controller.close();
			}
		});
		await expectError(await postRoom('10.0.0.5', { body: stream }), 'payloadTooLarge');
	});

	it("refuses a body that isn't an empty object", async () => {
		await expectError(await postRoom('10.0.0.6', { body: '{' }), 'invalidRequest');
		await expectError(
			await postRoom('10.0.0.6', { body: '{"code":"7KQ2M9XD"}' }),
			'invalidRequest'
		);
		await expectError(await postRoom('10.0.0.6', { body: '[]' }), 'invalidRequest');
	});

	it('limits each network', async () => {
		const environment = { ...env, ROOM_CREATION_LIMIT: countingLimit(5) };
		for (let index = 0; index < 5; index++) {
			expect((await postRoom('10.0.1.1', { environment })).status).toBe(201);
		}
		const refused = await postRoom('10.0.1.1', { environment });
		expect(refused.headers.get('Access-Control-Allow-Origin')).toBe(APP_ORIGIN);
		await expectError(refused, 'rateLimited');
		expect((await postRoom('10.0.1.2', { environment })).status).toBe(201);
	});

	it('counts an IPv6 network by its /56 prefix', async () => {
		const environment = { ...env, ROOM_CREATION_LIMIT: countingLimit(5) };
		for (let index = 0; index < 5; index++) {
			const address = `2001:db8:1:${String(index + 1)}::1`;
			expect((await postRoom(address, { environment })).status).toBe(201);
		}
		await expectError(await postRoom('2001:db8:1:ff::1', { environment }), 'rateLimited');
		expect((await postRoom('2001:db8:1:100::1', { environment })).status).toBe(201);
	});

	it('refuses to create rooms while the kill switch is off, and keeps open rooms working', async () => {
		const code = await createRoom('10.0.0.7');
		const switchedOff = { ...env, ROOM_CREATION: 'off' };
		const request = new Request(`https://api.test${ROOMS_PATH}`, {
			method: 'POST',
			headers: JSON_HEADERS,
			body: '{}'
		});
		await expectError(await handleRequest(request, switchedOff), 'roomCreationDisabled');
		const socket = new Request(`https://api.test${ROOMS_PATH}/${code}/socket`, {
			headers: { Origin: APP_ORIGIN, Upgrade: 'websocket' }
		});
		const response = await handleRequest(socket, switchedOff);
		expect(response.status).toBe(101);
		response.webSocket?.accept();
		response.webSocket?.close();
	});

	it("answers capacityExhausted once the day's Durable Objects allowance is spent", async () => {
		const exhausted = roomsFailingWith(SPENT);
		const request = new Request(`https://api.test${ROOMS_PATH}`, {
			method: 'POST',
			headers: JSON_HEADERS,
			body: '{}'
		});
		await expectError(await handleRequest(request, exhausted), 'capacityExhausted');
	});
});

describe('OPTIONS /v0/rooms', () => {
	it("answers the apps' preflight with the route's method and Content-Type only", async () => {
		const response = await backendRequest(ROOMS_PATH, {
			method: 'OPTIONS',
			headers: {
				Origin: APP_ORIGIN,
				'Access-Control-Request-Method': 'POST',
				'Access-Control-Request-Headers': 'content-type'
			}
		});
		expect(response.status).toBe(204);
		expect(Object.fromEntries(response.headers)).toMatchObject({
			'access-control-allow-origin': APP_ORIGIN,
			'access-control-allow-methods': 'POST',
			'access-control-allow-headers': 'Content-Type',
			'access-control-max-age': '7200',
			'cache-control': 'no-store',
			vary: 'Origin'
		});
	});

	it("refuses other origins' preflight", async () => {
		const response = await backendRequest(ROOMS_PATH, {
			method: 'OPTIONS',
			headers: { Origin: 'https://example.com', 'Access-Control-Request-Method': 'POST' }
		});
		expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
		await expectError(response, 'originNotAllowed');
	});
});

describe('other routes', () => {
	it('refuses other methods on the routes, naming the allowed ones', async () => {
		const rooms = await backendRequest(ROOMS_PATH, { headers: { Origin: APP_ORIGIN } });
		expect(rooms.headers.get('Allow')).toBe('POST, OPTIONS');
		expect(rooms.headers.get('Access-Control-Allow-Origin')).toBe(APP_ORIGIN);
		await expectError(rooms, 'methodNotAllowed');
		const socket = await backendRequest(`${ROOMS_PATH}/7KQ2M9XD/socket`, {
			method: 'POST',
			headers: { Origin: APP_ORIGIN }
		});
		expect(socket.headers.get('Allow')).toBe('GET');
		await expectError(socket, 'methodNotAllowed');
	});

	it('answers unknown routes, other versions included, with notFound', async () => {
		for (const path of ['/', '/v1/rooms', '/v0/rooms/7KQ2M9XD', '/v0/rooms/7KQ2M9XD/socket/more']) {
			await expectError(
				await backendRequest(path, { headers: { Origin: APP_ORIGIN } }),
				'notFound'
			);
		}
	});
});

describe('GET /v0/rooms/{code}/socket', () => {
	it("refuses a request that isn't a WebSocket upgrade", async () => {
		const response = await backendRequest(`${ROOMS_PATH}/7KQ2M9XD/socket`, {
			headers: { Origin: APP_ORIGIN }
		});
		await expectError(response, 'invalidRequest');
	});

	it('refuses an upgrade from another origin', async () => {
		const response = await backendRequest(`${ROOMS_PATH}/7KQ2M9XD/socket`, {
			headers: { Origin: 'https://example.com', Upgrade: 'websocket' }
		});
		await expectError(response, 'originNotAllowed');
	});

	it("refuses a code that can't be a room's through the socket", async () => {
		for (const code of ['7kq2-m9xd', 'TOOSHORT1', 'UUUUUUUU']) {
			const socket = await RoomSocket.open(code, '10.0.2.1');
			expect(await socket.refusal()).toEqual({ code: 'roomNotFound', closeCode: 4000 });
		}
	});

	it("refuses with capacityExhausted once the day's Durable Objects allowance is spent", async () => {
		const socket = await RoomSocket.open('7KQ2M9XD', '10.0.2.5', roomsFailingWith(SPENT));
		expect(await socket.refusal()).toEqual({ code: 'capacityExhausted', closeCode: 4004 });
	});

	it("refuses with unavailable when the room can't be reached", async () => {
		const failing = roomsFailingWith(new Error('Network connection lost.'));
		const socket = await RoomSocket.open('7KQ2M9XD', '10.0.2.6', failing);
		expect(await socket.refusal()).toEqual({ code: 'unavailable', closeCode: 4012 });
	});

	it('limits the sockets each network opens, through the socket', async () => {
		const code = await createRoom('10.0.2.2');
		const environment = { ...env, ROOM_SOCKET_LIMIT: countingLimit(120) };
		for (let index = 0; index < 120; index++) {
			const socket = await RoomSocket.open(code, '10.0.2.3', environment);
			socket.close();
		}
		const refused = await RoomSocket.open(code, '10.0.2.3', environment);
		expect(await refused.refusal()).toEqual({ code: 'rateLimited', closeCode: 4003 });
		const other = await RoomSocket.open(code, '10.0.2.4', environment);
		other.close();
	});
});
