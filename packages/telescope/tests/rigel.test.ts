/**
 * Tests of Rigel and Castle's API, over a fake API answering with replies recorded in December
 * 2026 (Squid Game, Inception): opening sealed replies, finding a title, its season and episode
 * by name, and every rule that leaves a doubtful result out.
 * @module
 */
import * as v from 'valibot';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TitleHints } from '../src/index.ts';
import { decryptReply, forgetCastleSecurityKey, parseJson } from '../src/castle.ts';
import { providerFailure } from '../src/provider-failure.ts';
import {
	castleCaptions,
	requestRigelReply,
	rigelProviders,
	storyboardThumbnails
} from '../src/rigel.ts';
import { fakeStreamHost, fixtureJson, fixtureText } from './helpers.ts';

/** The security key Castle handed out when the fixtures were recorded. */
const SECURITY_KEY = 'ZkpBVG0qa2dmSg==';

const SQUID_GAME: TitleHints = {
	name: 'Squid Game',
	originalName: '오징어 게임',
	year: 2021,
	countries: ['KR']
};
const INCEPTION: TitleHints = {
	name: 'Inception',
	originalName: 'Inception',
	year: 2010,
	countries: ['GB', 'US']
};
const SQUID_GAME_S1E1 = { kind: 'episode', tmdbId: 93405, season: 1, episode: 1 } as const;

/** Squid Game's season ids on Castle: the search finds season 3's, which lists the others. */
const SEASON_1 = '5590108014787584';
const SEASON_3 = '8727274197490688';
const INCEPTION_ID = '5846690106509312';

/** Castle's reply envelope around `data`. */
function envelope(data: unknown): string {
	return JSON.stringify({ code: 200, msg: 'OK', data });
}

/** One request the fake API received. */
interface ApiRequest {
	readonly url: URL;
	readonly body: unknown;
}

/**
 * Stubs the global `fetch` with Castle's API: the security key, searches and details from the
 * fixtures (`details` by id), and `video` for every video request. Returns the requests made.
 */
function fakeCastle(options: {
	readonly searches?: Readonly<Record<string, string>>;
	readonly details?: Readonly<Record<string, string>>;
	readonly video?: unknown;
}): ApiRequest[] {
	const requests: ApiRequest[] = [];
	vi.stubGlobal('fetch', (input: string, init: RequestInit = {}) => {
		const url = new URL(input);
		const body: unknown = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
		requests.push({ url, body });
		if (url.pathname.startsWith('/v0.1/system/getSecurityKey/')) {
			return Promise.resolve(new Response(envelope(SECURITY_KEY)));
		}
		if (url.pathname === '/film-api/v1.1.0/movie/searchByKeyword') {
			const keyword = url.searchParams.get('keyword') ?? '';
			const reply = options.searches?.[keyword];
			return Promise.resolve(new Response(reply ?? envelope({ rows: [] })));
		}
		if (url.pathname === '/film-api/v1.9.9/movie') {
			const reply = options.details?.[url.searchParams.get('movieId') ?? ''];
			return Promise.resolve(
				new Response(reply ?? JSON.stringify({ code: 404, msg: 'Not found', data: null }))
			);
		}
		if (url.pathname === '/film-api/v2.0.1/movie/getVideo2') {
			return Promise.resolve(new Response(envelope(options.video)));
		}
		return Promise.resolve(new Response('Not Found', { status: 404 }));
	});
	return requests;
}

const SQUID_GAME_API = {
	searches: { 'Squid Game': fixtureText('rigel-search-squid-game.json') },
	details: {
		[SEASON_1]: fixtureText('rigel-details-squid-game-s1.json'),
		[SEASON_3]: fixtureText('rigel-details-squid-game-s3.json')
	},
	video: fixtureJson('rigel-video-squid-game-s1e1.json')
};

beforeEach(() => {
	forgetCastleSecurityKey();
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("Castle's replies", () => {
	it('opens a sealed reply with the security key', async () => {
		const opened = await decryptReply(
			fixtureText('rigel-search-inception.sealed.txt'),
			SECURITY_KEY
		);
		const reply = v.object({ data: v.object({ rows: v.array(v.unknown()) }) });
		// The recorded reply, without the search's own fields the fixture leaves out.
		expect(v.parse(reply, opened).data.rows).toStrictEqual(
			v.parse(reply, fixtureJson('rigel-search-inception.json')).data.rows
		);
	});

	it('reads nothing sealed with another key, or that isn’t sealed', async () => {
		const sealed = fixtureText('rigel-search-inception.sealed.txt');
		expect(await decryptReply(sealed, 'AAAAAAAAAAAAAA==')).toBeUndefined();
		expect(await decryptReply('not base64!', SECURITY_KEY)).toBeUndefined();
	});

	it('keeps every digit of ids too large for a number', () => {
		expect(parseJson('{"id":10061185075705012,"n":[12345678901234567],"small":42}')).toStrictEqual({
			id: '10061185075705012',
			n: ['12345678901234567'],
			small: 42
		});
		expect(parseJson('{"title":"a,12345678901234567,b","q":"\\"12345678901234567"}')).toStrictEqual(
			{ title: 'a,12345678901234567,b', q: '"12345678901234567' }
		);
		expect(parseJson('{"time":1797475254039,"ratio":0.1234567890123456}')).toStrictEqual({
			time: 1797475254039,
			ratio: 0.1234567890123456
		});
		expect(parseJson('{')).toBeUndefined();
	});
});

describe('Rigel', () => {
	it('finds a series’ season and episode, and asks its 720p video', async () => {
		const requests = fakeCastle(SQUID_GAME_API);
		const reply = await requestRigelReply(
			SQUID_GAME_S1E1,
			{ title: SQUID_GAME, runtime: 61 * 60 },
			AbortSignal.timeout(1000)
		);
		if (!reply.ok) expect.unreachable(reply.reason);
		expect(reply.value.url).toBe(
			'https://img1.hscow.com/hls_mps/243938856/720/index_287.m3u8?Expires=1797475254&KeyName=Signature&Signature=SIGNATURE'
		);
		expect(reply.value.format).toBe('hls');
		expect(reply.value.headerSet).toBe('castle');
		expect(reply.value.matchedByName).toBe(true);
		const video = requests.find((request) => request.url.pathname.endsWith('/getVideo2'));
		expect(video?.body).toMatchObject({
			movieId: SEASON_1,
			episodeId: '5590108015836160',
			resolution: '2',
			appMarket: 'IndiaA'
		});
	});

	it('asks the security key once, then reuses it', async () => {
		const requests = fakeCastle(SQUID_GAME_API);
		const hints = { title: SQUID_GAME, runtime: undefined };
		await requestRigelReply(SQUID_GAME_S1E1, hints, AbortSignal.timeout(1000));
		await requestRigelReply(SQUID_GAME_S1E1, hints, AbortSignal.timeout(1000));
		const keys = requests.filter((request) => request.url.pathname.includes('getSecurityKey'));
		expect(keys).toHaveLength(1);
	});

	it('finds a movie', async () => {
		fakeCastle({
			searches: { Inception: fixtureText('rigel-search-inception.json') },
			details: { [INCEPTION_ID]: fixtureText('rigel-details-inception.json') },
			video: fixtureJson('rigel-video-squid-game-s1e1.json')
		});
		const reply = await requestRigelReply(
			{ kind: 'movie', tmdbId: 27205 },
			{ title: INCEPTION, runtime: 148 * 60 },
			AbortSignal.timeout(1000)
		);
		expect(reply.ok).toBe(true);
	});

	it('leaves out a title of another country, year, kind or runtime', async () => {
		fakeCastle(SQUID_GAME_API);
		const signal = AbortSignal.timeout(1000);
		const notFound = providerFailure('notFound', 'Castle has no title that agrees with it');
		const ask = (
			media: Parameters<typeof requestRigelReply>[0],
			title: TitleHints,
			runtime?: number
		) => requestRigelReply(media, { title, runtime }, signal);
		// The Turkish remake of another title would share a name, not a country.
		expect(await ask(SQUID_GAME_S1E1, { ...SQUID_GAME, countries: ['TR'] })).toStrictEqual(
			notFound
		);
		// Castle's season 1 is from 2021: not a series that began in 2023.
		expect(await ask(SQUID_GAME_S1E1, { ...SQUID_GAME, year: 2023 })).toStrictEqual(notFound);
		expect(await ask({ kind: 'movie', tmdbId: 1 }, SQUID_GAME)).toStrictEqual(notFound);
		// Castle's episode lasts 3644 s: not a 30-minute one.
		expect(await ask(SQUID_GAME_S1E1, SQUID_GAME, 30 * 60)).toStrictEqual(notFound);
		expect(
			await ask({ kind: 'episode', tmdbId: 93405, season: 4, episode: 1 }, SQUID_GAME)
		).toStrictEqual(notFound);
		expect(
			await ask({ kind: 'episode', tmdbId: 93405, season: 1, episode: 7 }, SQUID_GAME)
		).toStrictEqual(notFound);
	});

	it('takes a title Castle dates later than its release, as some it added later', async () => {
		fakeCastle(SQUID_GAME_API);
		// Castle's season 1 is dated 2021; a series from 2019 by that name could be it.
		const reply = await requestRigelReply(
			SQUID_GAME_S1E1,
			{ title: { ...SQUID_GAME, year: 2019 }, runtime: undefined },
			AbortSignal.timeout(1000)
		);
		expect(reply.ok).toBe(true);
	});

	it('leaves out a title for members only', async () => {
		fakeCastle({ ...SQUID_GAME_API, video: { isPreview: true, videoUrl: 'https://host/a.m3u8' } });
		const reply = await requestRigelReply(
			SQUID_GAME_S1E1,
			{ title: SQUID_GAME, runtime: undefined },
			AbortSignal.timeout(1000)
		);
		expect(reply).toStrictEqual(providerFailure('notFound', 'Castle has it for members only'));
	});

	it('reports a refusal, and a reply it can’t read', async () => {
		vi.stubGlobal('fetch', () =>
			Promise.resolve(new Response(JSON.stringify({ code: 500, msg: 'busy', data: null })))
		);
		const refused = await requestRigelReply(
			SQUID_GAME_S1E1,
			{ title: SQUID_GAME, runtime: undefined },
			AbortSignal.timeout(1000)
		);
		expect(!refused.ok && refused.status).toBe('outdated');
		forgetCastleSecurityKey();
		fakeCastle({ searches: { 'Squid Game': envelope('c2VhbGVkIGJ5IGFub3RoZXIga2V5') } });
		const unread = await requestRigelReply(
			SQUID_GAME_S1E1,
			{ title: SQUID_GAME, runtime: undefined },
			AbortSignal.timeout(1000)
		);
		expect(unread).toStrictEqual(providerFailure('outdated', 'Castle reply did not decrypt'));
	});

	it('is asked only with the title’s names, and never for a special', () => {
		const context = {
			fetch: fakeStreamHost({}).fetch,
			episodePlace: undefined,
			title: SQUID_GAME,
			runtime: undefined
		};
		expect(
			rigelProviders(SQUID_GAME_S1E1, context).providers.map(({ name }) => name)
		).toStrictEqual(['Rigel']);
		expect(
			rigelProviders(SQUID_GAME_S1E1, { ...context, title: undefined }).providers
		).toStrictEqual([]);
		const special = { kind: 'episode', tmdbId: 93405, season: 0, episode: 1 } as const;
		expect(rigelProviders(special, context).providers).toStrictEqual([]);
	});
});

describe('castleCaptions', () => {
	it('names each file by its file name, its language by Castle’s code', () => {
		const video = v.parse(
			v.object({ subtitles: v.array(v.object({ url: v.string(), abbreviate: v.string() })) }),
			fixtureJson('rigel-video-squid-game-s1e1.json')
		);
		const subtitles = video.subtitles.map(({ url, abbreviate }) => ({
			url,
			code: abbreviate,
			title: undefined,
			machineTranslated: false
		}));
		expect(
			castleCaptions(subtitles).map(({ language, label, hearingImpaired }) => [
				language,
				label,
				hearingImpaired
			])
		).toStrictEqual([
			['en', 'English (CC)', true],
			['ar', 'Arabic', false],
			['he', 'Hebrew', false],
			['ja', 'Japanese', false]
		]);
	});

	it('leaves out machine translations and files that aren’t captions', () => {
		const file = { code: 'en', title: 'English', machineTranslated: false };
		expect(
			castleCaptions([
				{ ...file, url: 'https://host/English.vtt', machineTranslated: true },
				{ ...file, url: 'https://host/English.ass' },
				{ ...file, url: 'http://host/English.vtt' },
				{ ...file, url: 'https://host/English.srt' }
			]).map(({ url, format }) => [url, format])
		).toStrictEqual([['https://host/English.srt', 'srt']]);
	});
});

describe('storyboardThumbnails', () => {
	/** Squid Game S1E1's storyboard: 729 thumbnails of 192 × 108, 10 × 10 a sprite, one every 5 s. */
	const storyboard = {
		urls: Array.from(
			{ length: 8 },
			(_, index) => `https://img1.host/sprite/${String(index + 1)}.jpg`
		),
		interval: 5,
		thumbWidth: 192,
		thumbHeight: 108,
		columns: 10,
		rows: 10,
		totalCount: 729
	};

	it('places each thumbnail in its sprite’s grid, row after row', () => {
		const thumbnails = storyboardThumbnails(storyboard);
		expect(thumbnails).toHaveLength(729);
		expect(thumbnails[0]).toStrictEqual({
			start: 0,
			end: 5,
			imageUrl: 'https://img1.host/sprite/1.jpg',
			rectangle: { x: 0, y: 0, width: 192, height: 108 }
		});
		// The 124th: the second sprite's 24th, its third row's fourth.
		expect(thumbnails[123]).toStrictEqual({
			start: 615,
			end: 620,
			imageUrl: 'https://img1.host/sprite/2.jpg',
			rectangle: { x: 576, y: 216, width: 192, height: 108 }
		});
		expect(thumbnails[728]).toStrictEqual({
			start: 3640,
			end: 3645,
			imageUrl: 'https://img1.host/sprite/8.jpg',
			rectangle: { x: 1536, y: 216, width: 192, height: 108 }
		});
	});

	it('leaves out thumbnails past the last sprite', () => {
		expect(storyboardThumbnails({ ...storyboard, urls: storyboard.urls.slice(0, 2) })).toHaveLength(
			200
		);
	});

	it('comes with Rigel’s reply', async () => {
		const video = v.parse(
			v.record(v.string(), v.unknown()),
			fixtureJson('rigel-video-squid-game-s1e1.json')
		);
		fakeCastle({ ...SQUID_GAME_API, video: { ...video, storyboard } });
		const reply = await requestRigelReply(
			SQUID_GAME_S1E1,
			{ title: SQUID_GAME, runtime: undefined },
			AbortSignal.timeout(1000)
		);
		expect(reply.ok && reply.value.thumbnails.length).toBe(729);
		fakeCastle({ ...SQUID_GAME_API, video: { ...video, storyboard: { urls: [] } } });
		forgetCastleSecurityKey();
		const without = await requestRigelReply(
			SQUID_GAME_S1E1,
			{ title: SQUID_GAME, runtime: undefined },
			AbortSignal.timeout(1000)
		);
		expect(without.ok && without.value.thumbnails).toStrictEqual([]);
	});
});
