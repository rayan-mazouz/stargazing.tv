/**
 * Tests of Deneb and Spica and miaw.tv's API, over a fake host answering with replies recorded in
 * December 2026 (Spider-Man: Brand New Day's players and Sharecloudy file, Frieren S1E1's players,
 * miaw.tv's copy of Inception's file): the players read and left out, the one `/api/watch` both
 * providers share, the Sharecloudy page's playlist and miaw.tv's copy when its host is gone, and
 * an HEVC MP4 file described in a lookup.
 * @module
 */
import { describe, expect, it } from 'vitest';
import type { Media, ProviderReport } from '../src/index.ts';
import { fetchMiawPlayers, miawWatchUrl } from '../src/miaw.ts';
import { miawProviders, requestDenebReply } from '../src/miaw-providers.ts';
import { withOwnProviders } from '../src/own-providers.ts';
import { providerFailure } from '../src/provider-failure.ts';
import type { RequestReply } from '../src/provider-reply.ts';
import { sharedRequest } from '../src/shared-request.ts';
import { PLAYBACK_HEADERS, type StreamHostFetch } from '../src/stream-hosts.ts';
import { createStreamLookup } from '../src/streams.ts';
import { deferred, fakeStreamHost, fixtureBytes, fixtureText } from './helpers.ts';

const SPIDER_MAN: Media = { kind: 'movie', tmdbId: 969681 };
const WATCH = 'https://miaw.tv/api/watch/movie/969681';
const BLINK_FLUX =
	'https://miaw.tv/api/blink/v/eyJraW5kIjoibW92aWUiLCJ0bWRiSWQiOjk2OTY4MSwibGFuZ3VhZ2UiOiJ2ZiIsImV4cGlyZXNBdCI6MTc5NzQ3Njc4Mywibm9uY2UiOiJxc0V1U1JUaHU4cyIsIm5ldCI6ImhPcEZVMmNxekt3X2dPZU8ifQ.SIGNATURE';
const PLAYER_PAGE = 'https://miwav.net/iframe/acf16cc5';
const PLAYLIST = 'https://mi265724.miwav.net/files/aa/iRIV4zHHQhWfYvERxS4KYGgZi7MSQKo6EVs.m3u8';
const COPY = 'https://miaw.tv/api/miwav/hd/acf16cc5.m3u8';

const HOST = {
	[WATCH]: fixtureText('miaw-watch-spider-man.json'),
	[PLAYER_PAGE]: fixtureText('miwav-player-spider-man.html'),
	[PLAYLIST]: fixtureText('miwav-spider-man.m3u8')
};

function context(fetch: StreamHostFetch): Parameters<typeof miawProviders>[1] {
	return { fetch, episodePlace: undefined, title: undefined, runtime: undefined };
}

/** Asks one of miaw.tv's providers for Spider-Man on a host serving `files`. */
function ask(
	provider: string,
	files: Parameters<typeof fakeStreamHost>[0]
): ReturnType<RequestReply> {
	const host = fakeStreamHost(files);
	return miawProviders(SPIDER_MAN, context(host.fetch)).request(
		provider,
		SPIDER_MAN,
		AbortSignal.timeout(1000)
	);
}

describe('miaw.tv’s players', () => {
	it('asks for a movie by its TMDB id and an episode by its season and number', () => {
		expect(miawWatchUrl(SPIDER_MAN)).toBe(WATCH);
		expect(miawWatchUrl({ kind: 'episode', tmdbId: 96677, season: 1, episode: 2 })).toBe(
			'https://miaw.tv/api/watch/series/96677?season=1&episode=2'
		);
	});

	it('keeps the French BlinkFlux link and Sharecloudy file, with miaw.tv’s headers', async () => {
		const host = fakeStreamHost(HOST);
		expect(await fetchMiawPlayers(host.fetch, SPIDER_MAN, AbortSignal.timeout(1000))).toStrictEqual(
			{
				ok: true,
				value: { blinkFluxUrl: BLINK_FLUX, sharecloudyId: 'acf16cc5' }
			}
		);
		expect(host.requests).toStrictEqual([
			{ url: WATCH, headers: { ...PLAYBACK_HEADERS.miaw }, headerSet: 'miaw' }
		]);
	});

	it('leaves out the players of other hosts and versions', async () => {
		const frieren = { kind: 'episode', tmdbId: 209867, season: 1, episode: 1 } as const;
		const host = fakeStreamHost({
			[miawWatchUrl(frieren)]: fixtureText('miaw-watch-frieren-s1e1.json')
		});
		expect(await fetchMiawPlayers(host.fetch, frieren, AbortSignal.timeout(1000))).toStrictEqual({
			ok: true,
			value: { blinkFluxUrl: undefined, sharecloudyId: undefined }
		});
		const vostfr = fixtureText('miaw-watch-spider-man.json').replaceAll('"vf"', '"vostfr"');
		expect(
			await fetchMiawPlayers(
				fakeStreamHost({ [WATCH]: vostfr }).fetch,
				SPIDER_MAN,
				AbortSignal.timeout(1000)
			)
		).toStrictEqual({
			ok: true,
			value: { blinkFluxUrl: undefined, sharecloudyId: undefined }
		});
	});

	it('says why it has no players', async () => {
		const missing = {
			status: 404,
			body: '{"error":{"code":"not_found","message":"Film introuvable."}}'
		};
		expect(await ask('Deneb', { [WATCH]: missing })).toStrictEqual(
			providerFailure('notFound', 'miaw.tv/api/watch/movie/969681: HTTP 404')
		);
		expect(await ask('Deneb', { [WATCH]: 403 })).toStrictEqual(
			providerFailure('blocked', 'miaw.tv/api/watch/movie/969681: HTTP 403')
		);
		expect(await ask('Spica', { [WATCH]: '{"players":[]}' })).toStrictEqual(
			providerFailure(
				'outdated',
				'miaw.tv players: Invalid key: Expected "data" but received undefined at data'
			)
		);
	});
});

describe('Deneb', () => {
	it('answers BlinkFlux’s link as an MP4 file, French, with miaw.tv’s headers', () => {
		expect(requestDenebReply({ blinkFluxUrl: BLINK_FLUX, sharecloudyId: undefined })).toStrictEqual(
			{
				ok: true,
				value: {
					url: BLINK_FLUX,
					format: 'progressiveMp4',
					headerSet: 'miaw',
					captions: [],
					thumbnailsUrl: undefined,
					thumbnails: [],
					chaptersUrl: undefined,
					audio: undefined,
					language: 'fr',
					skipTimes: undefined,
					matchedByName: false
				}
			}
		);
		expect(requestDenebReply({ blinkFluxUrl: undefined, sharecloudyId: 'acf16cc5' })).toStrictEqual(
			providerFailure('notFound', 'miaw.tv has no BlinkFlux file of it')
		);
	});

	it('describes an HEVC file in a lookup, its index read through the link', async () => {
		const host = fakeStreamHost({
			[WATCH]: fixtureText('miaw-watch-spider-man.json'),
			[BLINK_FLUX]: fixtureBytes('progressive-hevc.mp4')
		});
		const family = miawProviders(SPIDER_MAN, context(host.fetch));
		const noStreamApi: RequestReply = () => expect.unreachable('the stream API is not asked');
		const lookup = createStreamLookup(
			family.providers.slice(0, 1),
			SPIDER_MAN,
			// The 13-second fixture, with a runtime that keeps it from being a placeholder.
			{ fetch: host.fetch, runtimeSeconds: 13 },
			withOwnProviders(noStreamApi, [family])
		);
		const reports: ProviderReport[] = [];
		for await (const report of lookup) reports.push(report);
		const [report] = reports;
		if (report?.status !== 'available') expect.unreachable(JSON.stringify(report));
		expect(report.provider).toBe('Deneb');
		expect(report.stream.language).toBe('fr');
		expect(report.stream.progressiveMp4?.url).toBe(BLINK_FLUX);
		expect(report.stream.variants.map(({ codecs }) => codecs)).toStrictEqual([
			'hvc1.1.6.L30.90,mp4a.40.2'
		]);
	});
});

describe('Spica', () => {
	it('answers the playlist the Sharecloudy page names, once it answers', async () => {
		const reply = await ask('Spica', HOST);
		if (!reply.ok) expect.unreachable(reply.reason);
		expect([
			reply.value.url,
			reply.value.format,
			reply.value.headerSet,
			reply.value.language
		]).toStrictEqual([PLAYLIST, 'hls', 'miaw', 'fr']);
	});

	it('falls back on miaw.tv’s copy when the named playlist’s host is gone', async () => {
		const reply = await ask('Spica', {
			...HOST,
			[PLAYLIST]: 502,
			[COPY]: fixtureText('miaw-sharecloudy-copy-inception.m3u8')
		});
		if (!reply.ok) expect.unreachable(reply.reason);
		expect(reply.value.url).toBe(COPY);
	});

	it('refuses a copy naming relative URIs, which a player would resolve against the link', async () => {
		expect(
			await ask('Spica', { ...HOST, [PLAYLIST]: 502, [COPY]: fixtureText('miwav-spider-man.m3u8') })
		).toStrictEqual(
			providerFailure('failed', 'miaw.tv’s copy of the Sharecloudy file names relative URIs')
		);
	});

	it('says why the Sharecloudy page gave nothing, when the copy can’t stand in', async () => {
		expect(await ask('Spica', { ...HOST, [PLAYER_PAGE]: 404 })).toStrictEqual(
			providerFailure('notFound', 'miwav.net/iframe/acf16cc5: HTTP 404')
		);
		expect(await ask('Spica', { ...HOST, [PLAYER_PAGE]: '<html>no player</html>' })).toStrictEqual(
			providerFailure('outdated', 'Sharecloudy player page names no HLS playlist')
		);
		const unavailable = fixtureText('miwav-player-unavailable.html');
		expect(await ask('Spica', { ...HOST, [PLAYER_PAGE]: unavailable })).toStrictEqual(
			providerFailure('notFound', 'Sharecloudy no longer has the file')
		);
		const frieren = fixtureText('miaw-watch-frieren-s1e1.json');
		expect(await ask('Spica', { [WATCH]: frieren })).toStrictEqual(
			providerFailure('notFound', 'miaw.tv has no Sharecloudy file of it')
		);
	});
});

describe('miaw.tv’s family', () => {
	it('shares one /api/watch request between Deneb and Spica', async () => {
		const host = fakeStreamHost(HOST);
		const family = miawProviders(SPIDER_MAN, context(host.fetch));
		expect(
			family.providers.map(({ name, language, tier }) => [name, language, tier])
		).toStrictEqual([
			['Deneb', 'fr', 2],
			['Spica', 'fr', 2]
		]);
		const signal = AbortSignal.timeout(1000);
		const [deneb, spica] = await Promise.all([
			family.request('Deneb', SPIDER_MAN, signal),
			family.request('Spica', SPIDER_MAN, signal)
		]);
		expect([deneb.ok, spica.ok]).toStrictEqual([true, true]);
		expect(host.requests.filter(({ url }) => url === WATCH)).toHaveLength(1);
	});

	it('is not asked for a special', () => {
		const special = { kind: 'episode', tmdbId: 96677, season: 0, episode: 1 } as const;
		expect(miawProviders(special, context(fakeStreamHost({}).fetch)).providers).toStrictEqual([]);
	});
});

describe('sharedRequest', () => {
	it('keeps the request going while a caller still waits, and aborts it once none does', async () => {
		const answer = deferred<string>();
		const signals: AbortSignal[] = [];
		const request = sharedRequest((signal) => {
			signals.push(signal);
			return answer.promise;
		});
		const first = new AbortController();
		const second = new AbortController();
		const firstCall = request(first.signal);
		const secondCall = request(second.signal);
		first.abort(new Error('first gave up'));
		await expect(firstCall).rejects.toThrow('first gave up');
		expect(signals.map(({ aborted }) => aborted)).toStrictEqual([false]);
		answer.resolve('players');
		expect(await secondCall).toBe('players');

		const never = deferred<string>();
		const abandoned = sharedRequest((signal) => {
			signals.push(signal);
			return never.promise;
		});
		const only = new AbortController();
		const call = abandoned(only.signal);
		only.abort(new Error('gave up'));
		await expect(call).rejects.toThrow('gave up');
		expect(signals[1]?.aborted).toBe(true);
	});
});
