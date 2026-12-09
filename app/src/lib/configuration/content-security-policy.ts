/**
 * The content security policy of every page, built from the public configuration, TMDB's
 * origins and the trailers' player, so the origins the app talks to and the origins the policy
 * allows can never drift. SvelteKit adds the hashes of the inline scripts and styles it
 * generates, and emits the policy as a `<meta>` tag in each page.
 * @module
 */

import type { Config } from '@sveltejs/kit/vite';
import { TMDB_API_ORIGIN, TMDB_IMAGE_ORIGIN } from '../catalog/tmdb-origins.ts';
import { TELESCOPE_ORIGINS } from '../streams/telescope-origins.ts';
import { YOUTUBE_EMBED_ORIGIN } from '../trailers/youtube-embed.ts';
import type { Origin, PublicConfiguration } from './public-configuration.ts';

/** The directives SvelteKit's `csp` option takes (the type isn't exported by name). */
type CspDirectives = NonNullable<NonNullable<Config['csp']>['directives']>;

/**
 * The hash of the one inline `style` attribute the app renders: the one on SvelteKit's route
 * announcer (`#svelte-announcer`, in `@sveltejs/kit/src/runtime/components/root.svelte`), the live
 * region that reads each new page's title to screen readers. `style-src-attr` allows exactly
 * that attribute and no other. The end-to-end suite fails on any policy violation, so a SvelteKit
 * update that changes the attribute is caught.
 */
export const ROUTE_ANNOUNCER_STYLE_HASH = 'sha256-S8qMpvofolR8Mpjy4kQvEm7m1q8clzU4dfDH0AmvZjo=';

/**
 * A host source of the policy: scheme, a dotted host name or `localhost`, and an optional port,
 * the shape SvelteKit's directive types accept.
 */
type HostSource = `${string}://${`${string}.${string}` | 'localhost'}${`:${number}` | ''}`;

/**
 * `origin` as a host source, under `scheme`. Every allowed origin's host is dotted or `localhost`
 * (see `isAllowedOrigin`), which is what lets the host be rebuilt in the typed shape.
 */
function hostSource(origin: Origin, scheme: string): HostSource {
	const url = new URL(origin);
	// SvelteKit types a port as `:${number}`, so it must be interpolated as a number.
	// eslint-disable-next-line @typescript-eslint/restrict-template-expressions -- see above
	const port = url.port === '' ? '' : (`:${Number(url.port)}` as const);
	if (url.hostname === 'localhost') return `${scheme}://localhost${port}` as const;
	const dot = url.hostname.indexOf('.');
	const label = url.hostname.slice(0, dot);
	const rest = url.hostname.slice(dot + 1);
	return `${scheme}://${label}.${rest}${port}` as const;
}

/** `origin` as a host source of the policy, under its own scheme. */
function httpSource(origin: Origin): HostSource {
	return hostSource(origin, new URL(origin).protocol.slice(0, -1));
}

/** The WebSocket origin served by the same host as `origin` (`wss:` for `https:`). */
export function webSocketOrigin(origin: Origin): HostSource {
	return hostSource(origin, new URL(origin).protocol === 'https:' ? 'wss' : 'ws');
}

/**
 * The directives of the policy, in the form SvelteKit's `csp` option takes (keywords without
 * their quotes). The player needs `'wasm-unsafe-eval'` (telescope runs its bundled `crush.wasm`),
 * telescope's services, `blob:` media (Media Source Extensions) and its own worker (hls.js's);
 * stream hosts are reached only through the same-origin stream proxy.
 */
export function contentSecurityPolicyDirectives(configuration: PublicConfiguration): CspDirectives {
	const { backendOrigin } = configuration;
	return {
		'default-src': ['none'],
		'script-src': ['self', 'wasm-unsafe-eval'],
		'style-src': ['self'],
		'style-src-attr': ['unsafe-hashes', ROUTE_ANNOUNCER_STYLE_HASH],
		'connect-src': [
			'self',
			TMDB_API_ORIGIN,
			...TELESCOPE_ORIGINS,
			httpSource(backendOrigin),
			webSocketOrigin(backendOrigin)
		],
		'img-src': ['self', TMDB_IMAGE_ORIGIN],
		'media-src': ['self', 'blob:'],
		'worker-src': ['self'],
		'font-src': ['self'],
		'frame-src': [YOUTUBE_EMBED_ORIGIN],
		'object-src': ['none'],
		'base-uri': ['none'],
		'form-action': ['none']
	};
}
