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

/** One request a fake stream host received. */
export interface RecordedRequest {
	readonly url: string;
	readonly headers: Readonly<Record<string, string>>;
	readonly headerSet: PlaybackHeaderSet;
}

/**
 * A fake stream host: answers each URL from `files` (text or bytes, or a
 * number to answer with that HTTP status), 404 for anything else.
 */
export function fakeStreamHost(
	files: Readonly<Record<string, string | Uint8Array<ArrayBuffer> | number>>
): { fetch: StreamHostFetch; requests: RecordedRequest[] } {
	const requests: RecordedRequest[] = [];
	const fetch: StreamHostFetch = (url, { headers, headerSet, signal }) => {
		requests.push({ url, headers, headerSet });
		signal.throwIfAborted();
		const file = files[url];
		if (typeof file === 'number') return Promise.resolve(new Response('refused', { status: file }));
		return Promise.resolve(
			file === undefined ? new Response('Not Found', { status: 404 }) : new Response(file)
		);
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
