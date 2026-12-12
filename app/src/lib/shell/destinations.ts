/**
 * The main navigation's destinations (home, the browse pages and the Library page): their
 * resolved addresses, shared by the frame's navigation and the prefetch of their pages.
 * @module
 */
import { resolve } from '$app/paths';
import type { ResolvedPathname } from '$app/types';

export const DESTINATION_HREFS: Readonly<
	Record<'home' | 'all' | 'movies' | 'series' | 'anime' | 'library', ResolvedPathname>
> = {
	home: resolve('/'),
	all: resolve('/[category=browse-category]', { category: 'all' }),
	movies: resolve('/[category=browse-category]', { category: 'movies' }),
	series: resolve('/[category=browse-category]', { category: 'series' }),
	anime: resolve('/[category=browse-category]', { category: 'anime' }),
	library: resolve('/library')
};
