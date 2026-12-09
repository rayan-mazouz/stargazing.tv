/**
 * The stream API's exchange in the clear, which the end-to-end build puts in place of telescope's
 * sealed one (`packages/telescope/src/sealed-exchange.ts`, swapped by `build-plugin.ts`): the
 * same request, posted as JSON, and the reply read as JSON. The suites' fake stream API
 * (`stream-api.ts`) answers it, so everything around the exchange (the provider list, the reply's
 * reading, playlists, probing, the placeholder rule) runs as in a release.
 * @module
 */

import type { ProviderResult } from '../../../packages/telescope/src/provider-failure.ts';

/** Posts `request` to `endpoint` in the clear and returns its JSON reply, still unvalidated. */
export async function exchangeSealed(
	endpoint: string,
	request: unknown,
	signal: AbortSignal
): Promise<ProviderResult<unknown>> {
	// `text/plain`, as the sealed exchange sends, so the request needs no preflight.
	const response = await fetch(endpoint, {
		method: 'POST',
		headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
		body: JSON.stringify(request),
		signal
	});
	if (!response.ok) {
		await response.body?.cancel();
		return { ok: false, status: 'failed', reason: `stream API: HTTP ${String(response.status)}` };
	}
	const value: unknown = await response.json();
	return { ok: true, value };
}
