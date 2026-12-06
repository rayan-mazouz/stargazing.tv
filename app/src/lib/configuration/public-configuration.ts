/**
 * The app's public configuration: the origins it talks to, fixed at build time per environment
 * (`.env` for local, `.env.production` for production). The same schemas validate the values in
 * `src/env.ts`, which exposes them to the app through `$app/env/public`, and in `vite.config.ts`,
 * which builds the content security policy from them, so the two can never drift.
 *
 * Nothing here is secret: every value ends up in the app's JavaScript.
 * @module
 */

import * as v from 'valibot';

/** Hosts allowed over plain HTTP, for the local environment only. */
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1']);

/**
 * Whether `value` is a bare origin (scheme, host and optional port, nothing else) served over
 * HTTPS, or over HTTP on a loopback host for the local environment. The host is a dotted name or
 * `localhost`, the shapes a content security policy's host sources take.
 *
 * @example
 * isAllowedOrigin('https://stargazing.tv'); // true
 * isAllowedOrigin('https://stargazing.tv/'); // false: a trailing slash is a path
 * isAllowedOrigin('http://example.com'); // false: plain HTTP off loopback
 */
export function isAllowedOrigin(value: string): boolean {
	if (!URL.canParse(value)) return false;
	const url = new URL(value);
	if (url.origin !== value) return false;
	if (!url.hostname.includes('.') && url.hostname !== 'localhost') return false;
	if (url.protocol === 'https:') return true;
	return url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname);
}

/** An origin that passed {@link isAllowedOrigin}. */
export type Origin = v.InferOutput<typeof originSchema>;

/** Validates an origin with {@link isAllowedOrigin} and brands it as an {@link Origin}. */
export const originSchema = v.pipe(
	v.string(),
	v.check(
		isAllowedOrigin,
		'expected a bare origin (no path, no trailing slash) over https, or over http on localhost'
	),
	v.brand('Origin')
);

/** The validated public configuration. */
export interface PublicConfiguration {
	/** The website's origin: invite links and the Android update feed point here. */
	readonly websiteOrigin: Origin;
	/** The origin of the streamx-api instance that serves every title, person and image. */
	readonly streamxApiBase: Origin;
	/** The origin of our backend Worker (watch-together rooms). */
	readonly backendOrigin: Origin;
}

const environmentSchema = v.object({
	PUBLIC_WEBSITE_ORIGIN: originSchema,
	PUBLIC_STREAMX_API_BASE: originSchema,
	PUBLIC_BACKEND_ORIGIN: originSchema
});

/**
 * Reads the public configuration from environment variables, as Vite's `loadEnv` returns them.
 *
 * @throws {Error} When a variable is missing or invalid. This only runs at build time, where a
 * bad configuration must stop the build, never ship.
 */
export function parsePublicConfiguration(
	variables: Readonly<Record<string, string | undefined>>
): PublicConfiguration {
	const result = v.safeParse(environmentSchema, variables);
	if (!result.success) {
		const problems = result.issues.map(
			(issue) => `${v.getDotPath(issue) ?? 'configuration'}: ${issue.message}`
		);
		throw new Error(`Invalid public configuration:\n${problems.join('\n')}`);
	}
	return {
		websiteOrigin: result.output.PUBLIC_WEBSITE_ORIGIN,
		streamxApiBase: result.output.PUBLIC_STREAMX_API_BASE,
		backendOrigin: result.output.PUBLIC_BACKEND_ORIGIN
	};
}
