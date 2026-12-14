/**
 * Tests of the chapter lists providers serve: parsing Light's recorded chapters, and fetching
 * them from a fake stream host with the playback headers.
 * @module
 */
import { describe, expect, it } from 'vitest';
import { parseChapters } from '../src/chapters.ts';
import { getChapters, PLAYBACK_HEADERS } from '../src/index.ts';
import { fakeStreamHost, fixtureText } from './helpers.ts';

const LIGHT_CHAPTERS =
	'https://lightspeed.st/hls/8e7e7dad-ed31-47d4-8243-925232bdeae3/1/chapters.vtt';

describe('parseChapters', () => {
	it("reads Light's chapters of Inception, named, to the end credits", () => {
		const chapters = parseChapters(fixtureText('light-chapters.vtt'));
		if (!chapters.ok) expect.unreachable(chapters.error.message);
		expect(chapters.value).toHaveLength(15);
		expect(chapters.value[0]).toStrictEqual({ title: 'Washed Ashore', start: 0, end: 701.743 });
		expect(chapters.value[1]).toStrictEqual({
			title: 'Dream On A Train',
			start: 701.743,
			end: 1297.338
		});
		expect(chapters.value.at(-1)).toStrictEqual({
			title: 'End Credits',
			start: 8455.447,
			end: 8888.299
		});
	});

	it("joins a title's lines and sorts by time", () => {
		const text = 'WEBVTT\n\n00:10.000 --> 00:20.000\nPart\n Two \n\n00:00.000 --> 00:10.000\nOne\n';
		expect(parseChapters(text)).toStrictEqual({
			ok: true,
			value: [
				{ title: 'One', start: 0, end: 10 },
				{ title: 'Part Two', start: 10, end: 20 }
			]
		});
	});
});

describe('getChapters', () => {
	it('fetches the chapters with the playback headers', async () => {
		const host = fakeStreamHost({ [LIGHT_CHAPTERS]: fixtureText('light-chapters.vtt') });
		const chapters = await getChapters(LIGHT_CHAPTERS, { headerSet: 'cinejoy', fetch: host.fetch });
		expect(chapters.ok && chapters.value[2]?.title).toBe('A Paris Architect');
		expect(host.requests).toStrictEqual([
			{ url: LIGHT_CHAPTERS, headers: PLAYBACK_HEADERS.cinejoy, headerSet: 'cinejoy' }
		]);
	});

	it("reports a file that isn't WebVTT", async () => {
		const host = fakeStreamHost({ [LIGHT_CHAPTERS]: 'Not Found' });
		expect(
			await getChapters(LIGHT_CHAPTERS, { headerSet: 'cinejoy', fetch: host.fetch })
		).toStrictEqual({
			ok: false,
			error: {
				kind: 'invalidResponse',
				message:
					'lightspeed.st/hls/8e7e7dad-ed31-47d4-8243-925232bdeae3/1/chapters.vtt: not a WebVTT file'
			}
		});
	});
});
