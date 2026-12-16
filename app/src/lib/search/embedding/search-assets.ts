/**
 * Loads what search understanding needs from the app's own files: the embedding model
 * (`search/search-model.bin`) and the TMDB keyword list (`search/keywords.json`), both fetched
 * at once and validated in full. Loaded on demand by the search code, so it does nothing until
 * called.
 * @module
 */

import { asset } from '$app/paths';
import { failure, success, type Result } from '#lib/result.ts';
import { parseSearchModel } from './search-model-reader.ts';
import { StaticEmbedding } from './static-embedding.ts';
import { parseKeywordList, type TmdbKeyword } from './tmdb-keywords.ts';

/** Search understanding's model and keywords. */
export interface SearchAssets {
	readonly embedding: StaticEmbedding;
	readonly keywords: readonly TmdbKeyword[];
}

/** Why the search assets couldn't be loaded. */
export type SearchAssetsError =
	| { readonly kind: 'aborted' }
	| { readonly kind: 'unavailable' }
	| { readonly kind: 'invalid'; readonly message: string };

/** Fetches and reads the search assets, until `signal` aborts. */
export async function loadSearchAssets(
	fetch: typeof globalThis.fetch,
	signal: AbortSignal
): Promise<Result<SearchAssets, SearchAssetsError>> {
	const [model, keywords] = await Promise.all([
		readFile(fetch, asset('search/search-model.bin'), signal, (response) => response.arrayBuffer()),
		readFile(fetch, asset('search/keywords.json'), signal, (response) => response.text())
	]);
	if (signal.aborted) return failure({ kind: 'aborted' });
	if (!model.ok) return model;
	if (!keywords.ok) return keywords;

	const parsedModel = parseSearchModel(model.value);
	if (!parsedModel.ok) return failure({ kind: 'invalid', message: parsedModel.error });
	let keywordData: unknown;
	try {
		keywordData = JSON.parse(keywords.value);
	} catch {
		return failure({ kind: 'invalid', message: 'the keyword list is not JSON' });
	}
	const parsedKeywords = parseKeywordList(keywordData);
	if (!parsedKeywords.ok) return failure({ kind: 'invalid', message: parsedKeywords.error });
	return success({
		embedding: new StaticEmbedding(parsedModel.value),
		keywords: parsedKeywords.value
	});
}

async function readFile<Body>(
	fetch: typeof globalThis.fetch,
	url: string,
	signal: AbortSignal,
	read: (response: Response) => Promise<Body>
): Promise<Result<Body, SearchAssetsError>> {
	try {
		const response = await fetch(url, { signal });
		if (!response.ok) return failure({ kind: 'unavailable' });
		return success(await read(response));
	} catch {
		// `fetch` and reading the body reject on a network failure, or once `signal` aborts
		// (at once when it already has).
		return failure(signal.aborted ? { kind: 'aborted' } : { kind: 'unavailable' });
	}
}
