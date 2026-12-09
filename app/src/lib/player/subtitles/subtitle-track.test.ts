/**
 * Tests of the preferred language's file among those offered.
 * @module
 */

import { describe, expect, it } from 'vitest';
import type { SubtitleSource } from '#lib/streams/subtitle-sources.ts';
import { preferredSource } from './subtitle-track.svelte.ts';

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
