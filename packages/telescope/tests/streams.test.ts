/**
 * Tests of the stream lookup over the providers' recorded playlists, init segments and
 * segments, served by a fake stream host: what each stream is described as (the best variant's
 * probed codecs and separate audio included), placeholders, every failure status, the order and
 * timing of reports, aborting, and the order of streams.
 * @module
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	compareStreams,
	findStreams,
	PLAYBACK_HEADERS,
	PROVIDER_TIMEOUT_MS,
	TIER_TWO_PROVIDER_TIMEOUT_MS,
	type Media,
	type ProviderReport,
	type Stream
} from '../src/index.ts';
import {
	providerFailure,
	type ProviderFailure,
	type ProviderResult
} from '../src/provider-failure.ts';
import type { ProviderReply } from '../src/provider-reply.ts';
import type { Provider } from '../src/stream-api.ts';
import { createStreamLookup, isPlaceholder } from '../src/streams.ts';
import {
	deferred,
	fakeStreamHost,
	fixtureBytes,
	fixtureText,
	FRENCH_PROVIDERS,
	untilAborted,
	type Deferred
} from './helpers.ts';

const INCEPTION: Media = { kind: 'movie', tmdbId: 27205 };
const LIGHT = 'https://lightspeed.st/hls/inception/';
const NEBULA = 'https://nebula.bright67.online/hls/inception/';
const SQUID_GAME = 'https://nebula.bright67.online/hls/squid-game/';
const POLARIS = 'https://erebus.cursed.st/playlists/movie/27205/1080p.m3u8?token=TOKEN';
const POLARIS_SEGMENTS =
	'https://p16-oec-general-useast5.ttcdn-us.com/obj/tos-useast5-i-omjb5zjo8w-tx/';
const POLARIS_SEGMENT = `${POLARIS_SEGMENTS}7fafad340db845c39b0811c12d90748f`;
/**
 * The playlist's segments the lookup checks too, of its 15: the 4th, 7th, 9th (rounded from 8.4),
 * 12th and 15th.
 */
const POLARIS_SAMPLES = [
	'c84469663c454957b62a867ee2946b4a',
	'2fcb2e08459442bfab34055d0ac9c86e',
	'4aa792116e2641eeb31350bed3e70539',
	'bc68d342a26247269d8ce722c6ab4541',
	'6e5e6f0324114d7e8c735662ce4f6863'
].map((name) => `${POLARIS_SEGMENTS}${name}`);

const HOSTS = {
	[`${LIGHT}master.m3u8`]: fixtureText('light-master.m3u8'),
	[`${LIGHT}2160p/playlist.m3u8`]: fixtureText('light-1080p.m3u8'),
	[`${LIGHT}2160p/init.png`]: fixtureBytes('light-1080p-init.mp4'),
	[`${NEBULA}master.m3u8`]: fixtureText('nebula-master.m3u8'),
	[`${NEBULA}1080p/playlist.jpg`]: fixtureText('nebula-1080p.m3u8'),
	[`${NEBULA}1080p/init.mp4`]: fixtureBytes('nebula-init.mp4'),
	[`${SQUID_GAME}master.m3u8`]: fixtureText('nebula-squid-game-master.m3u8'),
	[`${SQUID_GAME}1080p/playlist.jpg`]: fixtureText('nebula-squid-game-1080p.m3u8'),
	[`${SQUID_GAME}1080p/init.mp4`]: fixtureBytes('nebula-squid-game-1080p-init.mp4'),
	[`${SQUID_GAME}audio/1/playlist.jpg`]: fixtureText('nebula-squid-game-audio.m3u8'),
	[`${SQUID_GAME}audio/1/init.mp4`]: fixtureBytes('nebula-squid-game-audio-init.mp4'),
	[POLARIS]: fixtureText('polaris.m3u8'),
	[POLARIS_SEGMENT]: fixtureBytes('polaris-segment-head.bin'),
	...Object.fromEntries(
		POLARIS_SAMPLES.map((url) => [url, fixtureBytes('polaris-segment-head.bin')])
	)
};

afterEach(() => {
	vi.useRealTimers();
});

/** A provider the site lists, with the given status. */
function provider(name: string, siteStatus = 'ok', tier: 1 | 2 = 1): Provider {
	return {
		name,
		supports4k: false,
		siteStatus,
		audio: undefined,
		versionOf: undefined,
		language: undefined,
		tier
	};
}

/** A successful provider reply with only a playlist. */
function reply(url: string): ProviderResult<ProviderReply> {
	return {
		ok: true,
		value: {
			url,
			format: 'hls',
			headerSet: 'cinejoy',
			captions: [],
			thumbnailsUrl: undefined,
			thumbnails: [],
			chaptersUrl: undefined,
			audio: undefined,
			language: undefined,
			skipTimes: undefined,
			matchedByName: false
		}
	};
}

/** Runs a lookup to the end and returns its reports by provider. */
async function lookUp(
	providers: readonly Provider[],
	playlists: Readonly<Record<string, string | ProviderReply | ProviderFailure>>,
	hosts: Parameters<typeof fakeStreamHost>[0] = HOSTS,
	runtimeSeconds?: number
): Promise<Map<string, ProviderReport>> {
	const options = {
		fetch: fakeStreamHost(hosts).fetch,
		...(runtimeSeconds === undefined ? {} : { runtimeSeconds })
	};
	const lookup = createStreamLookup(providers, INCEPTION, options, (name) => {
		const answer = playlists[name];
		if (answer === undefined) expect.unreachable(`unexpected provider ${name}`);
		if (typeof answer === 'string') return Promise.resolve(reply(answer));
		return Promise.resolve('ok' in answer ? answer : { ok: true, value: answer });
	});
	const reports = new Map<string, ProviderReport>();
	for await (const report of lookup) reports.set(report.provider, report);
	return reports;
}

/** The next report of a lookup, or `undefined` once it has ended. */
async function nextReport(
	iterator: AsyncIterator<ProviderReport>
): Promise<ProviderReport | undefined> {
	const result = await iterator.next();
	return result.done === true ? undefined : result.value;
}

/** The stream of an `available` report; fails the test on any other. */
function streamOf(report: ProviderReport | undefined): Stream {
	if (report?.status !== 'available') expect.unreachable(JSON.stringify(report));
	return report.stream;
}

describe('stream lookup', () => {
	it("describes Light's stream: fMP4, 4K first, separate audio", async () => {
		const reports = await lookUp([provider('Light')], { Light: `${LIGHT}master.m3u8` });
		const stream = streamOf(reports.get('Light'));
		expect(stream.url).toBe(`${LIGHT}master.m3u8`);
		expect(stream.headerSet).toBe('cinejoy');
		expect(stream.variants.map((variant) => variant.height)).toStrictEqual([2160, 1080, 720, 360]);
		// Declared codecs are kept as they are: Light's are right.
		expect(stream.variants.map((variant) => variant.codecs)).toStrictEqual([
			'hvc1.2.4.L153.B0,mp4a.40.2',
			'avc1.640028,mp4a.40.2',
			'avc1.64001F,mp4a.40.2',
			'avc1.4D001E,mp4a.40.2'
		]);
		expect(
			stream.audioRenditions.map((rendition) => [rendition.url, rendition.codec])
		).toStrictEqual([[`${LIGHT}audio-en/playlist.m3u8`, undefined]]);
		expect(stream.container).toBe('fragmentedMp4');
		expect(stream.segmentsWrappedInPng).toBe(false);
		expect(stream.encryption).toBeUndefined();
		expect(stream.byteRangeSegments).toBe(false);
		expect(stream.duration).toBeCloseTo(120.036584, 9);
		// Every codec is declared: nothing is probed.
		expect(stream.probedVariantUrl).toBeUndefined();
	});

	it("describes Nebula's stream: fMP4, the best variant probed from its init segment", async () => {
		const reports = await lookUp([provider('Nebula')], { Nebula: `${NEBULA}master.m3u8` });
		const stream = streamOf(reports.get('Nebula'));
		expect(stream.variants).toStrictEqual([
			{
				url: `${NEBULA}1080p/playlist.jpg`,
				width: 2592,
				height: 1080,
				bandwidth: 4692000,
				codecs: 'avc1.4d4032,mp4a.40.2',
				hdr: false,
				frameRate: 23.976,
				audioGroup: undefined
			},
			{
				url: `${NEBULA}720p/playlist.jpg`,
				width: 1280,
				height: 720,
				bandwidth: 2628000,
				codecs: undefined,
				hdr: false,
				frameRate: undefined,
				audioGroup: undefined
			}
		]);
		expect(stream.probedVariantUrl).toBe(`${NEBULA}1080p/playlist.jpg`);
		expect(stream.audioRenditions).toStrictEqual([]);
		expect(stream.container).toBe('fragmentedMp4');
		expect(stream.segmentsWrappedInPng).toBe(false);
	});

	it("probes the default audio rendition of Nebula's streams with separate audio", async () => {
		const reports = await lookUp([provider('Nebula')], { Nebula: `${SQUID_GAME}master.m3u8` });
		const stream = streamOf(reports.get('Nebula'));
		expect(
			stream.variants.map((variant) => [variant.codecs, variant.width, variant.height])
		).toStrictEqual([
			['avc1.640028,mp4a.40.2', 1920, 1080],
			[undefined, 1280, 720]
		]);
		expect(
			stream.audioRenditions.map((rendition) => [
				rendition.name,
				rendition.codec,
				rendition.channels
			])
		).toStrictEqual([
			['KOR (5.1)', undefined, undefined],
			['English (5.1)', 'mp4a.40.2', 2]
		]);
	});

	it('leaves the codecs unknown, the stream still available, when probing fails', async () => {
		const statusAndCodecs = async (hosts: Parameters<typeof fakeStreamHost>[0], master: string) => {
			const stream = streamOf(
				(await lookUp([provider('Nebula')], { Nebula: master }, { ...HOSTS, ...hosts })).get(
					'Nebula'
				)
			);
			expect(stream.probedVariantUrl).toBe(stream.variants[0]?.url);
			return stream.variants.map((variant) => [variant.codecs, variant.width]);
		};
		// The separate audio is refused: the video is known, not every codec.
		expect(
			await statusAndCodecs({ [`${SQUID_GAME}audio/1/init.mp4`]: 403 }, `${SQUID_GAME}master.m3u8`)
		).toStrictEqual([
			[undefined, 1920],
			[undefined, 1280]
		]);
		// An init segment whose boxes can't be read: the variant stays as declared.
		const truncated = fixtureBytes('nebula-init.mp4').subarray(0, 700);
		expect(
			await statusAndCodecs({ [`${NEBULA}1080p/init.mp4`]: truncated }, `${NEBULA}master.m3u8`)
		).toStrictEqual([
			[undefined, 1920],
			[undefined, 1280]
		]);
	});

	it("describes Polaris's stream: one media playlist of PNG-wrapped MPEG-TS, probed", async () => {
		const stream = streamOf(
			(await lookUp([provider('Polaris')], { Polaris: POLARIS })).get('Polaris')
		);
		expect(stream.variants).toStrictEqual([
			{
				url: POLARIS,
				width: 1920,
				height: 1080,
				bandwidth: undefined,
				codecs: 'avc1.4d4028,mp4a.40.2',
				hdr: false,
				frameRate: undefined,
				audioGroup: undefined
			}
		]);
		expect(stream.probedVariantUrl).toBe(POLARIS);
		expect(stream.container).toBe('mpegTs');
		expect(stream.segmentsWrappedInPng).toBe(true);
		expect(stream.duration).toBe(120);
	});

	it('sends only the playback headers to stream hosts, never a range', async () => {
		const host = fakeStreamHost(HOSTS);
		const lookup = createStreamLookup([provider('Nebula')], INCEPTION, { fetch: host.fetch }, () =>
			Promise.resolve(reply(`${NEBULA}master.m3u8`))
		);
		for await (const report of lookup) streamOf(report);
		expect(host.requests).toStrictEqual([
			{ url: `${NEBULA}master.m3u8`, headers: PLAYBACK_HEADERS.cinejoy, headerSet: 'cinejoy' },
			{
				url: `${NEBULA}1080p/playlist.jpg`,
				headers: PLAYBACK_HEADERS.cinejoy,
				headerSet: 'cinejoy'
			},
			{ url: `${NEBULA}1080p/init.mp4`, headers: PLAYBACK_HEADERS.cinejoy, headerSet: 'cinejoy' }
		]);
	});

	it('reports a stream whose host lost segments, the first or one of those it checks', async () => {
		// Polaris's CDN answers a file it lost with a 72-byte WebP image and a 200.
		const lost = fixtureBytes('polaris-lost-segment.webp');
		for (const segment of [POLARIS_SEGMENT, ...POLARIS_SAMPLES]) {
			const reports = await lookUp(
				[provider('Polaris')],
				{ Polaris: POLARIS },
				{
					...HOSTS,
					[segment]: lost
				}
			);
			expect(reports.get('Polaris')).toStrictEqual({
				provider: 'Polaris',
				status: 'failed',
				reason: 'its host no longer has some of its segments'
			});
		}
	});

	it("reads only a segment's first bytes, then cancels the rest of the file", async () => {
		const host = fakeStreamHost(HOSTS);
		let cancelled = false;
		// The recorded first 8 KiB, then a host still sending the rest of the file.
		const wholeFile = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(fixtureBytes('polaris-segment-head.bin'));
			},
			pull: () => new Promise<void>(() => undefined),
			cancel() {
				cancelled = true;
			}
		});
		const fetch: typeof host.fetch = (url, init) =>
			url === POLARIS_SEGMENT ? Promise.resolve(new Response(wholeFile)) : host.fetch(url, init);
		const lookup = createStreamLookup([provider('Polaris')], INCEPTION, { fetch }, () =>
			Promise.resolve(reply(POLARIS))
		);
		for await (const report of lookup) expect(streamOf(report).container).toBe('mpegTs');
		expect(cancelled).toBe(true);
	});

	it("reads only the file's start, for its container, when the init segment lies further in", async () => {
		const playlist = fixtureText('nebula-1080p.m3u8').replace(
			'#EXT-X-MAP:URI="init.mp4"',
			'#EXT-X-MAP:URI="init.mp4",BYTERANGE="1535@4096"'
		);
		const host = fakeStreamHost({ ...HOSTS, [`${NEBULA}1080p/playlist.jpg`]: playlist });
		const lookup = createStreamLookup([provider('Nebula')], INCEPTION, { fetch: host.fetch }, () =>
			Promise.resolve(reply(`${NEBULA}master.m3u8`))
		);
		let stream: Stream | undefined;
		for await (const report of lookup) stream = streamOf(report);
		expect(stream?.container).toBe('fragmentedMp4');
		// Probing it again would fail the same way: it counts as probed.
		expect(stream?.probedVariantUrl).toBe(`${NEBULA}1080p/playlist.jpg`);
		expect(stream?.variants.map((variant) => [variant.codecs, variant.width])).toStrictEqual([
			[undefined, 1920],
			[undefined, 1280]
		]);
		expect(host.requests.at(-1)).toStrictEqual({
			url: `${NEBULA}1080p/init.mp4`,
			headers: PLAYBACK_HEADERS.cinejoy,
			headerSet: 'cinejoy'
		});
	});

	it("reports Nebula's placeholder video as unreleased", async () => {
		const hosts = {
			...HOSTS,
			[`${NEBULA}1080p/playlist.jpg`]: fixtureText('nebula-placeholder.m3u8')
		};
		const reports = await lookUp([provider('Nebula')], { Nebula: `${NEBULA}master.m3u8` }, hosts);
		expect(reports.get('Nebula')).toStrictEqual({
			provider: 'Nebula',
			status: 'unreleased',
			reason: 'the stream is a 60 s placeholder, not the title'
		});
	});

	it('tells a placeholder from short content by the runtime', async () => {
		const hosts = {
			...HOSTS,
			[`${NEBULA}1080p/playlist.jpg`]: fixtureText('nebula-placeholder.m3u8')
		};
		const statusWith = async (runtimeSeconds: number): Promise<string | undefined> => {
			const reports = await lookUp(
				[provider('Nebula')],
				{ Nebula: `${NEBULA}master.m3u8` },
				hosts,
				runtimeSeconds
			);
			return reports.get('Nebula')?.status;
		};
		// The 60-second placeholder, for a 148-minute movie.
		expect(await statusWith(148 * 60)).toBe('unreleased');
		// The same 60 seconds, for a one-minute short.
		expect(await statusWith(60)).toBe('available');
	});

	it("carries the captions, thumbnails, chapters, audio and skip times of the provider's reply", async () => {
		const caption = {
			url: `${LIGHT}subtitles/sub-en-sdh.vtt`,
			language: 'en',
			label: 'sub-en-sdh',
			format: 'vtt',
			hearingImpaired: true
		} as const;
		const skipTimes = { intro: [{ start: 0, end: 90 }], recap: [], outro: [], preview: [] };
		const answer: ProviderReply = {
			url: `${LIGHT}master.m3u8`,
			format: 'hls',
			headerSet: 'cinejoy',
			captions: [caption],
			thumbnailsUrl: `${LIGHT}thumbnails/thumbnails.vtt`,
			thumbnails: [],
			chaptersUrl: `${LIGHT}chapters.vtt`,
			audio: 'original',
			language: undefined,
			skipTimes,
			matchedByName: false
		};
		const stream = streamOf((await lookUp([provider('Light')], { Light: answer })).get('Light'));
		expect(stream.captions).toStrictEqual([caption]);
		expect(stream.thumbnailsUrl).toBe(`${LIGHT}thumbnails/thumbnails.vtt`);
		expect(stream.chaptersUrl).toBe(`${LIGHT}chapters.vtt`);
		expect(stream.audio).toBe('original');
		expect(stream.skipTimes).toStrictEqual(skipTimes);
	});

	it('reports each kind of failure', async () => {
		const hosts = {
			...HOSTS,
			'https://blocked.example/master.m3u8': 403,
			'https://broken.example/master.m3u8': 500,
			'https://html.example/master.m3u8': '<html></html>'
		};
		const reports = await lookUp(
			[
				provider('Missing'),
				provider('Blocked'),
				provider('Broken'),
				provider('Html'),
				provider('Down', 'maintenance')
			],
			{
				Missing: providerFailure('notFound', 'Not Found'),
				Blocked: 'https://blocked.example/master.m3u8',
				Broken: 'https://broken.example/master.m3u8',
				Html: 'https://html.example/master.m3u8'
			},
			hosts
		);
		const statuses = Object.fromEntries(
			[...reports].map(([name, report]) => [
				name,
				report.status === 'available' ? 'available' : `${report.status}: ${report.reason}`
			])
		);
		expect(statuses).toStrictEqual({
			Missing: 'notFound: Not Found',
			Blocked: 'blocked: host refused blocked.example/master.m3u8 (HTTP 403)',
			Broken: 'failed: broken.example/master.m3u8: HTTP 500',
			Html: 'outdated: html.example/master.m3u8 is not an HLS playlist',
			Down: 'failed: marked "maintenance" by the site'
		});
	});

	it('yields each report as soon as it is known, in the order they finish', async () => {
		const answers = new Map<string, Deferred<ProviderResult<ProviderReply>>>([
			['Light', deferred()],
			['Nebula', deferred()],
			['Polaris', deferred()]
		]);
		const answer = (name: string): Deferred<ProviderResult<ProviderReply>> =>
			answers.get(name) ?? expect.unreachable(name);
		const lookup = createStreamLookup(
			[provider('Light'), provider('Nebula'), provider('Polaris')],
			INCEPTION,
			{ fetch: fakeStreamHost(HOSTS).fetch },
			(name) => answer(name).promise
		);
		const iterator = lookup[Symbol.asyncIterator]();
		const first = nextReport(iterator);
		answer('Polaris').resolve(reply(POLARIS));
		expect((await first)?.provider).toBe('Polaris');
		const second = nextReport(iterator);
		answer('Nebula').resolve(providerFailure('notFound', 'Not Found'));
		expect((await second)?.status).toBe('notFound');
		const third = nextReport(iterator);
		answer('Light').resolve(reply(`${LIGHT}master.m3u8`));
		expect((await third)?.provider).toBe('Light');
		expect((await iterator.next()).done).toBe(true);
	});

	it('gives up on a provider after PROVIDER_TIMEOUT_MS', async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		const lookup = createStreamLookup([provider('Slow')], INCEPTION, {}, (_name, _media, signal) =>
			untilAborted(signal)
		);
		const next = lookup[Symbol.asyncIterator]().next();
		vi.advanceTimersByTime(PROVIDER_TIMEOUT_MS);
		expect((await next).value).toStrictEqual({
			provider: 'Slow',
			status: 'failed',
			reason: 'no answer within 15 s'
		});
	});

	it('gives a tier-two provider TIER_TWO_PROVIDER_TIMEOUT_MS', async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		const lookup = createStreamLookup(
			[provider('Capella', 'ok', 2)],
			INCEPTION,
			{},
			(_name, _media, signal) => untilAborted(signal)
		);
		let report: ProviderReport | undefined;
		const next = lookup[Symbol.asyncIterator]()
			.next()
			.then((result) => {
				report = result.done === true ? undefined : result.value;
			});
		await vi.advanceTimersByTimeAsync(PROVIDER_TIMEOUT_MS);
		expect(report).toBeUndefined();
		await vi.advanceTimersByTimeAsync(TIER_TWO_PROVIDER_TIMEOUT_MS - PROVIDER_TIMEOUT_MS);
		await next;
		expect(report).toStrictEqual({
			provider: 'Capella',
			status: 'failed',
			reason: 'no answer within 60 s'
		});
	});

	it('stops without more reports when the caller aborts, and aborts the pending requests', async () => {
		const controller = new AbortController();
		const signals: AbortSignal[] = [];
		const lookup = createStreamLookup(
			[provider('Light'), provider('Nebula')],
			INCEPTION,
			{ signal: controller.signal },
			(_name, _media, signal) => {
				signals.push(signal);
				return untilAborted(signal);
			}
		);
		const next = lookup[Symbol.asyncIterator]().next();
		controller.abort();
		expect((await next).done).toBe(true);
		expect(signals.map((signal) => signal.aborted)).toStrictEqual([true, true]);
	});

	it('aborts the pending requests when the loop is left early', async () => {
		let slowSignal: AbortSignal | undefined;
		const lookup = createStreamLookup(
			[provider('Polaris'), provider('Slow')],
			INCEPTION,
			{ fetch: fakeStreamHost(HOSTS).fetch },
			(name, _media, signal) => {
				if (name === 'Polaris') return Promise.resolve(reply(POLARIS));
				slowSignal = signal;
				return untilAborted(signal);
			}
		);
		for await (const report of lookup) {
			expect(report.provider).toBe('Polaris');
			break;
		}
		expect(slowSignal?.aborted).toBe(true);
	});

	it("yields nothing when the caller's signal has already fired", async () => {
		const lookup = createStreamLookup(
			[provider('Light')],
			INCEPTION,
			{ signal: AbortSignal.abort() },
			() => expect.unreachable('not asked')
		);
		const reports: ProviderReport[] = [];
		for await (const report of lookup) reports.push(report);
		expect(reports).toStrictEqual([]);
	});
});

describe('findStreams', () => {
	it("refuses a runtime that isn't a non-negative number, before any request", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>();
		vi.stubGlobal('fetch', fetch);
		for (const runtimeSeconds of [-60, Number.NaN, Number.POSITIVE_INFINITY]) {
			await expect(findStreams(INCEPTION, { runtimeSeconds })).rejects.toThrow(RangeError);
		}
		expect(fetch).not.toHaveBeenCalled();
	});
});

describe('isPlaceholder', () => {
	it('takes a 2.5-minute trailer for a placeholder of a feature film', () => {
		expect(isPlaceholder(150, 148 * 60)).toBe(true);
	});

	it('keeps a 3-minute short whose runtime is 3 minutes', () => {
		expect(isPlaceholder(180, 180)).toBe(false);
	});

	it('keeps a full movie', () => {
		expect(isPlaceholder(8820, 148 * 60)).toBe(false);
	});

	it('with a runtime, needs at most 300 s and under half of the runtime', () => {
		expect(isPlaceholder(300, 7200)).toBe(true);
		expect(isPlaceholder(300.5, 7200)).toBe(false);
		expect(isPlaceholder(60, 121)).toBe(true);
		expect(isPlaceholder(60, 120)).toBe(false);
	});

	it('without a runtime (missing or 0), takes only streams of 90 s or less', () => {
		for (const runtime of [undefined, 0]) {
			expect(isPlaceholder(60, runtime)).toBe(true);
			expect(isPlaceholder(90, runtime)).toBe(true);
			expect(isPlaceholder(90.5, runtime)).toBe(false);
			expect(isPlaceholder(150, runtime)).toBe(false);
		}
	});
});

describe('compareStreams', () => {
	it('orders streams by resolution, then bandwidth, unknown resolutions last', async () => {
		const reports = await lookUp([provider('Light'), provider('Nebula'), provider('Polaris')], {
			Light: `${LIGHT}master.m3u8`,
			Nebula: `${NEBULA}master.m3u8`,
			Polaris: POLARIS
		});
		const streams = [...reports.values()].map(streamOf);
		expect(streams.sort(compareStreams).map((stream) => stream.provider)).toStrictEqual([
			'Light',
			'Nebula',
			'Polaris'
		]);
	});
});

describe("telescope's own providers in a lookup", () => {
	const RIGEL = 'https://img1.hscow.com/hls_mps/243938856/720/';
	const RIGEL_SEGMENT = 'https://img.hscow.com/hls_mps/243938856/720/0.jpg?t=1777028041';
	const MP4 = 'https://storage.host/Queen-Woo.Ep1.mp4?X-Amz-Signature=SIGNATURE';
	const OWN_HOSTS = {
		[`${RIGEL}index_287.m3u8`]: fixtureText('rigel-720p.m3u8'),
		[RIGEL_SEGMENT]: fixtureBytes('rigel-segment-head.bin'),
		[MP4]: fixtureBytes('progressive.mp4')
	};

	/** A reply of a provider that found the title by its name. */
	function byName(url: string, format: 'hls' | 'progressiveMp4'): ProviderReply {
		return {
			url,
			format,
			headerSet: 'castle',
			captions: [],
			thumbnailsUrl: undefined,
			thumbnails: [],
			chaptersUrl: undefined,
			audio: undefined,
			language: undefined,
			skipTimes: undefined,
			matchedByName: true
		};
	}

	it('reads the audio tracks a segment carries', async () => {
		const reports = await lookUp(
			[provider('Rigel')],
			{ Rigel: byName(`${RIGEL}index_287.m3u8`, 'hls') },
			OWN_HOSTS
		);
		const stream = streamOf(reports.get('Rigel'));
		expect(stream.muxedAudio.map(({ language }) => language)).toStrictEqual([
			'en',
			'hi',
			'ko',
			'ta',
			'te'
		]);
		expect(
			stream.variants.map(({ width, height, codecs }) => [width, height, codecs])
		).toStrictEqual([[1280, 720, 'avc1.64001f,mp4a.40.2']]);
		expect(stream.progressiveMp4).toBeUndefined();
	});

	it('takes a title found by name only when its stream’s duration agrees with the runtime', async () => {
		// Two hours: not a 61-minute episode, whose runtime allows 18.3 minutes either way.
		const twoHours = `#EXTM3U\n#EXT-X-TARGETDURATION:3600\n#EXTINF:3600,\n${RIGEL_SEGMENT}\n#EXTINF:3600,\n${RIGEL_SEGMENT}\n#EXT-X-ENDLIST\n`;
		const hosts = { ...OWN_HOSTS, [`${RIGEL}index_287.m3u8`]: twoHours };
		const answers = { Rigel: byName(`${RIGEL}index_287.m3u8`, 'hls') };
		expect((await lookUp([provider('Rigel')], answers, hosts, 61 * 60)).get('Rigel')).toStrictEqual(
			{
				provider: 'Rigel',
				status: 'notFound',
				reason: "its 120-minute stream is not the title's runtime"
			}
		);
		// The same stream for a two-hour title, or one found by its id, is taken.
		expect((await lookUp([provider('Rigel')], answers, hosts, 7200)).get('Rigel')?.status).toBe(
			'available'
		);
		const byId = { Rigel: { ...byName(`${RIGEL}index_287.m3u8`, 'hls'), matchedByName: false } };
		expect((await lookUp([provider('Rigel')], byId, hosts, 61 * 60)).get('Rigel')?.status).toBe(
			'available'
		);
	});

	it('describes an MP4 file as HLS, from its index', async () => {
		// The 13-second fixture, with a runtime that keeps it from being a placeholder.
		const reports = await lookUp(
			[provider('Capella')],
			{ Capella: byName(MP4, 'progressiveMp4') },
			OWN_HOSTS,
			13
		);
		const stream = streamOf(reports.get('Capella'));
		expect(stream.url).toBe(MP4);
		expect(stream.progressiveMp4?.duration).toBe(13);
		expect(stream.container).toBe('fragmentedMp4');
		expect(stream.byteRangeSegments).toBe(true);
		expect(stream.muxedAudio).toStrictEqual([]);
		// ffprobe: H.264 High, level 1.0, 64×48, and AAC-LC.
		expect(
			stream.variants.map(({ width, height, codecs }) => [width, height, codecs])
		).toStrictEqual([[64, 48, 'avc1.64000a,mp4a.40.2']]);
	});

	it('reports an MP4 file it can’t read', async () => {
		const reports = await lookUp(
			[provider('Capella')],
			{ Capella: byName(MP4, 'progressiveMp4') },
			{ [MP4]: 'not an MP4 file' },
			13
		);
		expect(reports.get('Capella')?.status).toBe('outdated');
	});

	it('asks Rigel and Capella when the title’s names are given', async () => {
		vi.stubGlobal('fetch', () =>
			Promise.resolve(Response.json({ servers: [{ name: 'Light', status: 'ok', '4k': true }] }))
		);
		const title = { name: 'Inception', originalName: undefined, year: 2010, countries: ['US'] };
		const named = await findStreams(INCEPTION, { title, signal: AbortSignal.abort() });
		if (!named.ok) expect.unreachable(named.error.message);
		expect(named.value.providers.map(({ name }) => name)).toStrictEqual([
			'Light',
			'Rigel',
			'Capella',
			...FRENCH_PROVIDERS
		]);
		const unnamed = await findStreams(INCEPTION, { signal: AbortSignal.abort() });
		if (!unnamed.ok) expect.unreachable(unnamed.error.message);
		expect(unnamed.value.providers.map(({ name }) => name)).toStrictEqual([
			'Light',
			...FRENCH_PROVIDERS
		]);
	});

	it('refuses title names, years or countries that are a bug in the caller', async () => {
		const title = { name: 'Inception', originalName: undefined, year: 2010, countries: ['US'] };
		for (const invalid of [
			{ ...title, name: ' ' },
			{ ...title, year: 20100 },
			{ ...title, countries: ['usa'] }
		]) {
			await expect(findStreams(INCEPTION, { title: invalid })).rejects.toThrow(RangeError);
		}
	});
});
