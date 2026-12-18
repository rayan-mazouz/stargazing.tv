/**
 * Shared test helpers: reading the recorded fixtures, a fake stream host that
 * serves them and records the requests it receives, a fake `fetch` that never
 * answers until aborted, and promises settled by hand.
 *
 * @module
 */
import { readFileSync } from 'node:fs';
import type { PlaybackHeaderSet, StreamHostFetch } from '../src/index.ts';

const FIXTURES = new URL('./fixtures/', import.meta.url);

/**
 * telescope's own French providers, in the order a lookup lists them: asked for every movie and
 * episode but specials.
 */
export const FRENCH_PROVIDERS: readonly string[] = ['Betelgeuse', 'Deneb', 'Spica'];

/** A fixture's text. */
export function fixtureText(name: string): string {
	return readFileSync(new URL(name, FIXTURES), 'utf8');
}

/** A fixture's bytes. */
export function fixtureBytes(name: string): Uint8Array<ArrayBuffer> {
	return new Uint8Array(readFileSync(new URL(name, FIXTURES)));
}

/** A fixture parsed as JSON. */
export function fixtureJson(name: string): unknown {
	return JSON.parse(fixtureText(name));
}

/** One request a fake stream host received: a `POST` of `body` when it has one. */
export interface RecordedRequest {
	readonly url: string;
	readonly headers: Readonly<Record<string, string>>;
	readonly headerSet: PlaybackHeaderSet;
	readonly body?: string;
}

/** An answer of a fake stream host with an error status and a body. */
export interface FakeReply {
	readonly status: number;
	readonly body: string;
}

/**
 * A fake stream host: answers each URL from `files` (text or bytes, a number to answer with that
 * HTTP status, or a `FakeReply`), 404 for anything else.
 */
export function fakeStreamHost(
	files: Readonly<Record<string, string | Uint8Array<ArrayBuffer> | number | FakeReply>>
): { fetch: StreamHostFetch; requests: RecordedRequest[] } {
	const requests: RecordedRequest[] = [];
	const fetch: StreamHostFetch = (url, { headers, headerSet, signal, body }) => {
		requests.push(
			body === undefined ? { url, headers, headerSet } : { url, headers, headerSet, body }
		);
		signal.throwIfAborted();
		const file = files[url];
		if (typeof file === 'number') return Promise.resolve(new Response('refused', { status: file }));
		if (file === undefined) return Promise.resolve(new Response('Not Found', { status: 404 }));
		if (typeof file === 'string' || file instanceof Uint8Array) {
			return Promise.resolve(new Response(file));
		}
		return Promise.resolve(new Response(file.body, { status: file.status }));
	};
	return { fetch, requests };
}

/** A promise that only settles when `signal` aborts, rejecting with its reason. */
export function untilAborted<Value>(signal: AbortSignal): Promise<Value> {
	return new Promise((_resolve, reject) => {
		signal.addEventListener('abort', () => {
			reject(abortReason(signal));
		});
	});
}

/** The reason a signal aborted, as an `Error`, as `fetch` rejects with it. */
function abortReason(signal: AbortSignal): Error {
	const reason: unknown = signal.reason;
	return reason instanceof Error ? reason : new Error(String(reason));
}

/** A promise with its resolve and reject functions, to finish fake requests in a chosen order. */
export interface Deferred<Value> {
	readonly promise: Promise<Value>;
	readonly resolve: (value: Value) => void;
	readonly reject: (error: Error) => void;
}

/** Creates a `Deferred`. */
export function deferred<Value>(): Deferred<Value> {
	let settle: Omit<Deferred<Value>, 'promise'> = {
		resolve: () => undefined,
		reject: () => undefined
	};
	const promise = new Promise<Value>((resolve, reject) => {
		settle = { resolve, reject };
	});
	return { promise, ...settle };
}
