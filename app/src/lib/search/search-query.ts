/**
 * The search page's query, kept in its URL (`/search?query=dune`), so going back or reloading
 * shows the same results; and how long typing pauses before the results update.
 * @module
 */

/** The URL parameter that holds the query. */
export const QUERY_PARAMETER = 'query';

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

/** The URL parameters for `query`: none for a blank query. */
export function querySearch(query: string): string {
	const parameters = new URLSearchParams();
	const text = query.trim();
	if (text !== '') parameters.set(QUERY_PARAMETER, text);
	return parameters.toString();
}
