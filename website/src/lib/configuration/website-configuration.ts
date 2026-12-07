/**
 * The website's configuration, fixed at build time per environment (`.env` for local,
 * `.env.production` for production): its own origin, which canonical and alternate-language
 * links are absolute on, and the releases repository the download links point into. The same
 * schemas validate the values in `src/env.ts`, which exposes them through `$app/env/public`.
 *
 * Nothing here is secret: every value ends up in the website's pages.
 * @module
 */

import * as v from 'valibot';

/**
 * Whether `value` is a bare origin (scheme, host and optional port, nothing else) served over
 * HTTPS, or over HTTP on `localhost` for the local environment.
 *
 * @example
 * isWebsiteOrigin('https://stargazing.tv'); // true
 * isWebsiteOrigin('https://stargazing.tv/'); // false: a trailing slash is a path
 */
export function isWebsiteOrigin(value: string): boolean {
	if (!URL.canParse(value)) return false;
	const url = new URL(value);
	if (url.origin !== value) return false;
	return url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === 'localhost');
}

/** Validates the website's origin with {@link isWebsiteOrigin}. */
export const websiteOriginSchema = v.pipe(
	v.string(),
	v.check(
		isWebsiteOrigin,
		'expected a bare origin (no path, no trailing slash) over https, or over http on localhost'
	),
	v.brand('WebsiteOrigin')
);

/** The website's origin, validated. */
export type WebsiteOrigin = v.InferOutput<typeof websiteOriginSchema>;

/** Validates a GitHub repository as `owner/name`, with the characters GitHub allows in each. */
export const releasesRepositorySchema = v.pipe(
	v.string(),
	v.regex(
		/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/,
		'expected a GitHub repository as owner/name'
	),
	v.check((name) => !name.endsWith('/.') && !name.endsWith('/..'), 'expected a repository name'),
	v.brand('ReleasesRepository')
);

/** The releases repository, validated: `owner/name` on GitHub. */
export type ReleasesRepository = v.InferOutput<typeof releasesRepositorySchema>;
