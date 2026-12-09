/**
 * The website's configuration, fixed at build time per environment (`.env` for local,
 * `.env.production` for production): its own origin, which canonical and alternate-language
 * links are absolute on, and the download origin, which serves the release manifest and the
 * builds the download links point at. The same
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

/**
 * Whether `value` is a bare origin (scheme, host and optional port, nothing else) served over
 * HTTPS, in every environment: the builds are only ever downloaded over HTTPS.
 *
 * @example
 * isDownloadOrigin('https://download.stargazing.tv'); // true
 * isDownloadOrigin('http://localhost:8080'); // false
 */
export function isDownloadOrigin(value: string): boolean {
	if (!URL.canParse(value)) return false;
	const url = new URL(value);
	return url.origin === value && url.protocol === 'https:';
}

/** Validates the download origin with {@link isDownloadOrigin}. */
export const downloadOriginSchema = v.pipe(
	v.string(),
	v.check(isDownloadOrigin, 'expected a bare origin (no path, no trailing slash) over https'),
	v.brand('DownloadOrigin')
);

/** The download origin, validated: the bucket that holds the latest release. */
export type DownloadOrigin = v.InferOutput<typeof downloadOriginSchema>;
