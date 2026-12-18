/**
 * Tests of Betelgeuse and Moviez, over a fake host answering with pages and replies recorded in
 * December 2026 (Inception's player page and stream reply, Uqload's Spider-Man: Brand New Day
 * playlists): the player page's token and version, the one `POST`, each refusal's status, and a
 * whole lookup of a file with French and English renditions.
 * @module
 */
import { describe, expect, it } from 'vitest';
import type { Media, ProviderReport } from '../src/index.ts';
import { betelgeuseProviders, requestBetelgeuseReply } from '../src/betelgeuse.ts';
import { MOVIEZ_STREAM_URL, moviezPageUrl } from '../src/moviez.ts';
import { withOwnProviders } from '../src/own-providers.ts';
import { providerFailure } from '../src/provider-failure.ts';
import type { RequestReply } from '../src/provider-reply.ts';
import { PLAYBACK_HEADERS, type StreamHostFetch } from '../src/stream-hosts.ts';
import { createStreamLookup } from '../src/streams.ts';
import { fakeStreamHost, fixtureBytes, fixtureText, type FakeReply } from './helpers.ts';

const INCEPTION: Media = { kind: 'movie', tmdbId: 27205 };
const PAGE = 'https://api.moviez.ac/27205?lang=multi';
/** The token of the recorded page, which the stream request must carry. */
const TOKEN = 'bW92aWV8MjcyMDV8MHwwfHZmfDE3OTc0NzA0OTM.EZkOvjCTJ6gHFHvt2b8IcrWz';
const PLAYLIST =
	'https://strm1.uqload.vc/hls2/03/01818/07aw8u3guo4s_n/master.m3u8?t=TOKEN&s=1797468405&e=14400&v=&i=0.0&sp=0';

const HOST = {
	[PAGE]: fixtureText('moviez-page-inception.html'),
	[MOVIEZ_STREAM_URL]: fixtureText('moviez-stream-inception.json')
};

function context(fetch: StreamHostFetch): Parameters<typeof betelgeuseProviders>[1] {
	return { fetch, episodePlace: undefined, title: undefined, runtime: undefined };
}

/** Asks Betelgeuse for Inception on a host serving `files`. */
function ask(
	files: Parameters<typeof fakeStreamHost>[0]
): ReturnType<typeof requestBetelgeuseReply> {
	return requestBetelgeuseReply(INCEPTION, fakeStreamHost(files).fetch, AbortSignal.timeout(1000));
}

describe('moviezPageUrl', () => {
	it('names a movie by its TMDB id and an episode by its season and number', () => {
		expect(moviezPageUrl(INCEPTION)).toBe(PAGE);
		expect(moviezPageUrl({ kind: 'episode', tmdbId: 96677, season: 1, episode: 2 })).toBe(
			'https://api.moviez.ac/serie/96677/1/2?lang=multi'
		);
	});
});

describe('Betelgeuse', () => {
	it('reads the page’s token, then POSTs it for the playlist, with Moviez’s headers', async () => {
		const host = fakeStreamHost(HOST);
		const reply = await requestBetelgeuseReply(INCEPTION, host.fetch, AbortSignal.timeout(1000));
		if (!reply.ok) expect.unreachable(reply.reason);
		expect(reply.value).toStrictEqual({
			url: PLAYLIST,
			format: 'hls',
			headerSet: 'moviez',
			captions: [],
			thumbnailsUrl: undefined,
			thumbnails: [],
			chaptersUrl: undefined,
			audio: undefined,
			language: 'fr',
			skipTimes: undefined,
			matchedByName: false
		});
		const headers = { ...PLAYBACK_HEADERS.moviez };
		expect(host.requests).toStrictEqual([
			{ url: PAGE, headers, headerSet: 'moviez' },
			{ url: MOVIEZ_STREAM_URL, headers, headerSet: 'moviez', body: `{"t":"${TOKEN}"}` }
		]);
	});

	it('takes a page’s multi version, and nothing without the French dub', async () => {
		// As Moviez writes it, in JSON; the fixture's has the formatter's quotes.
		const json = `<script>window.P2 = {"lang": "multi", "subs": 0, "t": "${TOKEN}"};</script>`;
		const multi = await ask({ ...HOST, [PAGE]: json });
		expect(multi.ok).toBe(true);
		const page = fixtureText('moviez-page-inception.html');
		expect(page).toContain("lang: 'vf'");
		const original = await ask({
			...HOST,
			[PAGE]: page.replace("lang: 'vf'", "lang: 'vostfr'")
		});
		expect(original).toStrictEqual(
			providerFailure('notFound', 'Moviez has no French version of it (only "vostfr")')
		);
	});

	it('tells a title Moviez lacks from one it is preparing and from a page it can’t read', async () => {
		expect(
			await ask({ [PAGE]: { status: 404, body: fixtureText('moviez-page-not-found.html') } })
		).toStrictEqual(providerFailure('notFound', 'Moviez does not have it'));
		expect(await ask({ [PAGE]: fixtureText('moviez-page-encoding.html') })).toStrictEqual(
			providerFailure('failed', 'Moviez is still preparing its file')
		);
		expect(await ask({ [PAGE]: '<html>a new page</html>' })).toStrictEqual(
			providerFailure('outdated', 'Moviez page has no player configuration')
		);
		expect(await ask({ [PAGE]: 403 })).toStrictEqual(
			providerFailure('blocked', 'api.moviez.ac/27205: HTTP 403')
		);
	});

	it('says why the stream request was refused', async () => {
		const answer = (reply: string | FakeReply): ReturnType<typeof ask> =>
			ask({ ...HOST, [MOVIEZ_STREAM_URL]: reply });
		expect(await answer({ status: 401, body: '{"error":"expired"}' })).toStrictEqual(
			providerFailure('failed', 'Moviez stream request: HTTP 401: expired')
		);
		expect(await answer({ status: 403, body: '{"error":"forbidden"}' })).toStrictEqual(
			providerFailure('blocked', 'Moviez stream request: HTTP 403: forbidden')
		);
		expect(await answer({ status: 502, body: 'Bad Gateway' })).toStrictEqual(
			providerFailure('failed', 'Moviez stream request: HTTP 502')
		);
		expect(await answer('{"hls":"http://strm1.uqload.vc/master.m3u8"}')).toStrictEqual(
			providerFailure('outdated', 'Moviez stream reply: expected an https: URL at hls')
		);
		expect(await answer('{"hls":"https://strm1.uqload.vc/v.mp4"}')).toStrictEqual(
			providerFailure('outdated', 'Moviez stream is not an HLS playlist: strm1.uqload.vc/v.mp4')
		);
	});

	it('is asked for anything but a special, as a French tier-two provider', () => {
		const host = fakeStreamHost({});
		expect(betelgeuseProviders(INCEPTION, context(host.fetch)).providers).toStrictEqual([
			{
				name: 'Betelgeuse',
				supports4k: false,
				siteStatus: 'ok',
				audio: undefined,
				versionOf: undefined,
				language: 'fr',
				tier: 2
			}
		]);
		const special = { kind: 'episode', tmdbId: 96677, season: 0, episode: 1 } as const;
		expect(betelgeuseProviders(special, context(host.fetch)).providers).toStrictEqual([]);
	});

	it('describes a multi file in a lookup: its qualities, and French and English renditions', async () => {
		const master =
			'https://strm5.uqload.vc/hls2/01/05841/qsmsv63agueg_,l,n,h,.urlset/master.m3u8?t=TOKEN';
		const tokens = 't=TOKEN&s=1797465556&e=14400&v=&i=0.0&sp=0&fr=qsmsv63agueg';
		const files = 'https://strm5.uqload.vc/hls2/01/05841/qsmsv63agueg_h';
		const host = fakeStreamHost({
			[PAGE]: fixtureText('moviez-page-inception.html'),
			[MOVIEZ_STREAM_URL]: JSON.stringify({ hls: master }),
			[master]: fixtureText('uqload-spider-man-master.m3u8'),
			[`${files}/index-v1-a1.m3u8?${tokens}`]: fixtureText('uqload-spider-man-800p.m3u8'),
			[`${files}/seg-1-v1-a1.ts?${tokens}`]: fixtureBytes('uqload-segment-head.bin')
		});
		const family = betelgeuseProviders(INCEPTION, context(host.fetch));
		const noStreamApi: RequestReply = () => expect.unreachable('the stream API is not asked');
		const lookup = createStreamLookup(
			family.providers,
			INCEPTION,
			{ fetch: host.fetch, runtimeSeconds: 150 },
			withOwnProviders(noStreamApi, [family])
		);
		const reports: ProviderReport[] = [];
		for await (const report of lookup) reports.push(report);
		const [report] = reports;
		if (report?.status !== 'available') expect.unreachable(JSON.stringify(report));
		const stream = report.stream;
		expect(stream.language).toBe('fr');
		expect(stream.headerSet).toBe('moviez');
		expect(stream.container).toBe('mpegTs');
		// The master playlist declares them: 1920×800, 1724×720 and 864×360, H.264 High and AAC-LC.
		expect(stream.variants.map(({ width, height }) => [width, height])).toStrictEqual([
			[1920, 800],
			[1724, 720],
			[864, 360]
		]);
		expect(
			stream.audioRenditions.map(({ language, name, isDefault }) => [language, name, isDefault])
		).toStrictEqual([
			['fr', 'Français', true],
			['en', 'English', false]
		]);
		expect(host.requests.every(({ headerSet }) => headerSet === 'moviez')).toBe(true);
	});
});
