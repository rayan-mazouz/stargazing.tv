/**
 * Tests of a stream reduced to what this device decodes, and of the order of streams.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { seconds } from '#lib/seconds.ts';
import { playable, telescopeStream, telescopeVariant } from './fixtures/streams.ts';
import {
	comparePlayableStreams,
	languageOf,
	playableStream,
	qualityHeight
} from './playable-stream.ts';

describe('playableStream', () => {
	const stream = telescopeStream('Light', [
		telescopeVariant(2160, { hdr: true }),
		telescopeVariant(1080),
		telescopeVariant(720)
	]);

	const [uhd, fullHd, hd] = stream.variants;

	it('keeps the decodable variants and starts with the best of them', () => {
		const result = playableStream(
			stream,
			[fullHd, hd].filter((each) => each !== undefined)
		);
		expect(result?.variants.map((variant) => variant.height)).toEqual([1080, 720]);
		expect(result?.startVariant.height).toBe(1080);
		expect(result?.duration).toBe(3600);
		const all = [uhd, fullHd].filter((each) => each !== undefined);
		expect(playableStream(stream, all)?.startVariant.height).toBe(2160);
	});

	it("carries the provider's header set, audio and skip times", () => {
		const vega = {
			...telescopeStream('Vega', [telescopeVariant(1080)]),
			headerSet: 'megaplay',
			audio: 'original',
			skipTimes: {
				intro: [{ start: 0, end: 163 }],
				recap: [],
				outro: [{ start: 1430, end: 1440 }],
				preview: []
			}
		} as const;
		const result = playableStream(vega, vega.variants);
		expect(result?.headerSet).toBe('megaplay');
		expect(result?.audio).toBe('original');
		expect(result?.inAudioLanguage).toBe(false);
		expect(result?.skipSegments).toEqual({
			intro: [{ start: 0, end: 163 }],
			recap: [],
			outro: [{ start: 1430, end: 1440 }]
		});
		const dub = { ...vega, audio: 'englishDub', skipTimes: undefined } as const;
		expect(playableStream(dub, dub.variants)?.inAudioLanguage).toBe(true);
		expect(playableStream(dub, dub.variants)?.skipSegments).toBeUndefined();
	});

	it('counts the audio as English unless a track names another language', () => {
		const rendition = (language: string | undefined, url: string) => ({
			url,
			name: language ?? 'Track',
			language,
			group: 'audio',
			isDefault: false,
			channels: undefined,
			codec: undefined
		});
		const variants = [telescopeVariant(1080, { audioGroup: 'audio' })];
		const withTracks = (...tracks: ReturnType<typeof rendition>[]) => {
			const separate = { ...telescopeStream('Light', variants), audioRenditions: tracks };
			return playableStream(separate, separate.variants)?.inAudioLanguage;
		};
		expect(withTracks(rendition('ja', 'https/ja'), rendition('en-US', 'https/en'))).toBe(true);
		expect(withTracks(rendition('eng', 'https/en'))).toBe(true);
		expect(withTracks(rendition('ja', 'https/ja'))).toBe(false);
		// The stream API's providers count as English unless a track names another language.
		expect(withTracks(rendition(undefined, 'https/unknown'))).toBe(true);
		expect(withTracks(rendition('und', 'https/und'))).toBe(true);
		expect(withTracks(rendition('mul', 'https/mul'))).toBe(true);
		expect(playableStream(stream, [telescopeVariant(1080)])?.inAudioLanguage).toBe(true);
	});

	it('ranks the variants as probed, by nominal height', () => {
		// Probing found a letterboxed 2592×1080 behind one "1080p", and 1920×802 behind the other.
		const wide = telescopeVariant(1080, { width: 2592, height: 1080, url: 'https://a/wide' });
		const letterboxed = telescopeVariant(1080, { width: 1920, height: 802, bandwidth: 1 });
		const result = playableStream(stream, [letterboxed, telescopeVariant(720), wide]);
		expect(result?.variants.map((variant) => variant.nominalHeight)).toEqual([1458, 1080, 720]);
		expect(result?.startVariant.url).toBe('https://a/wide');
		expect(result?.variants[1]?.height).toBe(802);
	});

	it("names each variant's audio: its group's default track, or the group's first", () => {
		const rendition = (url: string, group: string, isDefault: boolean) => ({
			url,
			name: url,
			language: undefined,
			group,
			isDefault,
			channels: undefined,
			codec: undefined
		});
		const separate = {
			...telescopeStream('Light', []),
			audioRenditions: [
				rendition('https://a/commentary', 'main', false),
				rendition('https://a/english', 'main', true),
				rendition('https://a/stereo', 'low', false)
			]
		};
		const result = playableStream(separate, [
			telescopeVariant(1080, { audioGroup: 'main' }),
			telescopeVariant(720, { audioGroup: 'low' }),
			telescopeVariant(480)
		]);
		expect(result?.variants.map((variant) => variant.audioPlaylistUrl)).toEqual([
			'https://a/english',
			'https://a/stereo',
			undefined
		]);
	});

	it('starts Vega’s original version on its Japanese track when its file has an English one too', () => {
		// MegaPlay's recent episodes: one file for both versions, with a Japanese and an English track.
		const track = (language: string, isDefault: boolean) => ({
			url: `https://a/${language}`,
			name: language,
			language,
			group: 'aac',
			isDefault,
			channels: undefined,
			codec: undefined
		});
		const shared = (audio: 'original' | 'englishDub') => ({
			...telescopeStream('Vega', []),
			audio,
			audioRenditions: [track('ja', true), track('en', false)]
		});
		const start = (audio: 'original' | 'englishDub') => {
			const result = playableStream(shared(audio), [telescopeVariant(1080, { audioGroup: 'aac' })]);
			return [result?.startVariant.audioPlaylistUrl, result?.inAudioLanguage];
		};
		expect(start('original')).toEqual(['https://a/ja', false]);
		expect(start('englishDub')).toEqual(['https://a/en', true]);
	});

	it('starts on the English track of segments carrying several, or on their first', () => {
		const rigel = (languages: readonly (string | undefined)[]) => {
			const stream = {
				...telescopeStream('Rigel', [telescopeVariant(720)]),
				muxedAudio: languages.map((language, index) => ({ index, language }))
			};
			return playableStream(stream, stream.variants);
		};
		const squidGame = rigel(['ko', 'en', 'hi']);
		expect(squidGame?.muxedAudio).toEqual([
			{ index: 0, language: 'ko' },
			{ index: 1, language: 'en' },
			{ index: 2, language: 'hi' }
		]);
		expect(squidGame?.startMuxedAudio).toBe(1);
		expect(squidGame?.inAudioLanguage).toBe(true);
		const korean = rigel(['ko', 'hi']);
		expect(korean?.startMuxedAudio).toBe(0);
		expect(korean?.inAudioLanguage).toBe(false);
		// A track in no named language counts as English, as a separate one does.
		expect(rigel([undefined, 'ko'])?.inAudioLanguage).toBe(true);
		expect(rigel([])?.startMuxedAudio).toBeUndefined();
	});

	it('starts on the track in the audio language when the stream has one', () => {
		const muxed = {
			...telescopeStream('Rigel', [telescopeVariant(720)]),
			muxedAudio: [
				{ index: 0, language: 'ko' },
				{ index: 1, language: 'en' },
				{ index: 2, language: 'hi' }
			]
		};
		const hindi = playableStream(muxed, muxed.variants, false, 2, 'hi');
		expect(hindi?.startMuxedAudio).toBe(2);
		expect(hindi?.startLanguage).toBe('hi');
		expect(hindi?.inAudioLanguage).toBe(true);
		expect(hindi?.audioLanguages).toEqual(['hi', 'ko', 'en']);
		const french = playableStream(muxed, muxed.variants, false, 2, 'fr');
		expect([french?.startMuxedAudio, french?.startLanguage, french?.inAudioLanguage]).toEqual([
			1,
			'en',
			false
		]);
		const track = (language: string) => ({
			url: `https://a/${language}`,
			name: language,
			language,
			group: 'aac',
			isDefault: language === 'en',
			channels: undefined,
			codec: undefined
		});
		const separate = {
			...telescopeStream('Light', [telescopeVariant(1080, { audioGroup: 'aac' })]),
			audioRenditions: [track('en'), track('fr')]
		};
		const vf = playableStream(separate, separate.variants, false, 1, 'fr');
		expect(vf?.startVariant.audioPlaylistUrl).toBe('https://a/fr');
		expect(vf?.inAudioLanguage).toBe(true);
		const dubbed = { ...telescopeStream('Betelgeuse', [telescopeVariant(720)]), language: 'fr' };
		expect(playableStream(dubbed, dubbed.variants, false, 2, 'fr')?.inAudioLanguage).toBe(true);
	});

	it('keeps the thumbnails a provider lists, their images through the stream proxy', () => {
		const sprite = 'https://img1.host/sprite/1.jpg';
		const rigel = {
			...telescopeStream('Rigel', [telescopeVariant(720)]),
			headerSet: 'castle',
			thumbnails: [
				{ start: 0, end: 5, imageUrl: sprite, rectangle: { x: 192, y: 0, width: 192, height: 108 } }
			]
		} as const;
		const playableRigel = playableStream(rigel, rigel.variants);
		expect(playableRigel?.thumbnails?.at(seconds(2))).toEqual({
			start: 0,
			end: 5,
			imageUrl: `/stream?url=${encodeURIComponent(sprite)}&headers=castle`,
			rectangle: { x: 192, y: 0, width: 192, height: 108 }
		});
		expect(playableStream(stream, stream.variants)?.thumbnails).toBeUndefined();
	});

	it('names the languages a stream plays, the one it starts on first', () => {
		const betelgeuse = {
			...telescopeStream('Betelgeuse', [telescopeVariant(720)]),
			language: 'fr'
		};
		const vf = playableStream(betelgeuse, betelgeuse.variants);
		expect(vf?.audioLanguages).toEqual(['fr']);
		expect(vf?.inAudioLanguage).toBe(false);
		const rigel = {
			...telescopeStream('Rigel', [telescopeVariant(720)]),
			muxedAudio: [
				{ index: 0, language: 'ko' },
				{ index: 1, language: 'en' }
			]
		};
		expect(playableStream(rigel, rigel.variants)?.audioLanguages).toEqual(['en', 'ko']);
		// Audio that names no language counts as English.
		expect(playableStream(stream, stream.variants)?.audioLanguages).toEqual(['en']);
	});

	it('names the track a dubbed provider’s file starts on, before the provider’s language', () => {
		const track = (language: string) => ({
			url: `https://a/${language}`,
			name: language,
			language,
			group: 'aac',
			isDefault: language === 'fr',
			channels: undefined,
			codec: undefined
		});
		const multi = {
			...telescopeStream('Betelgeuse', [telescopeVariant(1080, { audioGroup: 'aac' })]),
			language: 'fr',
			audioRenditions: [track('fr'), track('en')]
		};
		const english = playableStream(multi, multi.variants, false, 2, 'en');
		expect([english?.startLanguage, english?.inAudioLanguage]).toEqual(['en', true]);
		expect(english?.audioLanguages).toEqual(['en', 'fr']);
		const french = playableStream(multi, multi.variants, false, 2, 'fr');
		expect([french?.startLanguage, french?.inAudioLanguage]).toEqual(['fr', true]);
	});

	it('reads ISO 639-2 and RFC 5646 tags as ISO 639-1', () => {
		expect(
			['fre', 'fra', 'eng', 'en-US', 'pt-BR', 'kor', 'und', 'mul', '', 'english'].map(languageOf)
		).toEqual(['fr', 'fr', 'en', 'en', 'pt', 'ko', undefined, undefined, undefined, undefined]);
	});

	it('gives nothing when no variant decodes', () => {
		expect(playableStream(stream, [])).toBeUndefined();
	});
});

describe('comparePlayableStreams', () => {
	it('orders by nominal height, then bandwidth, an unknown size last', () => {
		const streams = [
			playable('Polaris', undefined),
			playable('Nebula', 720),
			playable('Light', 1080)
		];
		expect(
			streams
				.toSorted((first, second) => comparePlayableStreams(first, second, 'original'))
				.map((stream) => stream.provider)
		).toEqual(['Light', 'Nebula', 'Polaris']);
	});
});

describe('qualityHeight', () => {
	it('snaps a nominal height to the nearest usual resolution', () => {
		expect(qualityHeight({ nominalHeight: 1080 })).toBe(1080);
		// A letterboxed 1916×800 (nominal 1078), a 2592×1080 (1458), a 1280×536 (720).
		expect(qualityHeight({ nominalHeight: 1078 })).toBe(1080);
		expect(qualityHeight({ nominalHeight: 1458 })).toBe(1440);
		expect(qualityHeight({ nominalHeight: 720 })).toBe(720);
		expect(qualityHeight({ nominalHeight: 3000 })).toBe(2160);
		expect(qualityHeight({ nominalHeight: 100 })).toBe(144);
		expect(qualityHeight({ nominalHeight: undefined })).toBeUndefined();
	});
});
