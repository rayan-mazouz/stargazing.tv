/**
 * The app's links to titles, seasons and people, resolved against the app's base path. Every
 * link to a title page is built here, from a validated id.
 * @module
 */

import { resolve } from '$app/paths';
import type { ResolvedPathname } from '$app/types';
import type { SeasonNumber, TitleKind, TmdbId } from '#lib/catalog/ids.ts';

/** The page of the title of `kind` with `id`. */
export function titleHref(kind: TitleKind, id: TmdbId): ResolvedPathname {
	return kind === 'movie'
		? resolve('/movie/[id=tmdb-id]', { id })
		: resolve('/series/[id=tmdb-id]', { id });
}

/** The page of season `season` of the series `seriesId`. */
export function seasonHref(seriesId: TmdbId, season: SeasonNumber): ResolvedPathname {
	return resolve('/series/[id=tmdb-id]/season/[season=season-number]', {
		id: seriesId,
		season
	});
}

/** The page of the person `id`. */
export function personHref(id: TmdbId): ResolvedPathname {
	return resolve('/person/[id=tmdb-id]', { id });
}
