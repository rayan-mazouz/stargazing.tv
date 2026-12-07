/**
 * The content security policy of every page of the website. The website only shows its own
 * pages, styles, fonts and images, and loads nothing from another origin, so every directive
 * allows `'self'` at most. SvelteKit adds the hashes of the inline scripts it generates and
 * emits the policy as a `<meta>` tag in each page; `frame-ancestors` can't be set that way, so
 * `static/_headers` sends it as a header.
 * @module
 */

import type { Config } from '@sveltejs/kit/vite';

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
 * The directives of the policy, in the form SvelteKit's `csp` option takes (keywords without
 * their quotes). `connect-src 'self'` is for SvelteKit's own requests (the version check after
 * a failed navigation).
 */
export const CONTENT_SECURITY_POLICY_DIRECTIVES: CspDirectives = {
	'default-src': ['none'],
	'script-src': ['self'],
	'style-src': ['self'],
	'style-src-attr': ['unsafe-hashes', ROUTE_ANNOUNCER_STYLE_HASH],
	'connect-src': ['self'],
	'img-src': ['self'],
	'font-src': ['self'],
	'object-src': ['none'],
	'base-uri': ['none'],
	'form-action': ['none']
};
