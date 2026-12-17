/**
 * Tests of the stream proxy's requests to hosts: the timeouts for an answer and for a stalled
 * body, a body cut short, the page's cancellation, and that every path clears its timers, over
 * fakes of Electron's request (`fake-host-request.ts`).
 * @module
 */

import { STREAM_PROXY_RULES } from '@stargazing/stream-proxy';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeMessage, FakeRequest } from './fake-host-request.ts';
import { createStreamFetch } from './stream-host.ts';
import type { HostAnswer, StreamFetch } from './stream-proxy.ts';

const SEGMENT = new URL('https://cdn.example.com/hls/segment-1.ts');

const { responseMs, bodyIdleMs } = STREAM_PROXY_RULES.timeouts;

/** A `StreamFetch` over fake requests, the last request it opened, and the methods it asked. */
function fakeHosts(): {
	fetchStream: StreamFetch;
	opened: () => FakeRequest;
	methods: readonly string[];
} {
	let request: FakeRequest | undefined;
	const methods: string[] = [];
	const fetchStream = createStreamFetch((_url, _headers, method) => {
		methods.push(method);
		request = new FakeRequest();
		return request;
	});
	const opened = (): FakeRequest => {
		if (request === undefined) throw new Error('no request was opened');
		return request;
	};
	return { fetchStream, opened, methods };
}

/** The reader of the body `pending` answers with. */
async function bodyReader(pending: Promise<HostAnswer>) {
	const answer = await pending;
	if (answer.kind !== 'response' || answer.response.body === null) {
		throw new Error('the host answered no body');
	}
	return answer.response.body.getReader();
}

/** The bytes of `text`. */
function bytes(text: string): Uint8Array {
	return new TextEncoder().encode(text);
}

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

describe('createStreamFetch', () => {
	it('sends the request, a GET without a body', () => {
		const { fetchStream, opened, methods } = fakeHosts();
		void fetchStream(SEGMENT, {});
		expect(opened().sent).toBe(true);
		expect(opened().body).toBeUndefined();
		expect(methods).toEqual(['GET']);
	});

	it("sends a request with a body as the rules' POST of it", () => {
		const { fetchStream, opened, methods } = fakeHosts();
		void fetchStream(new URL(STREAM_PROXY_RULES.post.url), {}, '{"t":"a"}');
		expect(opened().body).toBe('{"t":"a"}');
		expect(methods).toEqual(['POST']);
	});

	it('answers timeout and aborts the request when the host answers nothing in time', async () => {
		const { fetchStream, opened } = fakeHosts();
		let answer: HostAnswer | undefined;
		void fetchStream(SEGMENT, {}).then((value) => {
			answer = value;
		});
		await vi.advanceTimersByTimeAsync(responseMs - 1);
		expect(answer).toBeUndefined();
		expect(opened().aborts).toBe(0);
		await vi.advanceTimersByTimeAsync(1);
		expect(answer).toEqual({ kind: 'timeout' });
		expect(opened().aborts).toBe(1);
		expect(vi.getTimerCount()).toBe(0);
	});

	it('answers a redirect unfollowed, aborts it, and clears its timer', async () => {
		const { fetchStream, opened } = fakeHosts();
		const pending = fetchStream(SEGMENT, {});
		opened().emit('redirect', 302, 'GET', 'https://media.example.net/segment-1.ts', {
			location: ['https://media.example.net/segment-1.ts']
		});
		expect(await pending).toEqual({
			kind: 'redirect',
			location: 'https://media.example.net/segment-1.ts'
		});
		expect(opened().aborts).toBe(1);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("answers a redirect's Location as the host wrote it, not as Chromium resolved it", async () => {
		const { fetchStream, opened } = fakeHosts();
		const pending = fetchStream(SEGMENT, {});
		opened().emit('redirect', 302, 'GET', 'https://cdn.example.com/hls/a%20b.ts', {
			'content-length': ['0'],
			location: ['a b.ts']
		});
		expect(await pending).toEqual({ kind: 'redirect', location: 'a b.ts' });
	});

	it.each([
		['no Location', {}],
		['two Locations', { location: ['/a.ts', '/b.ts'] }]
	])('rejects a redirect with %s, and aborts it', async (_case, responseHeaders) => {
		const { fetchStream, opened } = fakeHosts();
		const pending = fetchStream(SEGMENT, {});
		opened().emit('redirect', 302, 'GET', 'https://cdn.example.com/hls/a.ts', responseHeaders);
		await expect(pending).rejects.toThrow('a redirect without one Location');
		expect(opened().aborts).toBe(1);
		expect(vi.getTimerCount()).toBe(0);
	});

	it('rejects when the host is unreachable, and clears its timer', async () => {
		const { fetchStream, opened } = fakeHosts();
		const pending = fetchStream(SEGMENT, {});
		opened().emit('error', new Error('net::ERR_NAME_NOT_RESOLVED'));
		await expect(pending).rejects.toThrow('net::ERR_NAME_NOT_RESOLVED');
		expect(vi.getTimerCount()).toBe(0);
	});

	it('answers a body-less status without a body, and releases the request', async () => {
		const { fetchStream, opened } = fakeHosts();
		const pending = fetchStream(SEGMENT, {});
		opened().respond(new FakeMessage(204));
		const answer = await pending;
		expect(answer.kind === 'response' && answer.response.body).toBeNull();
		expect(opened().aborts).toBe(1);
		expect(vi.getTimerCount()).toBe(0);
	});

	it('streams the body to its end, then holds no timer', async () => {
		const { fetchStream, opened } = fakeHosts();
		const pending = fetchStream(SEGMENT, {});
		const message = new FakeMessage(200, { 'content-type': 'video/mp2t' });
		opened().respond(message);
		const reader = await bodyReader(pending);
		message.push(bytes('abc'));
		expect(await reader.read()).toEqual({ done: false, value: bytes('abc') });
		message.push(null);
		expect(await reader.read()).toEqual({ done: true, value: undefined });
		expect(vi.getTimerCount()).toBe(0);
		expect(opened().aborts).toBe(0);
	});

	it('errors the body and aborts the request when the host stops sending', async () => {
		const { fetchStream, opened } = fakeHosts();
		const pending = fetchStream(SEGMENT, {});
		const message = new FakeMessage();
		opened().respond(message);
		const reader = await bodyReader(pending);
		const read = reader.read();
		await vi.advanceTimersByTimeAsync(bodyIdleMs - 1);
		message.push(bytes('a'));
		expect(await read).toEqual({ done: false, value: bytes('a') });

		const stalled = reader.read();
		const failure = expect(stalled).rejects.toThrow('the stream host sent nothing for too long');
		await vi.advanceTimersByTimeAsync(bodyIdleMs - 1);
		expect(opened().aborts).toBe(0);
		await vi.advanceTimersByTimeAsync(1);
		await failure;
		expect(opened().aborts).toBe(1);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("doesn't count the time the page spends not reading", async () => {
		const { fetchStream, opened } = fakeHosts();
		const pending = fetchStream(SEGMENT, {});
		const message = new FakeMessage();
		opened().respond(message);
		const reader = await bodyReader(pending);
		message.push(bytes('a'));
		await vi.advanceTimersByTimeAsync(bodyIdleMs * 3);
		expect(opened().aborts).toBe(0);
		expect(vi.getTimerCount()).toBe(0);
		expect(await reader.read()).toEqual({ done: false, value: bytes('a') });
		message.push(null);
		expect(await reader.read()).toEqual({ done: true, value: undefined });
	});

	it('errors the body when its message closes before its end', async () => {
		const { fetchStream, opened } = fakeHosts();
		const pending = fetchStream(SEGMENT, {});
		const message = new FakeMessage();
		opened().respond(message);
		const reader = await bodyReader(pending);
		message.push(bytes('a'));
		expect(await reader.read()).toEqual({ done: false, value: bytes('a') });
		message.destroy();
		await expect(reader.read()).rejects.toThrow('the stream host response closed before its end');
		expect(vi.getTimerCount()).toBe(0);
	});

	it('errors the body when its message fails', async () => {
		const { fetchStream, opened } = fakeHosts();
		const pending = fetchStream(SEGMENT, {});
		const message = new FakeMessage();
		opened().respond(message);
		const reader = await bodyReader(pending);
		message.destroy(new Error('net::ERR_CONNECTION_RESET'));
		await expect(reader.read()).rejects.toThrow('net::ERR_CONNECTION_RESET');
		expect(opened().aborts).toBe(1);
		expect(vi.getTimerCount()).toBe(0);
	});

	it('aborts the request when the page cancels the body', async () => {
		const { fetchStream, opened } = fakeHosts();
		const pending = fetchStream(SEGMENT, {});
		const message = new FakeMessage();
		opened().respond(message);
		const reader = await bodyReader(pending);
		const read = reader.read();
		await reader.cancel();
		expect(await read).toEqual({ done: true, value: undefined });
		expect(opened().aborts).toBe(1);
		expect(message.destroyed).toBe(true);
		expect(vi.getTimerCount()).toBe(0);
	});
});
