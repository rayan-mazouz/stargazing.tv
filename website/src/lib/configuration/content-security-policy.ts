/**
 * The content security policy of every page of the website. The website only shows its own
 * pages, styles, fonts and images, and loads nothing from another origin: every directive allows
 * `'self'` at most, except `connect-src`, which also allows the download origin, where the
 * download page reads an invite code's pointer and the release manifest. The policy is built from
 * the configuration (`PUBLIC_DOWNLOAD_ORIGIN`), so the two can't drift. SvelteKit adds the hashes
 * of the inline scripts it generates and emits the policy as a `<meta>` tag in each page;
 * `frame-ancestors` can't be set that way, so `static/_headers` sends it as a header.
 * @module
 */

import type { Config } from '@sveltejs/kit/vite';
import type { DownloadOrigin } from './website-configuration.ts';

/** The directives SvelteKit's `csp` option takes (the type isn't exported by name). */
type CspDirectives = NonNullable<NonNullable<Config['csp']>['directives']>;

/**
 * The hash of the one inline `style` attribute the website renders: the one on SvelteKit's route
 * announcer (`#svelte-announcer`, in `@sveltejs/kit/src/runtime/components/root.svelte`), the live
 * region that reads each new page's title to screen readers after a navigation.
 * `style-src-attr` allows exactly that attribute and no other. The end-to-end suite fails on any
 * policy violation, so a SvelteKit update that changes the attribute is caught.
 */
export const ROUTE_ANNOUNCER_STYLE_HASH = 'sha256-S8qMpvofolR8Mpjy4kQvEm7m1q8clzU4dfDH0AmvZjo=';

/**
 * `origin` as a host source of the policy, in the shape SvelteKit's directive types accept (a
 * dotted host, its port kept).
 *
 * @throws {Error} When its host has no dot: a download origin is always a public domain, so the
 * build stops on a configuration that isn't one.
 */
function downloadSource(origin: DownloadOrigin): `https://${string}.${string}` {
	const { host } = new URL(origin);
	const dot = host.indexOf('.');
	if (dot <= 0) throw new Error(`The download origin's host is not a domain: ${origin}`);
	return `https://${host.slice(0, dot)}.${host.slice(dot + 1)}`;
}

/**
 * The directives of the policy, in the form SvelteKit's `csp` option takes (keywords without
 * their quotes), for the download bucket at `downloadOrigin`. `connect-src 'self'` is for
 * SvelteKit's own requests (the version check after a failed navigation).
 */
export function contentSecurityPolicyDirectives(downloadOrigin: DownloadOrigin): CspDirectives {
	return {
		'default-src': ['none'],
		'script-src': ['self'],
		'style-src': ['self'],
		'style-src-attr': ['unsafe-hashes', ROUTE_ANNOUNCER_STYLE_HASH],
		'connect-src': ['self', downloadSource(downloadOrigin)],
		'img-src': ['self'],
		'font-src': ['self'],
		'object-src': ['none'],
		'base-uri': ['none'],
		'form-action': ['none']
	};
}
