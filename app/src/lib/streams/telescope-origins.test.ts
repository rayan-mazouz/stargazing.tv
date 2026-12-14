/**
 * Checks telescope's requests from the page go only to the origins the content security policy
 * allows: the stream API, the subtitle service and TheIntroDB; MegaPlay's (Vega's) go through the
 * stream host fetch. A request elsewhere would be refused by the policy in the app, so a change of
 * service in telescope must change both.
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
	// Spirited Away, an anime Vega is asked for: its embed page and its sources come through the
	// stream host fetch (the stream proxy), never the page's.
	const movie = { kind: 'movie', tmdbId: 129 } as const;
	const megaplay: string[] = [];
	const embedPage = (url: string): Response => {
		megaplay.push(new URL(url).origin);
		return new Response(
			`<div id="megaplay-player" data-id="1"></div><script>settings = { type: '${url.endsWith('/dub') ? 'dub' : 'sub'}' }</script>`
		);
	};
	const lookup = await findStreams(movie, { fetch: (url) => Promise.resolve(embedPage(url)) });
	const reported: string[] = [];
	if (lookup.ok) for await (const report of lookup.value) reported.push(report.provider);
	expect(reported).toContain('Vega');
	expect(new Set(megaplay)).toEqual(new Set(['https://megaplay.buzz']));
	await getSubtitles(movie);
	await getSkipTimes(movie);
	expect([...origins].toSorted()).toEqual([...TELESCOPE_ORIGINS].toSorted());
});
