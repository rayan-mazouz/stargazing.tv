/**
 * Tests of skip times: mapping TheIntroDB's recorded replies, refusing malformed ranges, and the
 * request `getSkipTimes` sends, its 404 and Cloudflare's refusal.
 * @module
 */
import { describe, expect, it, vi } from 'vitest';
import { getSkipTimes } from '../src/index.ts';
import { parseSkipTimes } from '../src/skip-times.ts';
import { fixtureJson } from './helpers.ts';

describe('parseSkipTimes', () => {
	it("maps TheIntroDB's milliseconds to seconds, credits to outro", () => {
		expect(parseSkipTimes(fixtureJson('skip-times-breaking-bad-s1e1.json'))).toStrictEqual({
			ok: true,
			value: {
				intro: [{ start: 228.626, end: 246.506 }],
				recap: [],
				outro: [{ start: 3432.904, end: undefined }],
				preview: []
			}
		});
	});

	it('starts a range without a start at the beginning', () => {
		expect(parseSkipTimes(fixtureJson('skip-times-inception.json'))).toStrictEqual({
			ok: true,
			value: {
				intro: [{ start: 0, end: 38 }],
				recap: [],
				outro: [{ start: 8455.447, end: undefined }],
				preview: []
			}
		});
	});

	it('drops parts of no length (an unknown part reads 0/0)', () => {
		const parsed = parseSkipTimes({
			intro: [{ start_ms: 0, end_ms: 38000 }],
			recap: [{ start_ms: 5000, end_ms: 5000 }],
			credits: [{ start_ms: 0, end_ms: 0 }],
			preview: null
		});
		expect(parsed).toStrictEqual({
			ok: true,
			value: {
				intro: [{ start: 0, end: 38 }],
				recap: [],
				outro: [],
				preview: []
			}
		});
	});

	it('refuses malformed ranges', () => {
		for (const reply of [
			null,
			{ intro: {} },
			{ intro: [{ start_ms: '1', end_ms: 2 }] },
			{ recap: [{ start_ms: 5000, end_ms: 1000 }] },
			{ preview: [{ start_ms: -1 }] }
		]) {
			const skipTimes = parseSkipTimes(reply);
			expect(!skipTimes.ok && skipTimes.error.kind, JSON.stringify(reply)).toBe('invalidResponse');
		}
	});
});

describe('getSkipTimes', () => {
	it('asks for an episode, and turns a 404 into empty lists', async () => {
		const urls: string[] = [];
		vi.stubGlobal('fetch', (url: string) => {
			urls.push(url);
			return Promise.resolve(
				Response.json(
					{ error: 'media not found for provided season/episode', code: 'episode_not_found' },
					{ status: 404 }
				)
			);
		});
		expect(
			await getSkipTimes({ kind: 'episode', tmdbId: 1396, season: 9, episode: 9 })
		).toStrictEqual({ ok: true, value: { intro: [], recap: [], outro: [], preview: [] } });
		expect(urls).toStrictEqual([
			'https://api.theintrodb.org/v2/media?tmdb_id=1396&season=9&episode=9'
		]);
	});

	it("reports Cloudflare's refusal as upstream with its status", async () => {
		vi.stubGlobal('fetch', () =>
			Promise.resolve(new Response('Attention Required! | Cloudflare', { status: 403 }))
		);
		const skipTimes = await getSkipTimes({ kind: 'movie', tmdbId: 27205 });
		expect(!skipTimes.ok && skipTimes.error).toStrictEqual({
			kind: 'upstream',
			message: 'api.theintrodb.org/v2/media: HTTP 403',
			status: 403
		});
	});
});
