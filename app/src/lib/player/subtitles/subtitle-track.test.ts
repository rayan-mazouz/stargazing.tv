/**
 * Tests of the subtitles picked automatically: the language given, following the stream that
 * plays, and never over the user's choice.
 * @module
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SubtitleSource } from '#lib/streams/subtitle-sources.ts';
import { SubtitleTrack } from './subtitle-track.svelte.ts';

/** A file of the subtitle service in `language`. */
function source(language: string): SubtitleSource {
	const url = `https://subs2.wing.st/sub/${language}.srt`;
	return { id: url, origin: 'service', url, language, format: 'srt', hearingImpaired: false };
}

const SOURCES = [source('en'), source('fr')];

beforeEach(() => {
	vi.stubGlobal('fetch', () =>
		Promise.resolve(new Response('1\n00:00:01,000 --> 00:00:02,000\nHello\n'))
	);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('SubtitleTrack.autoPick', () => {
	it('shows the language given, and follows it as the stream that plays changes', () => {
		const track = new SubtitleTrack();
		track.autoPick(SOURCES, 'en');
		expect(track.choice).toMatchObject({ kind: 'language', language: 'en' });
		// The dub starts: its audio is English, so nothing is picked now.
		track.autoPick(SOURCES, undefined);
		expect(track.choice).toEqual({ kind: 'off' });
		track.autoPick(SOURCES, 'fr');
		expect(track.choice).toMatchObject({ kind: 'language', language: 'fr' });
		track.dispose();
	});

	it("never changes the user's choice", () => {
		const track = new SubtitleTrack();
		track.autoPick(SOURCES, 'en');
		track.off();
		track.autoPick(SOURCES, 'en');
		expect(track.choice).toEqual({ kind: 'off' });
		track.select('fr', [source('fr')]);
		track.autoPick(SOURCES, undefined);
		expect(track.choice).toMatchObject({ kind: 'language', language: 'fr' });
		track.dispose();
	});

	it('picks again for a new video', () => {
		const track = new SubtitleTrack();
		track.off();
		track.reset();
		track.autoPick(SOURCES, 'en');
		expect(track.choice).toMatchObject({ kind: 'language', language: 'en' });
		track.dispose();
	});
});
