/**
 * Tests of Capella and KissKH's API, over a fake host answering with replies recorded in December
 * 2026 (Queen of Tears, Queen Woo): the `kkey` KissKH's player makes, finding a title and its
 * season by name, its video (HLS or MP4) and subtitles, and the rules that leave a doubtful
 * result out.
 * @module
 */
import { describe, expect, it } from 'vitest';
import type { TitleHints } from '../src/index.ts';
import {
	capellaProviders,
	kisskhCaptions,
	namesSeason,
	requestCapellaReply
} from '../src/capella.ts';
import { kisskhKey, playerHash } from '../src/kisskh.ts';
import { providerFailure } from '../src/provider-failure.ts';
import { fakeStreamHost, fixtureText } from './helpers.ts';

/**
 * The `kkey`s of Queen of Tears' first episode (147731), as an implementation written apart from
 * this one (in Python, with OpenSSL) made them, which KissKH accepted in December 2026.
 */
const VIDEO_KEY =
	'63FC1E70898FD4DD84198B1ADD86F22C565238740258678920BA225DBF2421149E32FAC16BE1A941B395E8D97EF25566F5536BDED9D3954F9FF4546F5A643FF95B16A4A33962A94238EBFD5C2C8C0FA2103DE200D9E2631A83A984B1CC917628AB427DACAE2534384AAC7ACEA1696AEB31FE443B8E4CF493DAD8D13173092D36';
const SUBTITLES_KEY =
	'5753754FBF89F7B35F17C6860AFD462EAAB8A0A717BE7E9E2472720ECEC33DE651234B5F3EC1356E909C673D8E9A511ED21A1C0A937656580713AA748D96712D12A9E925FD3A0A72C1641D9E923CCA2817A7D6FA3CD22A66F68ECBB0B38D5CD8312BC0E25B71E72FE3EED9B9B8E8C1883D546D901D0738ADC6F858EF323D49BA';

const API = 'https://kisskh.co/api';
const SEARCH = `${API}/DramaList/Search?q=Queen%20of%20Tears&type=0`;
const DETAILS = `${API}/DramaList/Drama/8714?isq=false`;
const SOURCES = `${API}/DramaList/Episode/147731.png?err=false&ts=&time=&kkey=${VIDEO_KEY}`;
const SUBTITLES = `${API}/Sub/147731?kkey=${SUBTITLES_KEY}`;

const QUEEN_OF_TEARS: TitleHints = {
	name: 'Queen of Tears',
	originalName: '눈물의 여왕',
	year: 2024,
	countries: ['KR']
};
const EPISODE_1 = { kind: 'episode', tmdbId: 215720, season: 1, episode: 1 } as const;

const HOST = {
	[SEARCH]: fixtureText('capella-search-queen-of-tears.json'),
	[DETAILS]: fixtureText('capella-details-queen-of-tears.json'),
	[SOURCES]: fixtureText('capella-sources.json'),
	[SUBTITLES]: fixtureText('capella-subtitles.json')
};

describe('kkey', () => {
	it('hashes like KissKH’s player, past 32 bits and below zero', () => {
		const fields = (episode: number): string =>
			`|${String(episode)}||mg3c3b04ba|2.8.10|62f176f3bb1b5b8e70e39932ad34a0c7|4830201|kisskh|kisskh|kisskh|kisskh|kisskh|kisskh|00|`;
		expect(playerHash(fields(58696))).toBe(7456665760);
		expect(playerHash(fields(161586))).toBe(-220987441);
	});

	it('seals the fields as KissKH’s player does', async () => {
		expect(await kisskhKey(147731, 'video')).toBe(VIDEO_KEY);
		expect(await kisskhKey(147731, 'subtitles')).toBe(SUBTITLES_KEY);
	});
});

describe('namesSeason', () => {
	it('reads the season KissKH writes in a name', () => {
		const sweetHome = { ...QUEEN_OF_TEARS, name: 'Sweet Home', originalName: undefined };
		expect(namesSeason('Sweet Home Season 2', sweetHome, 2)).toBe(true);
		expect(namesSeason('Sweet Home Season 1', sweetHome, 1)).toBe(true);
		expect(namesSeason('Sweet Home', sweetHome, 1)).toBe(true);
		expect(namesSeason('Sweet Home', sweetHome, 2)).toBe(false);
		expect(namesSeason('Sweet Home Season 2', sweetHome, 3)).toBe(false);
		const playlist = { ...sweetHome, name: 'Hospital Playlist' };
		expect(namesSeason('Hospital Playlist 2 (2021)', playlist, 2)).toBe(true);
		const souls = { ...sweetHome, name: 'Alchemy of Souls' };
		expect(namesSeason('Alchemy of Souls Season 2: Light and Shadow', souls, 2)).toBe(true);
	});

	it('takes either of two joined names, and a movie only by its whole name', () => {
		const alchemy = { ...QUEEN_OF_TEARS, name: 'Alchemy Supreme', originalName: undefined };
		expect(namesSeason('Dan Dao Zhizun - Alchemy Supreme', alchemy, 1)).toBe(true);
		const busan = { ...alchemy, name: 'Train to Busan' };
		expect(namesSeason('Train to Busan', busan, undefined)).toBe(true);
		expect(namesSeason('Train to Busan 2', busan, undefined)).toBe(false);
		expect(namesSeason('Train', busan, undefined)).toBe(false);
	});
});

describe('Capella', () => {
	it('finds a series’ episode, its video and subtitles, through the host fetch', async () => {
		const host = fakeStreamHost(HOST);
		const reply = await requestCapellaReply(
			EPISODE_1,
			QUEEN_OF_TEARS,
			host.fetch,
			AbortSignal.timeout(1000)
		);
		if (!reply.ok) expect.unreachable(reply.reason);
		expect(reply.value.url).toBe('https://hls.cdnvideo11.shop/hls07/8714/Ep1_index.m3u8');
		expect(reply.value.format).toBe('hls');
		expect(reply.value.headerSet).toBe('kisskh');
		expect(reply.value.matchedByName).toBe(true);
		expect(reply.value.captions.map(({ language, label }) => [language, label])).toStrictEqual([
			['en', 'English'],
			['id', 'Indonesia'],
			['ms', 'Malay'],
			['ar', 'Arabic'],
			['km', 'Khmer'],
			['fr', 'French']
		]);
		expect(host.requests.every(({ headerSet }) => headerSet === 'kisskh')).toBe(true);
	});

	it('takes an MP4 file as such', async () => {
		const host = fakeStreamHost({ ...HOST, [SOURCES]: fixtureText('capella-sources-mp4.json') });
		const reply = await requestCapellaReply(
			EPISODE_1,
			QUEEN_OF_TEARS,
			host.fetch,
			AbortSignal.timeout(1000)
		);
		expect(reply.ok && reply.value.format).toBe('progressiveMp4');
	});

	it('leaves out a title of another country, kind, or season', async () => {
		const host = fakeStreamHost(HOST);
		const notFound = providerFailure('notFound', 'KissKH has no title that agrees with it');
		const ask = (media: Parameters<typeof requestCapellaReply>[0], title: TitleHints) =>
			requestCapellaReply(media, title, host.fetch, AbortSignal.timeout(1000));
		// Queen of Tears' Turkish remake, from 2025, shares its English name.
		expect(await ask(EPISODE_1, { ...QUEEN_OF_TEARS, countries: ['TR'] })).toStrictEqual(notFound);
		expect(await ask({ kind: 'movie', tmdbId: 1 }, QUEEN_OF_TEARS)).toStrictEqual(notFound);
		expect(await ask({ ...EPISODE_1, season: 2 }, QUEEN_OF_TEARS)).toStrictEqual(notFound);
		expect(await ask({ ...EPISODE_1, episode: 30 }, QUEEN_OF_TEARS)).toStrictEqual(notFound);
	});

	it('reports an episode without a video, and a video it can’t play', async () => {
		const ask = (sources: string) =>
			requestCapellaReply(
				EPISODE_1,
				QUEEN_OF_TEARS,
				fakeStreamHost({ ...HOST, [SOURCES]: sources }).fetch,
				AbortSignal.timeout(1000)
			);
		expect(await ask('{"Video":""}')).toStrictEqual(
			providerFailure('notFound', 'KissKH has no video of it')
		);
		expect(await ask('{"Video":"https://dood.yt/e/pm9th37c24ay"}')).toStrictEqual(
			providerFailure('outdated', 'KissKH video is neither HLS nor MP4')
		);
	});

	it('reports KissKH refusing its key', async () => {
		const host = fakeStreamHost({ ...HOST, [SOURCES]: 403 });
		const reply = await requestCapellaReply(
			EPISODE_1,
			QUEEN_OF_TEARS,
			host.fetch,
			AbortSignal.timeout(1000)
		);
		expect(!reply.ok && reply.status).toBe('blocked');
	});

	it('plays without subtitles when their list fails', async () => {
		const host = fakeStreamHost({ ...HOST, [SUBTITLES]: 500 });
		const reply = await requestCapellaReply(
			EPISODE_1,
			QUEEN_OF_TEARS,
			host.fetch,
			AbortSignal.timeout(1000)
		);
		expect(reply.ok && reply.value.captions).toStrictEqual([]);
	});

	it('is asked only with the title’s names, and never for a special', () => {
		const context = {
			fetch: fakeStreamHost({}).fetch,
			episodePlace: undefined,
			title: QUEEN_OF_TEARS,
			runtime: undefined
		};
		expect(capellaProviders(EPISODE_1, context).providers.map(({ name }) => name)).toStrictEqual([
			'Capella'
		]);
		expect(capellaProviders(EPISODE_1, { ...context, title: undefined }).providers).toStrictEqual(
			[]
		);
		expect(capellaProviders({ ...EPISODE_1, season: 0 }, context).providers).toStrictEqual([]);
	});
});

describe('kisskhCaptions', () => {
	it('leaves out its encrypted files and anything but SRT and WebVTT', () => {
		expect(
			kisskhCaptions([
				{ src: 'https://sub.host/Ep1.en.txt1', label: 'English', land: 'en' },
				{ src: 'https://sub.host/Ep1.en.srt', label: '', land: 'en' },
				{ src: 'https://sub.host/Ep1.ko.vtt', label: 'Korean', land: 'xx-unknown' }
			]).map(({ url, language, label, format }) => [url, language, label, format])
		).toStrictEqual([
			['https://sub.host/Ep1.en.srt', 'en', 'captions', 'srt'],
			['https://sub.host/Ep1.ko.vtt', undefined, 'Korean', 'vtt']
		]);
	});
});
