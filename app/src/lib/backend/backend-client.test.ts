/**
 * Tests of the backend client: creating a room and each way it fails (the backend's error codes,
 * a refused answer, the network, the time limit, the caller's abort), and socket addresses.
 * @module
 */

import { roomCodeSchema } from '@stargazing/room-protocol';
import * as v from 'valibot';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRoom, REQUEST_TIMEOUT_MS, roomSocketUrl } from './backend-client.ts';

const ORIGIN = 'https://api.stargazing.tv';

/** A fetch answering `body` with `status` and `headers`, recording what it was asked. */
function answering(
	status: number,
	body: unknown,
	headers: Record<string, string> = {}
): typeof fetch {
	return vi.fn<typeof fetch>(() =>
		Promise.resolve(new Response(JSON.stringify(body), { status, headers }))
	);
}

/** The error body the backend sends for `code`. */
function errorBody(code: string): unknown {
	return { error: { code, message: 'Some text.' } };
}

describe('createRoom', () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it('posts an empty object to the rooms route and returns the code', async () => {
		const fetchFunction = answering(201, { code: '7KQ2M9XD' });
		const result = await createRoom(ORIGIN, fetchFunction, new AbortController().signal);
		expect(result).toEqual({ ok: true, value: '7KQ2M9XD' });
		const [url, init] = vi.mocked(fetchFunction).mock.calls[0] ?? [];
		expect(url instanceof URL && url.href).toBe('https://api.stargazing.tv/v0/rooms');
		expect(init).toMatchObject({
			method: 'POST',
			body: '{}',
			credentials: 'omit',
			referrerPolicy: 'no-referrer'
		});
	});

	it.each([
		['the kill switch', 503, 'roomCreationDisabled', { kind: 'creationDisabled' }],
		["the day's capacity", 503, 'capacityExhausted', { kind: 'capacityExhausted' }],
		['another error', 500, 'internalError', { kind: 'upstream', status: 500 }],
		['an unknown code', 503, 'somethingNew', { kind: 'upstream', status: 503 }]
	])('reads %s', async (_case, status, code, error) => {
		const result = await createRoom(
			ORIGIN,
			answering(status, errorBody(code)),
			new AbortController().signal
		);
		expect(result).toEqual({ ok: false, error });
	});

	it('reads the rate limit with when to try again', async () => {
		const limited = answering(429, errorBody('rateLimited'), { 'Retry-After': '60' });
		expect(await createRoom(ORIGIN, limited, new AbortController().signal)).toEqual({
			ok: false,
			error: { kind: 'rateLimited', retryAfterSeconds: 60 }
		});
		const vague = answering(429, 'not json', { 'Retry-After': 'soon' });
		expect(await createRoom(ORIGIN, vague, new AbortController().signal)).toEqual({
			ok: false,
			error: { kind: 'rateLimited', retryAfterSeconds: undefined }
		});
	});

	it("refuses an answer that isn't a room code", async () => {
		for (const body of [{ code: '7kq2-m9xd' }, { code: 7 }, {}, 'text']) {
			const result = await createRoom(ORIGIN, answering(201, body), new AbortController().signal);
			expect(result).toEqual({ ok: false, error: { kind: 'invalidResponse' } });
		}
	});

	it('reads a failed fetch as a network failure', async () => {
		const failing = vi.fn<typeof fetch>(() => Promise.reject(new TypeError('Failed to fetch')));
		expect(await createRoom(ORIGIN, failing, new AbortController().signal)).toEqual({
			ok: false,
			error: { kind: 'network' }
		});
	});

	it('gives up after its time limit', async () => {
		const hanging = vi.fn<typeof fetch>(
			(_url, init) =>
				new Promise((_resolve, reject) => {
					init?.signal?.addEventListener('abort', () => {
						reject(new DOMException('Aborted', 'AbortError'));
					});
				})
		);
		const result = createRoom(ORIGIN, hanging, new AbortController().signal);
		await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
		expect(await result).toEqual({ ok: false, error: { kind: 'timeout' } });
	});

	it('stops when the caller aborts', async () => {
		const controller = new AbortController();
		const hanging = vi.fn<typeof fetch>(
			(_url, init) =>
				new Promise((_resolve, reject) => {
					init?.signal?.addEventListener('abort', () => {
						reject(new DOMException('Aborted', 'AbortError'));
					});
				})
		);
		const result = createRoom(ORIGIN, hanging, controller.signal);
		controller.abort();
		expect(await result).toEqual({ ok: false, error: { kind: 'aborted' } });
		controller.abort();
		expect(await createRoom(ORIGIN, hanging, controller.signal)).toEqual({
			ok: false,
			error: { kind: 'aborted' }
		});
	});
});

describe('roomSocketUrl', () => {
	it('uses wss for https and ws for local http', () => {
		const code = v.parse(roomCodeSchema, '7KQ2M9XD');
		expect(String(roomSocketUrl(ORIGIN, code))).toBe(
			'wss://api.stargazing.tv/v0/rooms/7KQ2M9XD/socket'
		);
		expect(String(roomSocketUrl('http://localhost:8787', code))).toBe(
			'ws://localhost:8787/v0/rooms/7KQ2M9XD/socket'
		);
	});
});
