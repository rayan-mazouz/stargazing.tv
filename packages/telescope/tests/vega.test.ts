/**
 * Tests of Vega and Vega Dub: reading MegaPlay's embed pages and sources (recorded for One Piece's
 * episode 593), their captions and parts, and a whole lookup through the same path as the stream
 * API's providers.
 *
 * @module
 */
import * as v from 'valibot';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { findStreams, PLAYBACK_HEADERS, type ProviderReport, type Stream } from '../src/index.ts';
import { readEmbedPage, readSources } from '../src/megaplay.ts';
import { providerFailure } from '../src/provider-failure.ts';
import type { RequestReply } from '../src/provider-reply.ts';
import { createStreamLookup } from '../src/streams.ts';
import { parseThumbnails } from '../src/thumbnails.ts';
import {
	bundledAnimeMapping,
	parseLabelledCaptions,
	VEGA_PROVIDERS,
	vegaProvidersFor,
	withVega
} from '../src/vega.ts';
import { fakeStreamHost, fixtureBytes, fixtureJson, fixtureText } from './helpers.ts';

const FILES =
	'https://fetch1.nexabloom.top/anime/f899139df5e1059396431415e770c6dd/49eabe593edfbe00d302e469f1807612/';
const SEGMENTS =
	'https://nekotube.cc/anime/f899139df5e1059396431415e770c6dd/49eabe593edfbe00d302e469f1807612/';
const CAPTIONS =
	'https://mjmff.mysubsplay.com/anime/f899139df5e1059396431415e770c6dd/49eabe593edfbe00d302e469f1807612/subtitles/';
const SUB_PAGE = 'https://megaplay.buzz/stream/mal/21/593/sub';
const DUB_PAGE = 'https://megaplay.buzz/stream/mal/21/593/dub';
const SOURCES = 'https://megaplay.buzz/stream/getSources?id=37568';

/** One Piece's episode 593, season 15's thirteenth on TMDB. */
const ONE_PIECE_593 = { kind: 'episode', tmdbId: 37854, season: 15, episode: 13 } as const;

/** The recorded sources reply, as an object. */
function sourcesReply(): Readonly<Record<string, unknown>> {
	return v.parse(v.record(v.string(), v.unknown()), fixtureJson('vega-sources.json'));
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('readEmbedPage', () => {
	it('reads the file of the version asked for', () => {
		expect(readEmbedPage(fixtureText('vega-embed.html'), 'sub')).toStrictEqual({
			ok: true,
			value: '37568'
		});
	});

	it('never takes one version for the other', () => {
		expect(readEmbedPage(fixtureText('vega-embed.html'), 'dub')).toStrictEqual(
			providerFailure('notFound', 'MegaPlay serves its sub version for the dub one')
		);
	});

	it('reports a missing episode, and a page it can’t read', () => {
		expect(readEmbedPage(fixtureText('vega-embed-not-found.html'), 'dub')).toStrictEqual(
			providerFailure('notFound', 'MegaPlay has no dub version of this episode')
		);
		expect(readEmbedPage('<html><title>File</title></html>', 'sub')).toStrictEqual(
			providerFailure('outdated', 'MegaPlay embed page names no file')
		);
	});
});

describe('readSources', () => {
	it('decrypts the playlist and reads the parts', async () => {
		const sources = await readSources(fixtureJson('vega-sources.json'));
		expect(sources.ok && sources.value.playlistUrl).toBe(`${FILES}master.m3u8`);
		expect(sources.ok && sources.value.intro).toStrictEqual({ start: 0, end: 163 });
		expect(sources.ok && sources.value.outro).toStrictEqual({ start: 1430, end: 1440 });
	});

	it('reports sources it can’t read', async () => {
		expect(await readSources({ tracks: [] })).toStrictEqual(
			providerFailure('outdated', 'unexpected MegaPlay sources: {"tracks":[]}')
		);
		expect(await readSources({ enc: 'AAAAAAAAAAAAAAAAAAAAAA' })).toStrictEqual(
			providerFailure('outdated', 'MegaPlay sources did not decrypt')
		);
	});

	it('leaves out a part MegaPlay doesn’t have', async () => {
		const sources = await readSources({ ...sourcesReply(), outro: { start: 0, end: 0 } });
		expect(sources.ok && sources.value.outro).toBeUndefined();
	});
});

describe('parseLabelledCaptions', () => {
	it('reads each caption file’s language from its label', () => {
		expect(parseLabelledCaptions(sourcesReply()['tracks'])).toStrictEqual([
			{
				url: `${CAPTIONS}ara-3.vtt`,
				language: 'ar',
				label: 'Arabic',
				format: 'vtt',
				hearingImpaired: false
			},
			{
				url: `${CAPTIONS}eng-2.vtt`,
				language: 'en',
				label: 'English',
				format: 'vtt',
				hearingImpaired: false
			},
			{
				url: `${CAPTIONS}por-4.vtt`,
				language: 'pt',
				label: 'Portuguese (Portuguese - (Brazilian))',
				format: 'vtt',
				hearingImpaired: false
			},
			{
				url: `${CAPTIONS}spa-5.vtt`,
				language: 'es',
				label: 'Spanish (Spanish - (LA))',
				format: 'vtt',
				hearingImpaired: false
			}
		]);
	});

	it('leaves out what isn’t a caption file it can read', () => {
		expect(
			parseLabelledCaptions([
				{ kind: 'captions', file: 'http://host/a.vtt', label: 'English' },
				{ kind: 'captions', file: 'https://host/a.ass', label: 'English' },
				{ kind: 'thumbnails', file: 'https://host/thumbnails.vtt' },
				'English'
			])
		).toStrictEqual([]);
		expect(parseLabelledCaptions(undefined)).toStrictEqual([]);
	});
});

describe("Vega's thumbnails", () => {
	it('reads its index, whose sprites sit beside it', () => {
		const index = `${FILES.replace('fetch1.nexabloom.top', 'yaf6t.emeralddrift.world')}preview/thumbnails.vtt`;
		const thumbnails = parseThumbnails(fixtureText('vega-thumbnails.vtt'), index);
		if (!thumbnails.ok) expect.unreachable(thumbnails.error.message);
		expect(thumbnails.value.length).toBe(7);
		expect(thumbnails.value[1]).toStrictEqual({
			start: 5,
			end: 10,
			imageUrl: index.replace('thumbnails.vtt', 'thumbnails/sprite_0.webp'),
			rectangle: { x: 160, y: 0, width: 160, height: 90 }
		});
	});
});

describe('Vega in a lookup', () => {
	/** The hosts of One Piece's episode 593: the embed pages, the playlists, the first segment. */
	const HOSTS = {
		[SUB_PAGE]: fixtureText('vega-embed.html'),
		[DUB_PAGE]: fixtureText('vega-embed-not-found.html'),
		[`${FILES}master.m3u8`]: fixtureText('vega-master.m3u8'),
		[`${FILES}index-f1-v1-a1.m3u8`]: fixtureText('vega-1080p.m3u8'),
		[`${SEGMENTS}seg-1-f1-v1-a1.css?mod=1`]: fixtureBytes('vega-segment-head.bin')
	};

	/** Answers the sources request, recording it. */
	function stubSources(): { url: string; headers: unknown }[] {
		const requests: { url: string; headers: unknown }[] = [];
		vi.stubGlobal('fetch', (url: string, init: { headers: unknown }) => {
			requests.push({ url, headers: init.headers });
			return Promise.resolve(
				url === SOURCES
					? Response.json(fixtureJson('vega-sources.json'))
					: new Response(null, { status: 404 })
			);
		});
		return requests;
	}

	/** The stream API's providers aren't asked here. */
	const noStreamApi: RequestReply = () => Promise.reject(new Error('not the stream API'));

	async function lookUp(): Promise<{
		reports: Map<string, ProviderReport>;
		host: ReturnType<typeof fakeStreamHost>;
		sources: { url: string; headers: unknown }[];
	}> {
		const sources = stubSources();
		const host = fakeStreamHost(HOSTS);
		const request = withVega(noStreamApi, {
			mapping: bundledAnimeMapping(),
			fetch: host.fetch,
			absoluteEpisode: undefined
		});
		const lookup = createStreamLookup(
			vegaProvidersFor(ONE_PIECE_593, bundledAnimeMapping()),
			ONE_PIECE_593,
			{ fetch: host.fetch },
			request
		);
		const reports = new Map<string, ProviderReport>();
		for await (const report of lookup) reports.set(report.provider, report);
		return { reports, host, sources };
	}

	it('asks both versions of an anime the mapping knows, and nothing else', () => {
		const mapping = bundledAnimeMapping();
		expect(vegaProvidersFor(ONE_PIECE_593, mapping)).toBe(VEGA_PROVIDERS);
		expect(VEGA_PROVIDERS.map(({ name }) => name)).toStrictEqual(['Vega', 'Vega Dub']);
		expect(vegaProvidersFor({ kind: 'movie', tmdbId: 27205 }, mapping)).toStrictEqual([]);
	});

	it('describes the stream like any provider’s', async () => {
		const { reports } = await lookUp();
		const report = reports.get('Vega');
		if (report?.status !== 'available') expect.unreachable('Vega must serve it');
		const stream: Stream = report.stream;
		expect(stream.url).toBe(`${FILES}master.m3u8`);
		expect(stream.headerSet).toBe('megaplay');
		expect(stream.audio).toBe('original');
		expect(stream.container).toBe('mpegTs');
		expect(stream.segmentsWrappedInPng).toBe(false);
		expect(stream.variants.map(({ height, codecs }) => [height, codecs])).toStrictEqual([
			[1080, 'avc1.640032,mp4a.40.2']
		]);
		expect(stream.captions.map(({ language }) => language)).toStrictEqual(['ar', 'en', 'pt', 'es']);
		expect(stream.thumbnailsUrl).toBe(
			'https://yaf6t.emeralddrift.world/anime/f899139df5e1059396431415e770c6dd/49eabe593edfbe00d302e469f1807612/preview/thumbnails.vtt'
		);
		expect(stream.chaptersUrl).toBeUndefined();
		expect(stream.skipTimes).toStrictEqual({
			intro: [{ start: 0, end: 163 }],
			recap: [],
			outro: [{ start: 1430, end: 1440 }],
			preview: []
		});
	});

	it('sends MegaPlay’s headers to its hosts, and marks its sources request', async () => {
		const { host, sources } = await lookUp();
		const megaplay = { headers: PLAYBACK_HEADERS.megaplay, headerSet: 'megaplay' };
		expect(host.requests).toContainEqual({ url: SUB_PAGE, ...megaplay });
		expect(host.requests).toContainEqual({ url: `${FILES}master.m3u8`, ...megaplay });
		expect(host.requests.every((request) => request.headerSet === 'megaplay')).toBe(true);
		expect(sources).toStrictEqual([
			{ url: SOURCES, headers: { 'X-Requested-With': 'XMLHttpRequest' } }
		]);
	});

	it('reports a version MegaPlay doesn’t have', async () => {
		const { reports } = await lookUp();
		expect(reports.get('Vega Dub')).toStrictEqual({
			provider: 'Vega Dub',
			status: 'notFound',
			reason: 'MegaPlay has no dub version of this episode'
		});
	});

	it('reports an episode the mapping doesn’t know', async () => {
		stubSources();
		const host = fakeStreamHost(HOSTS);
		const unknown = { kind: 'episode', tmdbId: 37854, season: 99, episode: 1 } as const;
		const request = withVega(noStreamApi, {
			mapping: bundledAnimeMapping(),
			fetch: host.fetch,
			absoluteEpisode: undefined
		});
		const lookup = createStreamLookup(VEGA_PROVIDERS.slice(0, 1), unknown, {}, request);
		const reports: ProviderReport[] = [];
		for await (const report of lookup) reports.push(report);
		expect(reports).toStrictEqual([
			{
				provider: 'Vega',
				status: 'notFound',
				reason: 'the anime mapping has no MyAnimeList episode for it'
			}
		]);
		expect(host.requests).toStrictEqual([]);
	});

	it("keeps the stream API's outage when it asks Vega's providers alone", async () => {
		vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
		const host = fakeStreamHost({ [SUB_PAGE]: fixtureText('vega-embed-not-found.html') });
		const lookup = await findStreams(ONE_PIECE_593, { fetch: host.fetch });
		if (!lookup.ok) expect.unreachable('Vega must be asked');
		expect(lookup.value.providers.map(({ name }) => name)).toStrictEqual(['Vega', 'Vega Dub']);
		expect(lookup.value.providerListFailure?.kind).toBe('network');
		const statuses: string[] = [];
		for await (const report of lookup.value) statuses.push(`${report.provider}: ${report.status}`);
		expect([...statuses].sort()).toStrictEqual(['Vega Dub: blocked', 'Vega: notFound']);
	});
});
