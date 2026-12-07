/**
 * Checks telescope's requests from the page go only to the origins the content security policy
 * allows: the stream API, the subtitle service and TheIntroDB. A request elsewhere would be
 * refused by the policy in the app, so a change of service in telescope must change both.
 * @module
 */

import { findStreams, getSkipTimes, getSubtitles } from '@stargazing/telescope';
import { afterEach, expect, it, vi } from 'vitest';
import { TELESCOPE_ORIGINS } from './telescope-origins.ts';

afterEach(() => {
	vi.unstubAllGlobals();
});

it('calls only the allowed origins', async () => {
	const origins = new Set<string>();
	vi.stubGlobal('fetch', (input: string | URL | Request) => {
		const url = input instanceof Request ? input.url : input.toString();
		origins.add(new URL(url).origin);
		return Promise.resolve(new Response('{}', { status: 404 }));
	});
	const movie = { kind: 'movie', tmdbId: 27205 } as const;
	await findStreams(movie, { fetch: () => Promise.reject(new Error('no stream host')) });
	await getSubtitles(movie);
	await getSkipTimes(movie);
	expect([...origins].toSorted()).toEqual([...TELESCOPE_ORIGINS].toSorted());
});
