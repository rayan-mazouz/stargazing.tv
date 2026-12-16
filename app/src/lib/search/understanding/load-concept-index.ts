/**
 * Makes the search's concept index: the curated concepts, with the embedding model and TMDB's
 * common keywords when they load (see `search-assets`), by name alone otherwise. Loaded on
 * demand, with the model's code, on the first search.
 * @module
 */

import { loadSearchAssets } from '#lib/search/embedding/search-assets.ts';
import { ConceptIndex } from './concept-index.ts';
import { CURATED_CONCEPTS } from './curated-concepts.ts';

/** The concept index, with the model and the keywords when they load. */
export async function loadConceptIndex(): Promise<ConceptIndex> {
	// The files are the app's own: loading them is never cancelled, so every search shares them.
	const assets = await loadSearchAssets(fetch, new AbortController().signal);
	if (!assets.ok) return new ConceptIndex(CURATED_CONCEPTS, []);
	return new ConceptIndex(CURATED_CONCEPTS, assets.value.keywords, assets.value.embedding);
}
