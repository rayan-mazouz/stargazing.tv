/**
 * A fake of Cloudflare's API for the deploy scripts' tests: each call answered by the test, as
 * Cloudflare would answer it (a result, or a `CloudflareApiError`), and recorded.
 * @module
 */

import * as v from 'valibot';
import { CloudflareApiError, type CloudflareCall } from './cloudflare-api.ts';

/** A call the fake received. */
export interface RecordedCall {
	readonly path: string;
	readonly method: string;
	readonly body: unknown;
}

/** A fake API: `answer` gives each call's result, or throws as Cloudflare would. */
export function fakeApi(answer: (path: string, method: string) => unknown): {
	readonly call: CloudflareCall;
	readonly calls: RecordedCall[];
} {
	const calls: RecordedCall[] = [];
	const call: CloudflareCall = (path, schema, init = {}) => {
		const method = init.method ?? 'GET';
		calls.push({ path, method, body: init.body });
		try {
			return Promise.resolve(v.parse(schema, answer(path, method)));
		} catch (error) {
			return Promise.reject(error instanceof Error ? error : new Error(String(error)));
		}
	};
	return { call, calls };
}

/** A fake API whose entry point at `entryPoint` holds `rules`, and which accepts every write. */
export function zoneWithRules(
	entryPoint: string,
	rules: readonly unknown[]
): ReturnType<typeof fakeApi> {
	return fakeApi((path, method) => {
		if (method === 'GET' && path === entryPoint) return { id: 'ruleset-1', rules };
		if (method !== 'GET') return { id: 'written' };
		throw new CloudflareApiError(path, 404, [{ code: 7003, message: 'Not found' }]);
	});
}

/** The calls that write. */
export function writes(calls: readonly RecordedCall[]): RecordedCall[] {
	return calls.filter((call) => call.method !== 'GET');
}
