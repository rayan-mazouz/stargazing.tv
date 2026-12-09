/**
 * The typed client of the backend's routes (AGENTS.md, The backend): creating a room, and the
 * address of a room's socket. Every answer is validated by the room protocol's schemas; every
 * failure is a {@link BackendError}. Requests carry no credentials and no referrer, and give up
 * after {@link REQUEST_TIMEOUT_MS}.
 * @module
 */

import {
	createdRoomSchema,
	httpErrorBodySchema,
	ROOMS_PATH,
	roomSocketPath,
	type RoomCode
} from '@stargazing/room-protocol';
import * as v from 'valibot';
import { failure, success } from '#lib/result.ts';
import type { BackendError, BackendResult } from './backend-error.ts';

/** How long a request may take before it counts as `timeout`. */
export const REQUEST_TIMEOUT_MS = 10_000;

/** The error an error answer stands for, from its status and its body's code. */
function errorOf(status: number, body: unknown, retryAfter: string | null): BackendError {
	const parsed = v.safeParse(httpErrorBodySchema, body);
	const code = parsed.success ? parsed.output.error.code : undefined;
	if (code === 'rateLimited' || status === 429) {
		const seconds = Number(retryAfter);
		return {
			kind: 'rateLimited',
			retryAfterSeconds: Number.isSafeInteger(seconds) && seconds > 0 ? seconds : undefined
		};
	}
	if (code === 'roomCreationDisabled') return { kind: 'creationDisabled' };
	if (code === 'capacityExhausted') return { kind: 'capacityExhausted' };
	return { kind: 'upstream', status };
}

/** Creates a room on the backend at `origin`: its code. */
export async function createRoom(
	origin: string,
	fetchFunction: typeof fetch,
	signal: AbortSignal
): Promise<BackendResult<RoomCode>> {
	if (signal.aborted) return failure({ kind: 'aborted' });
	const controller = new AbortController();
	const abort = (): void => {
		controller.abort();
	};
	signal.addEventListener('abort', abort);
	const deadline = { passed: false };
	const timer = setTimeout(() => {
		deadline.passed = true;
		controller.abort();
	}, REQUEST_TIMEOUT_MS);
	const interrupted = (): BackendError => {
		if (deadline.passed) return { kind: 'timeout' };
		return signal.aborted ? { kind: 'aborted' } : { kind: 'network' };
	};
	try {
		let response: Response;
		try {
			response = await fetchFunction(new URL(ROOMS_PATH, origin), {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: '{}',
				signal: controller.signal,
				credentials: 'omit',
				referrerPolicy: 'no-referrer'
			});
		} catch {
			return failure(interrupted());
		}
		let body: unknown;
		try {
			body = await response.json();
		} catch {
			if (controller.signal.aborted) return failure(interrupted());
			body = undefined;
		}
		if (!response.ok) {
			return failure(errorOf(response.status, body, response.headers.get('Retry-After')));
		}
		const created = v.safeParse(createdRoomSchema, body);
		return created.success ? success(created.output.code) : failure({ kind: 'invalidResponse' });
	} finally {
		clearTimeout(timer);
		signal.removeEventListener('abort', abort);
	}
}

/** The address of the room `code`'s socket on the backend at `origin`: `wss:` for `https:`. */
export function roomSocketUrl(origin: string, code: RoomCode): URL {
	const url = new URL(roomSocketPath(code), origin);
	url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
	return url;
}
