/**
 * Links to a person's public profiles elsewhere. TMDB gives ids, not URLs; each id is validated
 * against its site's pattern, and the URL is built here on the site's fixed `https:` origin, so
 * nothing from a response chooses where a link goes. The shells open these links in the system
 * browser.
 * @module
 */

import * as v from 'valibot';
import { optionalTextField } from './tmdb-fields.ts';

/** The sites the catalog links to. */
export type ExternalSite = 'instagram' | 'x' | 'facebook' | 'tiktok';

/** A link to a page on another site. */
export interface ExternalLink {
	readonly site: ExternalSite;
	/** An `https:` URL on the site's own origin. */
	readonly url: string;
}

/** Validates the `external_ids` TMDB appends to a person. */
export const externalIdsSchema = v.object({
	instagram_id: optionalTextField,
	twitter_id: optionalTextField,
	facebook_id: optionalTextField,
	tiktok_id: optionalTextField
});

/** A person's external ids, as TMDB gives them, validated. */
export type ExternalIds = v.InferOutput<typeof externalIdsSchema>;

/** Each site's pattern for an id, and the URL of the page it names. */
const SITES: Readonly<
	Record<ExternalSite, { readonly pattern: RegExp; readonly url: (id: string) => string }>
> = {
	instagram: {
		pattern: /^[A-Za-z0-9._]{1,30}$/,
		url: (id) => `https://www.instagram.com/${id}/`
	},
	x: { pattern: /^[A-Za-z0-9_]{1,15}$/, url: (id) => `https://x.com/${id}` },
	facebook: { pattern: /^[A-Za-z0-9.]{1,100}$/, url: (id) => `https://www.facebook.com/${id}` },
	tiktok: { pattern: /^[A-Za-z0-9._]{1,24}$/, url: (id) => `https://www.tiktok.com/@${id}` }
};

/** A person's public profiles, each only when its id is valid. */
export function personLinks(ids: ExternalIds | undefined): readonly ExternalLink[] {
	if (ids === undefined) return [];
	const profiles: readonly [ExternalSite, string | undefined][] = [
		['instagram', ids.instagram_id],
		['x', ids.twitter_id],
		['facebook', ids.facebook_id],
		['tiktok', ids.tiktok_id]
	];
	return profiles.flatMap(([site, id]) =>
		id !== undefined && SITES[site].pattern.test(id) ? [{ site, url: SITES[site].url(id) }] : []
	);
}
