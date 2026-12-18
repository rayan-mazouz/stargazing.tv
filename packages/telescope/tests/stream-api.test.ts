/**
 * Tests of the stream API: reading the providers' recorded replies (playlist, captions,
 * thumbnails, chapters), their failures, the provider list, and sealing with the bundled
 * `crush.wasm`.
 * @module
 */
import { describe, expect, it, vi } from 'vitest';
import type { ProviderResult } from '../src/provider-failure.ts';
import { sealRequest } from '../src/sealed-exchange.ts';
import { fetchProviders, parseProviderReply } from '../src/stream-api.ts';
import { fixtureJson, fixtureText } from './helpers.ts';

/** The value of a successful result; fails the test on a failure. */
function valueOf<Value>(result: ProviderResult<Value>): Value {
	if (!result.ok) expect.unreachable(`${result.status}: ${result.reason}`);
	return result.value;
}

describe('parseProviderReply', () => {
	it("reads Light's playlist, captions, thumbnail index and chapters", () => {
		const base = 'https://lightspeed.st/hls/8e7e7dad-ed31-47d4-8243-925232bdeae3/1/';
		expect(parseProviderReply(fixtureJson('reply-light.json'))).toStrictEqual({
			ok: true,
			value: {
				url: `${base}master.m3u8`,
				format: 'hls',
				headerSet: 'cinejoy',
				captions: [
					{
						url: `${base}subtitles/sub-en-sdh.vtt`,
						language: 'en',
						label: 'sub-en-sdh',
						format: 'vtt',
						hearingImpaired: true
					}
				],
				thumbnailsUrl: `${base}thumbnails/thumbnails.vtt`,
				thumbnails: [],
				chaptersUrl: `${base}chapters.vtt`,
				audio: undefined,
				language: undefined,
				skipTimes: undefined,
				matchedByName: false
			}
		});
	});

	it("reads Nebula's replies: often nothing but the playlist, captions or thumbnails on some titles", () => {
		const base = 'https://nebula.bright67.online/hls/';
		expect(parseProviderReply(fixtureJson('reply-nebula.json'))).toStrictEqual({
			ok: true,
			value: {
				url: `${base}1daa855b-5c23-436b-92a3-d9d273dd13d6/master.m3u8`,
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
		});
		const withCaptions = valueOf(parseProviderReply(fixtureJson('reply-nebula-captions.json')));
		expect(
			withCaptions.captions.map((caption) => [
				caption.language,
				caption.label,
				caption.hearingImpaired
			])
		).toStrictEqual([
			['en', 'sub_eng_2', false],
			['es', 'sub_spa_4', false]
		]);
		expect(
			valueOf(parseProviderReply(fixtureJson('reply-nebula-thumbnails.json'))).thumbnailsUrl
		).toBe(`${base}71809340-410e-42a6-bfe9-5bc36815df55/thumbnails/thumbnails.vtt`);
	});

	it("reads Polaris's captions, naming the language it marks und from the file name", () => {
		const reply = valueOf(parseProviderReply(fixtureJson('reply-polaris-fight-club.json')));
		expect(reply.url).toBe('https://erebus.cursed.st/playlists/movie/550/1080p.m3u8?token=TOKEN');
		expect(reply.captions.map((caption) => [caption.language, caption.label])).toStrictEqual([
			['ca', 'catalan'],
			['en', 'english'],
			['pt', 'portuguese'],
			['pt', 'pt-br'],
			['zh', 'zh']
		]);
		expect(reply.captions[0]?.url).toBe(
			'https://erebus.cursed.st/subtitles/movie/550/catalan.vtt?token=TOKEN'
		);
		expect(
			valueOf(parseProviderReply(fixtureJson('reply-polaris.json'))).captions.map(
				(caption) => caption.language
			)
		).toStrictEqual(['sq', 'ar']);
	});

	it('leaves out unusable captions, thumbnails and chapters, but keeps the stream', () => {
		const reply = parseProviderReply({
			status: 200,
			data: {
				stream: [
					{
						type: 'hls',
						playlist: 'https://host/master.m3u8',
						captions: [
							{ type: 'vtt', url: 'http://host/plain.vtt', language: 'en' },
							{ type: 'ass', url: 'https://host/styled.ass', language: 'en' },
							'https://host/bare.vtt',
							{ type: 'srt', url: 'https://host/subtitles/Klingon%20CC.srt', language: 'und' }
						],
						thumbnails: 'javascript:alert(1)',
						chapters: 42
					}
				]
			}
		});
		expect(reply).toStrictEqual({
			ok: true,
			value: {
				url: 'https://host/master.m3u8',
				format: 'hls',
				headerSet: 'cinejoy',
				captions: [
					{
						url: 'https://host/subtitles/Klingon%20CC.srt',
						language: undefined,
						label: 'Klingon CC',
						format: 'srt',
						hearingImpaired: true
					}
				],
				thumbnailsUrl: undefined,
				thumbnails: [],
				chaptersUrl: undefined,
				audio: undefined,
				language: undefined,
				skipTimes: undefined,
				matchedByName: false
			}
		});
		expect(
			valueOf(
				parseProviderReply({
					status: 200,
					data: { stream: [{ type: 'hls', playlist: 'https://host/x.m3u8', captions: 'none' }] }
				})
			).captions
		).toStrictEqual([]);
	});

	it('turns a 404 into notFound and another error into failed', () => {
		const statusOf = (reply: unknown): string | undefined => {
			const parsed = parseProviderReply(reply);
			return parsed.ok ? undefined : `${parsed.status}: ${parsed.reason}`;
		};
		expect(statusOf(fixtureJson('reply-not-found.json'))).toBe('notFound: Not Found');
		expect(statusOf(fixtureJson('reply-server-error.json'))).toBe('failed: Internal Server Error');
		expect(
			statusOf({
				status: 200,
				data: { stream: [{ type: 'dash', playlist: 'https://host/x.mpd' }] }
			})
		).toMatch(/^outdated/);
		expect(
			statusOf({ status: 200, data: { stream: [{ type: 'hls', playlist: 'http://host/x.m3u8' }] } })
		).toMatch(/^outdated/);
		expect(statusOf('Not Found')).toMatch(/^outdated/);
		expect(statusOf({ status: 200, data: {} })).toMatch(/^outdated/);
	});
});

describe('fetchProviders', () => {
	it("reads the site's providers in order, with their 4K support and status", async () => {
		vi.stubGlobal('fetch', () => Promise.resolve(new Response(fixtureText('servers.json'))));
		expect(await fetchProviders(undefined)).toStrictEqual({
			ok: true,
			value: [
				{
					name: 'Light',
					supports4k: true,
					siteStatus: 'ok',
					audio: undefined,
					versionOf: undefined,
					language: undefined,
					tier: 1
				},
				{
					name: 'Nebula',
					supports4k: false,
					siteStatus: 'ok',
					audio: undefined,
					versionOf: undefined,
					language: undefined,
					tier: 1
				},
				{
					name: 'Sirius',
					supports4k: true,
					siteStatus: 'ok',
					audio: undefined,
					versionOf: undefined,
					language: undefined,
					tier: 1
				},
				{
					name: 'Polaris',
					supports4k: false,
					siteStatus: 'ok',
					audio: undefined,
					versionOf: undefined,
					language: undefined,
					tier: 1
				}
			]
		});
	});

	it("leaves out names that aren't plain words, and fails when none is left", async () => {
		const servers = {
			servers: [{ name: '../g', status: 'ok' }, { name: 'Vega', status: 'down' }, 'Orion']
		};
		vi.stubGlobal('fetch', () => Promise.resolve(Response.json(servers)));
		expect(await fetchProviders(undefined)).toStrictEqual({
			ok: true,
			value: [
				{
					name: 'Vega',
					supports4k: false,
					siteStatus: 'down',
					audio: undefined,
					versionOf: undefined,
					language: undefined,
					tier: 1
				}
			]
		});

		vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ servers: [] })));
		const empty = await fetchProviders(undefined);
		expect(!empty.ok && empty.error.kind).toBe('invalidResponse');
	});

	it('reports an HTTP error as upstream', async () => {
		vi.stubGlobal('fetch', () => Promise.resolve(new Response('Bad Gateway', { status: 502 })));
		const providers = await fetchProviders(undefined);
		expect(!providers.ok && providers.error).toStrictEqual({
			kind: 'upstream',
			message: 'api2.wing.st/servers: HTTP 502',
			status: 502
		});
	});
});

describe('sealRequest', () => {
	it('seals with the bundled crush.wasm: a 32-byte response key and a fresh body each time', async () => {
		const plaintext = new TextEncoder().encode(
			JSON.stringify({ path: '/Light/movie', payload: { tmdb: '27205' } })
		);
		const first = valueOf(await sealRequest(plaintext));
		const second = valueOf(await sealRequest(plaintext));
		expect(first.responseKey).toHaveLength(32);
		// A 67-byte header (version byte and public key), then the ciphertext.
		expect(first.body.length).toBeGreaterThan(67 + plaintext.length);
		expect(first.body).not.toStrictEqual(second.body);
	});
});
