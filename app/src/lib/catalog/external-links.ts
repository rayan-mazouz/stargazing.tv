/**
 * Links to a title's or a person's pages elsewhere: IMDb, and a person's public profiles. TMDB
 * gives ids, not URLs; each id is validated against its site's pattern, and the URL is built here
 * on the site's fixed `https:` origin, so nothing from a response chooses where a link goes. The
 * shells open these links in the system browser.
 * @module
 */

import * as v from 'valibot';
import { optionalTextField } from './tmdb-fields.ts';

/** The sites the catalog links to. */
export type ExternalSite = 'imdb' | 'instagram' | 'x' | 'facebook' | 'tiktok';

/** A link to a page on another site. */
export interface ExternalLink {
	readonly site: ExternalSite;
	/** An `https:` URL on the site's own origin. */
	readonly url: string;
}

/** Validates the `external_ids` TMDB appends to a title or a person. */
export const externalIdsSchema = v.object({
	imdb_id: optionalTextField,
	instagram_id: optionalTextField,
	twitter_id: optionalTextField,
	facebook_id: optionalTextField,
	tiktok_id: optionalTextField
});

/** A title's or a person's external ids, as TMDB gives them, validated. */
export type ExternalIds = v.InferOutput<typeof externalIdsSchema>;

/** Each site's pattern for an id, and the URL of the page it names. */
const SITES: Readonly<
	Record<
		Exclude<ExternalSite, 'imdb'>,
		{ readonly pattern: RegExp; readonly url: (id: string) => string }
	>
> = {
	instagram: {
		pattern: /^[A-Za-z0-9._]{1,30}$/,
		url: (id) => `https://www.instagram.com/${id}/`
	},
	x: { pattern: /^[A-Za-z0-9_]{1,15}$/, url: (id) => `https://x.com/${id}` },
	facebook: { pattern: /^[A-Za-z0-9.]{1,100}$/, url: (id) => `https://www.facebook.com/${id}` },
	tiktok: { pattern: /^[A-Za-z0-9._]{1,24}$/, url: (id) => `https://www.tiktok.com/@${id}` }
};

/**
 * The IMDb page of a title (`tt…` ids) or a person (`nm…` ids), or `undefined` when `imdbId`
 * is missing or isn't of `kind`.
 */
export function imdbLink(
	imdbId: string | undefined,
	kind: 'title' | 'person'
): ExternalLink | undefined {
	const pattern = kind === 'title' ? /^tt\d{7,10}$/ : /^nm\d{7,10}$/;
	if (imdbId === undefined || !pattern.test(imdbId)) return undefined;
	return {
		site: 'imdb',
		url: `https://www.imdb.com/${kind === 'title' ? 'title' : 'name'}/${imdbId}/`
	};
}

/** A person's links: IMDb, then their public profiles, each only when its id is valid. */
export function personLinks(ids: ExternalIds | undefined): readonly ExternalLink[] {
	if (ids === undefined) return [];
	const profiles: readonly [Exclude<ExternalSite, 'imdb'>, string | undefined][] = [
		['instagram', ids.instagram_id],
		['x', ids.twitter_id],
		['facebook', ids.facebook_id],
		['tiktok', ids.tiktok_id]
	];
	const links = profiles.flatMap(([site, id]) =>
		id !== undefined && SITES[site].pattern.test(id) ? [{ site, url: SITES[site].url(id) }] : []
	);
	const imdb = imdbLink(ids.imdb_id, 'person');
	return imdb === undefined ? links : [imdb, ...links];
}
