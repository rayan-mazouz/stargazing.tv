/**
 * The search's understanding of queries, shared by the whole app: its concept index (see
 * `concept-index`), made once, on the first search, with the embedding model and TMDB's common
 * keywords, both loaded on demand from the app's own files. Should those files fail to load (a
 * damaged installation), the index knows the curated concepts alone, by name, and search still
 * works.
 * @module
 */

import type { ConceptIndex } from './concept-index.ts';

/** The search's understanding of queries. Create one for the app and share it. */
export class SearchUnderstanding {
	#index: Promise<ConceptIndex | undefined> | undefined;

	/**
	 * The concept index, loading it the first time; `undefined` when its code can't load (a
	 * damaged installation), and searches go by name alone. The next call tries again.
	 */
	index(): Promise<ConceptIndex | undefined> {
		this.#index ??= import('./load-concept-index.ts').then(
			({ loadConceptIndex }) => loadConceptIndex(),
			() => {
				this.#index = undefined;
				return undefined;
			}
		);
		return this.#index;
	}
}
