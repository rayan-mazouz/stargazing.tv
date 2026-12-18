/**
 * Checks telescope's requests from the page go only to the origins the content security policy
 * allows: the stream API, the subtitle service, TheIntroDB and Castle's API (Rigel's); MegaPlay's
 * (Vega's), KissKH's (Capella's), Moviez's (Betelgeuse's) and miaw.tv's (Deneb's and Spica's) go
 * through the stream host fetch. A request elsewhere would be
 * refused by the policy in the app, so a change of service in telescope must change both.
 * @module
 */

import { CASTLE_API_URLS, findStreams, getSkipTimes, getSubtitles } from '@stargazing/telescope';
import { afterEach, expect, it, vi } from 'vitest';
import { CASTLE_API_ORIGINS, TELESCOPE_ORIGINS } from './telescope-origins.ts';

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
	// Spirited Away, an anime Vega is asked for, and with its names Rigel and Capella, and the
	// French-dubbed providers: MegaPlay's embed page and sources, KissKH's, Moviez's and miaw.tv's
	// APIs come through the stream host fetch (the stream proxy), never the page's.
	const movie = { kind: 'movie', tmdbId: 129 } as const;
	const title = { name: 'Spirited Away', originalName: undefined, year: 2001, countries: ['JP'] };
	const proxied: string[] = [];
	const embedPage = (url: string): Response => {
		proxied.push(new URL(url).origin);
		return new Response(
			`<div id="megaplay-player" data-id="1"></div><script>settings = { type: '${url.endsWith('/dub') ? 'dub' : 'sub'}' }</script>`
		);
	};
	const lookup = await findStreams(movie, {
		title,
		fetch: (url) => Promise.resolve(embedPage(url))
	});
	const reported: string[] = [];
	if (lookup.ok) for await (const report of lookup.value) reported.push(report.provider);
	expect(reported).toEqual(expect.arrayContaining(['Vega', 'Rigel', 'Capella']));
	expect(new Set(proxied)).toEqual(
		new Set([
			'https://megaplay.buzz',
			'https://kisskh.co',
			'https://api.moviez.ac',
			'https://miaw.tv'
		])
	);
	expect(CASTLE_API_ORIGINS).toEqual(CASTLE_API_URLS);
	await getSubtitles(movie);
	await getSkipTimes(movie);
	expect([...origins].toSorted()).toEqual([...TELESCOPE_ORIGINS].toSorted());
});
