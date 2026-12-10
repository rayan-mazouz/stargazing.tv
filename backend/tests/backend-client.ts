/**
 * What the backend's tests drive it with: requests to the Worker as the apps send them, a room
 * socket that queues what the room sends, to wait for the next message or the close, and a
 * stand-in for the per-network limits. Each test passes its own network address, so the limits of
 * one test never reach another; the tests of the limits themselves count with the stand-in, since
 * the runtime's windows follow the wall clock.
 * @module
 */

import {
	createdRoomSchema,
	readRoomMessage,
	ROOMS_PATH,
	type RoomCode,
	type ParticipantMessage,
	type RoomMessage
} from '@stargazing/room-protocol';
import { env, exports } from 'cloudflare:workers';
import * as v from 'valibot';
import { expect } from 'vitest';
import type { BackendEnvironment } from '../src/environment.ts';
import { handleRequest } from '../src/http/routes.ts';
import type { Room } from '../src/rooms/room.ts';

/** A message from the room of `Type`. */
type MessageOf<Type extends RoomMessage['type']> = Extract<RoomMessage, { type: Type }>;

function isOfType<Type extends RoomMessage['type']>(
	message: RoomMessage,
	type: Type
): message is MessageOf<Type> {
	return message.type === type;
}

/** The origin of the desktop app. */
export const APP_ORIGIN = 'app://stargazing';

/** The Worker's address in tests (any host reaches it). */
const BASE_URL = 'https://api.test';

/** How long a test waits for a message or a close before failing. */
const WAIT_MS = 2000;

/** What a test request adds to a `fetch`'s: its network, and the environment it reaches. */
export interface BackendRequestInit extends RequestInit {
	readonly address?: string;
	/** In place of the Worker's own (a limit's stand-in): the request goes to its routes. */
	readonly environment?: BackendEnvironment;
}

/** A request to the Worker at `path`. */
export function backendRequest(path: string, init: BackendRequestInit = {}): Promise<Response> {
	const { address, environment, ...requestInit } = init;
	const headers = new Headers(requestInit.headers);
	if (address !== undefined) headers.set('CF-Connecting-IP', address);
	const request = new Request(`${BASE_URL}${path}`, { ...requestInit, headers });
	return environment === undefined
		? exports.default.fetch(request)
		: handleRequest(request, environment);
}

/**
 * A stand-in for a rate limiting binding that allows `limit` requests per key, counted for as long
 * as it lives: deterministic, where the runtime's counts start again at each period of the wall
 * clock (a test crossing one would see its count reset).
 */
export function countingLimit(limit: number): RateLimit {
	const counts = new Map<string, number>();
	return {
		limit: ({ key }) => {
			const count = (counts.get(key) ?? 0) + 1;
			counts.set(key, count);
			return Promise.resolve({ success: count <= limit });
		}
	};
}

/** Creates a room as an app does, and returns its code. */
export async function createRoom(address: string): Promise<RoomCode> {
	const response = await backendRequest(ROOMS_PATH, {
		method: 'POST',
		address,
		headers: { Origin: APP_ORIGIN, 'Content-Type': 'application/json' },
		body: '{}'
	});
	expect(response.status).toBe(201);
	return v.parse(createdRoomSchema, await response.json()).code;
}

/** The stub of the room `code`'s Durable Object. */
export function roomStub(code: string): DurableObjectStub<Room> {
	return env.ROOMS.get(env.ROOMS.idFromName(code));
}

/** How a socket closed. */
export interface Closed {
	readonly code: number;
	readonly reason: string;
}

/** A room socket as a participant holds it. */
export class RoomSocket {
	readonly #socket: WebSocket;
	readonly #frames: string[] = [];
	#wake: (() => void) | undefined;
	readonly closed: Promise<Closed>;

	private constructor(socket: WebSocket) {
		this.#socket = socket;
		socket.addEventListener('message', (event) => {
			if (typeof event.data === 'string') this.#frames.push(event.data);
			this.#wake?.();
		});
		this.closed = new Promise((resolve) => {
			socket.addEventListener('close', (event) => {
				resolve({ code: event.code, reason: event.reason });
				this.#wake?.();
			});
		});
		socket.accept();
	}

	/** Opens the socket of the room `code`, from `address`, through `environment` if given. */
	static async open(
		code: string,
		address: string,
		environment?: BackendEnvironment
	): Promise<RoomSocket> {
		const response = await backendRequest(`${ROOMS_PATH}/${code}/socket`, {
			address,
			headers: { Origin: APP_ORIGIN, Upgrade: 'websocket' },
			...(environment === undefined ? {} : { environment })
		});
		expect(response.status).toBe(101);
		const socket = response.webSocket;
		if (socket === null) throw new Error('no socket in the reply');
		return new RoomSocket(socket);
	}

	/** Opens a socket to `code` and joins as `displayName`; returns it with its welcome. */
	static async join(
		code: string,
		address: string,
		displayName = 'Alex'
	): Promise<{ socket: RoomSocket; welcome: MessageOf<'welcome'> }> {
		const socket = await RoomSocket.open(code, address);
		socket.send({ type: 'join', version: 0, displayName });
		const welcome = await socket.next('welcome');
		return { socket, welcome };
	}

	/** Sends `message`, or a raw text frame. */
	send(message: ParticipantMessage | string | Record<string, unknown>): void {
		this.#socket.send(typeof message === 'string' ? message : JSON.stringify(message));
	}

	/** The next raw text frame. */
	async nextFrame(): Promise<string> {
		const deadline = Date.now() + WAIT_MS;
		while (this.#frames.length === 0) {
			if (Date.now() > deadline) throw new Error('no frame arrived');
			await new Promise<void>((resolve) => {
				this.#wake = resolve;
				setTimeout(resolve, 50);
			});
		}
		const frame = this.#frames.shift();
		if (frame === undefined) throw new Error('no frame');
		return frame;
	}

	/** The next message of `type`, skipping others. */
	async next<Type extends RoomMessage['type']>(type: Type): Promise<MessageOf<Type>> {
		for (;;) {
			const read = readRoomMessage(await this.nextFrame());
			if (read.kind !== 'message') throw new Error(`unexpected frame: ${read.kind}`);
			if (isOfType(read.message, type)) return read.message;
		}
	}

	/** The error the room closed the socket with, and its close code. */
	async refusal(): Promise<{ code: string; closeCode: number }> {
		const error = await this.next('error');
		const closed = await this.closed;
		expect(closed.reason).toBe(error.code);
		return { code: error.code, closeCode: closed.code };
	}

	close(): void {
		this.#socket.close(1000, 'done');
	}
}
