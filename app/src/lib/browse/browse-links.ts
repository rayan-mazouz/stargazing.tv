/**
 * Links to the browse pages, with their filters and sort in the URL.
 * @module
 */

import { resolve } from '$app/paths';
import type { ResolvedPathname } from '$app/types';
import { browseSearch, type BrowseCategory, type BrowseFilters } from './browse-query.ts';

/** The browse page of `category`, with `filters` when given. */
export function browseHref(category: BrowseCategory, filters?: BrowseFilters): ResolvedPathname {
	const search = filters === undefined ? '' : browseSearch(category, filters).toString();
	return search === ''
		? resolve('/[category=browse-category]', { category })
		: resolve(`/[category=browse-category]?${search}`, { category });
}
