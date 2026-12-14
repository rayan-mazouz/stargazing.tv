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
	preferredSources,
	subtitleSources,
	type SubtitleSource
} from './subtitle-sources.ts';

const captions: readonly ProviderCaption[] = [
	{
		url: 'https://light.example.com/subtitles/sub-en-sdh.vtt',
		headerSet: 'cinejoy',
		language: 'en',
		label: 'sub-en-sdh',
		format: 'vtt',
		hearingImpaired: true
	},
	{
		url: 'https://light.example.com/subtitles/sub-xx.vtt',
		headerSet: 'cinejoy',
		language: undefined,
		label: 'sub-xx',
		format: 'vtt',
		hearingImpaired: false
	}
];

describe('listedSubtitlesOf', () => {
	it('keeps only the files on the service’s own origin, with their names', () => {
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
				format: 'srt',
				name: 'Movie.2010.1080p.srt'
			}
		]);
	});
});

describe('subtitleSources and groupByLanguage', () => {
	it('lists the provider’s captions first, leaving out those in an unknown language, then groups by language, best first', () => {
		const sources = subtitleSources(captions, [
			{
				url: 'https://subs2.wing.st/file/1.srt',
				language: 'fr',
				format: 'srt',
				name: 'Le.Voyage.srt'
			},
			{
				url: 'https://subs2.wing.st/file/2.srt',
				language: 'en',
				format: 'srt',
				name: 'Spirited.srt'
			},
			{
				url: 'https://subs2.wing.st/file/2.srt',
				language: 'en',
				format: 'srt',
				name: 'Spirited.srt'
			}
		]);
		expect(sources.map((source) => source.id)).toEqual([
			'provider:https://light.example.com/subtitles/sub-en-sdh.vtt',
			'service:https://subs2.wing.st/file/1.srt',
			'service:https://subs2.wing.st/file/2.srt'
		]);
		expect(
			groupByLanguage(sources).map(({ language, sources: grouped }) => [
				language,
				grouped.map((source) => source.id)
			])
		).toEqual([
			[
				'en',
				[
					'provider:https://light.example.com/subtitles/sub-en-sdh.vtt',
					'service:https://subs2.wing.st/file/2.srt'
				]
			],
			['fr', ['service:https://subs2.wing.st/file/1.srt']]
		]);
	});
});

describe('groupByLanguage', () => {
	it('lists English first, then the other languages in the order they came', () => {
		const sources = subtitleSources(
			[],
			['fr', 'de', 'en', 'fr'].map((language, index) => ({
				url: `https://subs2.wing.st/file/${String(index)}.srt`,
				language,
				format: 'srt' as const,
				name: `File ${String(index)}.srt`
			}))
		);
		expect(groupByLanguage(sources).map(({ language }) => language)).toEqual(['en', 'fr', 'de']);
	});
});

function source(id: string, language: string, hearingImpaired = false): SubtitleSource {
	const file = { id, url: `https://subs.example.com/${id}.srt`, language, hearingImpaired };
	return id.startsWith('provider')
		? { ...file, format: 'srt', origin: 'provider', headerSet: 'cinejoy' }
		: { ...file, format: 'srt', origin: 'service' };
}

describe('preferredSources', () => {
	const sources = [
		source('service-en', 'en'),
		source('provider-en-sdh', 'en', true),
		source('service-fr', 'fr'),
		source('provider-en', 'en')
	];

	it('ranks the files of the language: the provider’s captions, then its others, then the service’s', () => {
		expect(preferredSources(sources, 'en').map(({ id }) => id)).toEqual([
			'provider-en',
			'provider-en-sdh',
			'service-en'
		]);
		expect(preferredSources(sources, 'fr').map(({ id }) => id)).toEqual(['service-fr']);
	});

	it('takes nothing without a preferred language, or without its files', () => {
		expect(preferredSources(sources, undefined)).toEqual([]);
		expect(preferredSources(sources, 'de')).toEqual([]);
	});
});
