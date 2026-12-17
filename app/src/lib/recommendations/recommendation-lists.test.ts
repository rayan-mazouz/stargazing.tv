/**
 * Tests of the recommendation lists' shared source load: the lists of one basis load their
 * sources' details once, a failure isn't kept, and an abort of the list that started it doesn't
 * fail another still waiting.
 * @module
 */

import { describe, expect, it } from 'vitest';
import type { CatalogError, CatalogResult } from '#lib/catalog/catalog-error.ts';
import { tmdbId } from '#lib/catalog/fixtures/values.ts';
import { failure } from '#lib/result.ts';
import { SharedSources } from './recommendation-lists.svelte.ts';
import type { RecommendationCatalog } from './recommendation-pages.ts';

/** A catalog whose movie details answer each call with the next of `answers`, counting calls. */
function catalogOf(answers: readonly CatalogError[]): {
	catalog: RecommendationCatalog;
	calls: () => number;
} {
	let calls = 0;
	const answer = (): Promise<CatalogResult<never>> => {
		const error = answers[Math.min(calls, answers.length - 1)] ?? { kind: 'notFound' };
		calls += 1;
		return Promise.resolve(failure(error));
	};
	return { catalog: { movie: answer, series: answer }, calls: () => calls };
}

const sources = [{ title: { kind: 'movie', id: tmdbId(27205) }, weight: 1, viewed: true }] as const;

/** A context whose signal is `signal`. */
function contextOf(signal: AbortSignal = new AbortController().signal) {
	return { fetch, signal };
}

describe('SharedSources', () => {
	it('loads the sources once for every list of the basis', async () => {
		const { catalog, calls } = catalogOf([{ kind: 'notFound' }]);
		const shared = new SharedSources(catalog, sources);
		const [first, second] = await Promise.all([shared.load(contextOf()), shared.load(contextOf())]);
		expect(first).toEqual({ ok: true, value: [] });
		expect(second).toEqual({ ok: true, value: [] });
		expect(await shared.load(contextOf())).toEqual({ ok: true, value: [] });
		expect(calls()).toBe(1);
	});

	it('loads anew after a failure', async () => {
		const { catalog, calls } = catalogOf([{ kind: 'network' }, { kind: 'notFound' }]);
		const shared = new SharedSources(catalog, sources);
		expect(await shared.load(contextOf())).toEqual({ ok: false, error: { kind: 'network' } });
		expect(await shared.load(contextOf())).toEqual({ ok: true, value: [] });
		expect(calls()).toBe(2);
	});

	it('loads again for a list still waiting when the one that started it aborts', async () => {
		const { catalog, calls } = catalogOf([{ kind: 'aborted' }, { kind: 'notFound' }]);
		const shared = new SharedSources(catalog, sources);
		const aborted = new AbortController();
		aborted.abort();
		const [first, second] = await Promise.all([
			shared.load(contextOf(aborted.signal)),
			shared.load(contextOf())
		]);
		expect(first).toEqual({ ok: false, error: { kind: 'aborted' } });
		expect(second).toEqual({ ok: true, value: [] });
		expect(calls()).toBe(2);
	});
});
