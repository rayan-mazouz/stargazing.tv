/**
 * The search page's query and scope, kept in its URL (`/search?query=dune&in=movies`), so going
 * back or reloading shows the same results; and how long typing pauses before the results update.
 * The scope is the browse page the search started from (all titles and people from All).
 * @module
 */

import type { SearchScope } from '#lib/catalog/search.ts';

/** The URL parameter that holds the query. */
export const QUERY_PARAMETER = 'query';

/** The URL parameter that holds the scope, left out for `all`. */
export const SCOPE_PARAMETER = 'in';

const SCOPES: readonly SearchScope[] = ['all', 'movies', 'series', 'anime'];

/** Whether `text` names a scope (the browse pages' categories are the scopes). */
export function isSearchScope(text: string | null | undefined): text is SearchScope {
	return SCOPES.some((scope) => scope === text);
}

/** The scope in `search` (a URL's parameters): `all` when missing or unknown. */
export function readScope(search: Pick<URLSearchParams, 'get'>): SearchScope {
	const text = search.get(SCOPE_PARAMETER);
	return isSearchScope(text) ? text : 'all';
}

/** What the search page's `load` function depends on: invalidating it searches again. */
export const SEARCH_DEPENDENCY = 'app:search';

/** How long the user pauses typing before the results follow the query. */
export const SEARCH_DEBOUNCE_MS = 300;

/** The longest query kept: TMDB matches titles and names, never paragraphs. */
export const MAXIMUM_QUERY_LENGTH = 100;

/** The query in `search` (a URL's parameters), cut to {@link MAXIMUM_QUERY_LENGTH}. */
export function readQuery(search: URLSearchParams): string {
	return (search.get(QUERY_PARAMETER) ?? '').slice(0, MAXIMUM_QUERY_LENGTH);
}

/** The URL parameters for `query` among `scope`: none for a blank query among everything. */
export function querySearch(query: string, scope: SearchScope): string {
	const parameters = new URLSearchParams();
	const text = query.trim();
	if (text !== '') parameters.set(QUERY_PARAMETER, text);
	if (scope !== 'all') parameters.set(SCOPE_PARAMETER, scope);
	return parameters.toString();
}
