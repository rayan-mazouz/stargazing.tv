/**
 * Tests of the deploy scripts' Cloudflare API client: how it reads Cloudflare's response
 * envelope, on success and on failure.
 * @module
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import * as v from 'valibot';
import { CloudflareApiError, cloudflare } from './cloudflare-api.ts';

function respondWith(status: number, body: unknown): void {
	vi.stubGlobal(
		'fetch',
		vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status })))
	);
}

describe('cloudflare', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.unstubAllEnvs();
	});

	it('accepts a success whose errors are null', async () => {
		vi.stubEnv('CLOUDFLARE_API_TOKEN', 'token');
		respondWith(200, { success: true, errors: null, messages: null, result: [] });
		await expect(cloudflare('/path', v.array(v.string()))).resolves.toEqual([]);
	});

	it("reports a failure with Cloudflare's codes", async () => {
		vi.stubEnv('CLOUDFLARE_API_TOKEN', 'token');
		respondWith(403, {
			success: false,
			errors: [{ code: 10000, message: 'Authentication error' }],
			result: null
		});
		const failure = cloudflare('/path', v.unknown());
		await expect(failure).rejects.toBeInstanceOf(CloudflareApiError);
		await expect(failure).rejects.toMatchObject({ status: 403, codes: [10000] });
	});

	it('reports a failure whose errors are null', async () => {
		vi.stubEnv('CLOUDFLARE_API_TOKEN', 'token');
		respondWith(500, { success: false, errors: null, result: null });
		await expect(cloudflare('/path', v.unknown())).rejects.toMatchObject({
			status: 500,
			codes: []
		});
	});
});
