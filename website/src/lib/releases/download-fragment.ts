/**
 * The download page's address fragment, `/download#code=…&platform=…`: a link that carries an
 * invite code (the page's shareable link), a platform (the short links, such as `/apk`), or both.
 * The code travels in the fragment, never in a query string: browsers never send a fragment, so
 * it never reaches a server or its logs. Both parts are optional, read as form-encoded pairs;
 * an unknown platform is ignored.
 * @module
 */

import * as v from 'valibot';
import type { Platform } from '@stargazing/releases/release-manifest';

const platformSchema = v.picklist(['windows', 'macos', 'linux', 'android']);

/** What a fragment carries. */
export interface DownloadFragment {
	/** The invite code, as written in the link (not yet normalized). */
	readonly code: string | undefined;
	/** The platform to offer first. */
	readonly platform: Platform | undefined;
}

/**
 * Reads `hash` (`location.hash`, with or without its `#`).
 *
 * @example
 * parseDownloadFragment('#code=night-sky&platform=android');
 * // { code: 'night-sky', platform: 'android' }
 */
export function parseDownloadFragment(hash: string): DownloadFragment {
	const parameters = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
	const code = parameters.get('code') ?? undefined;
	const platform = v.safeParse(platformSchema, parameters.get('platform'));
	return {
		code: code === undefined || code.trim() === '' ? undefined : code,
		platform: platform.success ? platform.output : undefined
	};
}

/**
 * The fragment of a link that carries `code` (and `platform`, when given), with its `#`.
 *
 * @example
 * downloadFragment('night sky'); // '#code=night+sky'
 */
export function downloadFragment(code: string, platform?: Platform): string {
	const parameters = new URLSearchParams({ code });
	if (platform !== undefined) parameters.set('platform', platform);
	return `#${parameters.toString()}`;
}
