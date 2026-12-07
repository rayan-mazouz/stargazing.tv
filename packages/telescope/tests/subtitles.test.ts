/**
 * Tests of subtitle lists: mapping the service's recorded reply, leaving out other formats,
 * refusing other shapes, and the requests `getSubtitles` sends.
 * @module
 */
import { describe, expect, it, vi } from 'vitest';
import { getSubtitles } from '../src/index.ts';
import { parseSubtitles } from '../src/subtitles.ts';
import { fixtureJson, fixtureText } from './helpers.ts';

describe('parseSubtitles', () => {
	it("maps the service's entries", () => {
		const subtitles = parseSubtitles(fixtureJson('subtitles-breaking-bad-s1e1.json'));
		if (!subtitles.ok) expect.unreachable(subtitles.error.message);
		expect(subtitles.value).toHaveLength(4);
		expect(subtitles.value[0]).toStrictEqual({
			url: 'https://subs2.wing.st/sub/aHR0cHM6Ly9tYnBpbWFnZXMuY2h1YXhpbi5jb20vbW92aWVfYm94L3R2L3NydC8xLzUvMTI1Lzc4MjcwOS9CcmVha2luZyBCYWQgU2Vhc29uIDEgRXBpc29kZSAwMSAtIFBpbG90LnNydA',
			language: 'en',
			name: 'Breaking Bad Season 1 Episode 01 - Pilot.srt',
			format: 'srt',
			source: 'shegu'
		});
		expect(subtitles.value.map((subtitle) => subtitle.source)).toStrictEqual([
			'shegu',
			'shegu',
			'opensubs',
			'opensubs'
		]);
	});

	it('leaves out formats other than SRT and WebVTT', () => {
		const entry = {
			url: 'https://subs2.wing.st/sub/x',
			language: 'en',
			display: 'x.ass',
			type: 'ass',
			source: 'opensubs'
		};
		expect(parseSubtitles({ subtitles: [entry] })).toStrictEqual({ ok: true, value: [] });
	});

	it('refuses a reply of another shape', () => {
		for (const reply of [
			{},
			{ subtitles: [null] },
			{
				subtitles: [
					{ url: 'javascript:alert(1)', language: 'en', display: '', type: 'srt', source: '' }
				]
			}
		]) {
			const subtitles = parseSubtitles(reply);
			expect(!subtitles.ok && subtitles.error.kind, JSON.stringify(reply)).toBe('invalidResponse');
		}
	});
});

describe('getSubtitles', () => {
	it('asks for a movie or an episode', async () => {
		const urls: string[] = [];
		vi.stubGlobal('fetch', (url: string) => {
			urls.push(url);
			return Promise.resolve(new Response(fixtureText('subtitles-breaking-bad-s1e1.json')));
		});
		await getSubtitles({ kind: 'movie', tmdbId: 27205 });
		await getSubtitles({ kind: 'episode', tmdbId: 1396, season: 1, episode: 1 });
		expect(urls).toStrictEqual([
			'https://subs2.wing.st/subtitles?type=movie&tmdb=27205',
			'https://subs2.wing.st/subtitles?type=tv&tmdb=1396&season=1&episode=1'
		]);
	});

	it('throws on an invalid id, a bug in the caller', async () => {
		await expect(getSubtitles({ kind: 'movie', tmdbId: 0 })).rejects.toThrow(RangeError);
		await expect(
			getSubtitles({ kind: 'episode', tmdbId: 1396, season: 1.5, episode: 1 })
		).rejects.toThrow(RangeError);
		await expect(
			getSubtitles({ kind: 'episode', tmdbId: 1396, season: 1, episode: -1 })
		).rejects.toThrow(RangeError);
	});
});
