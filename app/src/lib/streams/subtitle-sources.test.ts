/**
 * Tests of the subtitle files offered: provider captions first, the service's own files only,
 * grouped by language, and the preferred language's file among them.
 * @module
 */

import { describe, expect, it } from 'vitest';
import type { ProviderCaption } from './playable-stream.ts';
import {
	groupByLanguage,
	listedSubtitlesOf,
	preferredSource,
	subtitleSources,
	type SubtitleSource
} from './subtitle-sources.ts';

const captions: readonly ProviderCaption[] = [
	{
		url: 'https://light.example.com/subtitles/sub-en-sdh.vtt',
		language: 'en',
		label: 'sub-en-sdh',
		format: 'vtt',
		hearingImpaired: true
	},
	{
		url: 'https://light.example.com/subtitles/sub-xx.vtt',
		language: undefined,
		label: 'sub-xx',
		format: 'vtt',
		hearingImpaired: false
	}
];

describe('listedSubtitlesOf', () => {
	it('keeps only the files on the service’s own origin', () => {
		expect(
			listedSubtitlesOf([
				{
					url: 'https://subs2.wing.st/file/1.srt',
					language: 'fr',
					name: 'Movie.2010.1080p.srt',
					format: 'srt',
					source: 'opensubs'
				},
				{
					url: 'https://elsewhere.example.com/2.srt',
					language: 'en',
					name: 'other.srt',
					format: 'srt',
					source: 'shegu'
				}
			])
		).toEqual([
			{
				url: 'https://subs2.wing.st/file/1.srt',
				language: 'fr',
				name: 'Movie.2010.1080p.srt',
				format: 'srt'
			}
		]);
	});
});

describe('subtitleSources and groupByLanguage', () => {
	it('lists the provider’s captions first, then groups by language in that order', () => {
		const sources = subtitleSources(captions, [
			{ url: 'https://subs2.wing.st/file/1.srt', language: 'fr', name: 'a.srt', format: 'srt' },
			{ url: 'https://subs2.wing.st/file/2.srt', language: 'en', name: 'b.srt', format: 'srt' },
			{ url: 'https://subs2.wing.st/file/2.srt', language: 'en', name: 'b.srt', format: 'srt' }
		]);
		expect(sources.map((source) => source.id)).toEqual([
			'provider:https://light.example.com/subtitles/sub-en-sdh.vtt',
			'provider:https://light.example.com/subtitles/sub-xx.vtt',
			'service:https://subs2.wing.st/file/1.srt',
			'service:https://subs2.wing.st/file/2.srt'
		]);
		expect(
			groupByLanguage(sources).map(({ language, sources: grouped }) => [
				language,
				grouped.map((source) => source.name)
			])
		).toEqual([
			['en', ['sub-en-sdh', 'b.srt']],
			[undefined, ['sub-xx']],
			['fr', ['a.srt']]
		]);
	});
});

function source(id: string, language: string | undefined): SubtitleSource {
	return {
		id,
		origin: id.startsWith('provider') ? 'provider' : 'service',
		url: `https://subs.example.com/${id}.srt`,
		language,
		name: id,
		format: 'srt',
		hearingImpaired: false
	};
}

describe('preferredSource', () => {
	const sources = [
		source('provider-en', 'en'),
		source('service-fr', 'fr'),
		source('service-en', 'en')
	];

	it('takes the first file of the language, the provider’s first', () => {
		expect(preferredSource(sources, 'en')?.id).toBe('provider-en');
		expect(preferredSource(sources, 'fr')?.id).toBe('service-fr');
	});

	it('takes nothing without a preferred language, or without its files', () => {
		expect(preferredSource(sources, undefined)).toBeUndefined();
		expect(preferredSource(sources, 'de')).toBeUndefined();
	});
});
