/**
 * Tests of loading the search assets from the app's files, through a fake `fetch`: both read
 * and validated, or the reason they can't be.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { loadSearchAssets } from './search-assets.ts';
import { encodeSearchModel } from './search-model-writer.ts';

const MODEL = encodeSearchModel(['cat'], 2, {
	scales: Float32Array.of(1),
	matrix: Int8Array.of(3, 4)
});

const KEYWORDS = JSON.stringify({
	format: 'stargazing-search-keywords',
	version: 0,
	keywords: [[9663, 'sequel']]
});

/** A `fetch` answering the model and keyword list's paths with `files`, and 404 otherwise. */
function fakeFetch(files: Readonly<Record<string, BodyInit>>): typeof fetch {
	return (input) => {
		const path = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
		const body = Object.entries(files).find(([name]) => path.endsWith(name))?.[1];
		return Promise.resolve(
			body === undefined ? new Response(null, { status: 404 }) : new Response(body)
		);
	};
}

describe('loadSearchAssets', () => {
	it('reads the model and the keywords', async () => {
		const fetch = fakeFetch({
			'/search/search-model.bin': MODEL,
			'/search/keywords.json': KEYWORDS
		});
		const result = await loadSearchAssets(fetch, new AbortController().signal);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.keywords).toEqual([{ id: 9663, name: 'sequel' }]);
		const cat = result.value.embedding.embed('cat');
		expect(cat?.[0]).toBeCloseTo(0.6, 6);
		expect(cat?.[1]).toBeCloseTo(0.8, 6);
	});

	it('is unavailable when a file is missing', async () => {
		const fetch = fakeFetch({ '/search/keywords.json': KEYWORDS });
		expect(await loadSearchAssets(fetch, new AbortController().signal)).toEqual({
			ok: false,
			error: { kind: 'unavailable' }
		});
	});

	it('is unavailable when fetching fails on the network', async () => {
		const fetch: typeof globalThis.fetch = () => Promise.reject(new TypeError('Failed to fetch'));
		expect(await loadSearchAssets(fetch, new AbortController().signal)).toEqual({
			ok: false,
			error: { kind: 'unavailable' }
		});
	});

	it('is aborted once the signal aborts', async () => {
		const controller = new AbortController();
		controller.abort();
		const fetch = fakeFetch({
			'/search/search-model.bin': MODEL,
			'/search/keywords.json': KEYWORDS
		});
		expect(await loadSearchAssets(fetch, controller.signal)).toEqual({
			ok: false,
			error: { kind: 'aborted' }
		});
	});

	it('is invalid when a file does not validate', async () => {
		const fetch = fakeFetch({
			'/search/search-model.bin': MODEL,
			'/search/keywords.json': '{"format":'
		});
		expect(await loadSearchAssets(fetch, new AbortController().signal)).toEqual({
			ok: false,
			error: { kind: 'invalid', message: 'the keyword list is not JSON' }
		});
	});
});
