/**
 * Tests of seek-preview thumbnails: parsing Light's and Nebula's recorded indexes, refusing
 * cues that aren't images, finding the thumbnail of a moment, and fetching an index from a fake
 * stream host.
 * @module
 */
import { describe, expect, it } from 'vitest';
import { getThumbnails, PLAYBACK_HEADERS, thumbnailAt, type Thumbnail } from '../src/index.ts';
import { parseThumbnails } from '../src/thumbnails.ts';
import { fakeStreamHost, fixtureText } from './helpers.ts';

const LIGHT_INDEX =
	'https://lightspeed.st/hls/8e7e7dad-ed31-47d4-8243-925232bdeae3/1/thumbnails/thumbnails.vtt';
const LIGHT_SPRITE =
	'https://lightspeed.st/hls/8e7e7dad-ed31-47d4-8243-925232bdeae3/1/thumbnails/sprite-0.jpg';
const NEBULA_INDEX =
	'https://nebula.bright67.online/hls/71809340-410e-42a6-bfe9-5bc36815df55/thumbnails/thumbnails.vtt';

/** The thumbnails of an index; fails the test when it can't be read. */
function parsed(text: string, indexUrl: string): readonly Thumbnail[] {
	const thumbnails = parseThumbnails(text, indexUrl);
	if (!thumbnails.ok) expect.unreachable(thumbnails.error.message);
	return thumbnails.value;
}

describe('parseThumbnails', () => {
	it("reads Light's index: 10-second tiles of 160 × 90 in a sprite next to it", () => {
		const thumbnails = parsed(fixtureText('light-thumbnails.vtt'), LIGHT_INDEX);
		expect(thumbnails).toHaveLength(7);
		expect(thumbnails[0]).toStrictEqual({
			start: 0,
			end: 10,
			imageUrl: LIGHT_SPRITE,
			rectangle: { x: 0, y: 0, width: 160, height: 90 }
		});
		expect(thumbnails[1]?.rectangle).toStrictEqual({ x: 160, y: 0, width: 160, height: 90 });
		expect(thumbnails[6]).toStrictEqual({
			start: 8880,
			end: 8888.299,
			imageUrl: LIGHT_SPRITE,
			rectangle: { x: 2880, y: 2610, width: 160, height: 90 }
		});
	});

	it("reads Nebula's index, in the same layout", () => {
		const thumbnails = parsed(fixtureText('nebula-thumbnails.vtt'), NEBULA_INDEX);
		expect(thumbnails[0]?.imageUrl).toBe(
			'https://nebula.bright67.online/hls/71809340-410e-42a6-bfe9-5bc36815df55/thumbnails/sprite.jpg'
		);
		expect(thumbnails.at(-1)?.rectangle).toStrictEqual({ x: 640, y: 5760, width: 160, height: 90 });
		expect(thumbnails.at(-1)?.end).toBe(6449.664);
	});

	it('accepts whole images, absolute URLs and the pixel unit, and sorts by time', () => {
		const text =
			'WEBVTT\n\n00:05.000 --> 00:10.000\nhttps://cdn.example/b.jpg#xywh=pixel:1,2,3,4\n\n00:00.000 --> 00:05.000\na.jpg\n';
		expect(parsed(text, 'https://host/thumbs/index.vtt')).toStrictEqual([
			{ start: 0, end: 5, imageUrl: 'https://host/thumbs/a.jpg', rectangle: undefined },
			{
				start: 5,
				end: 10,
				imageUrl: 'https://cdn.example/b.jpg',
				rectangle: { x: 1, y: 2, width: 3, height: 4 }
			}
		]);
	});

	it("refuses an index whose cues aren't https: images with a pixel rectangle", () => {
		for (const payload of [
			'',
			'a picture',
			'http://host/a.jpg',
			'a.jpg#xywh=percent:0,0,50,50',
			'a.jpg#xywh=0,0,0,90',
			'a.jpg#t=10'
		]) {
			const thumbnails = parseThumbnails(
				`WEBVTT\n\n00:00.000 --> 00:10.000\n${payload}\n`,
				LIGHT_INDEX
			);
			expect(!thumbnails.ok && thumbnails.error.kind, payload).toBe('invalidResponse');
		}
		const notWebVtt = parseThumbnails('<html>', LIGHT_INDEX);
		expect(!notWebVtt.ok && notWebVtt.error.kind).toBe('invalidResponse');
	});
});

describe('thumbnailAt', () => {
	const thumbnails = parsed(fixtureText('light-thumbnails.vtt'), LIGHT_INDEX);

	it('finds the thumbnail covering a moment', () => {
		expect(thumbnailAt(thumbnails, 0)?.rectangle?.x).toBe(0);
		expect(thumbnailAt(thumbnails, 9.999)?.rectangle?.x).toBe(0);
		expect(thumbnailAt(thumbnails, 10)?.rectangle?.x).toBe(160);
		expect(thumbnailAt(thumbnails, 55)?.rectangle?.x).toBe(800);
		expect(thumbnailAt(thumbnails, 8888)?.rectangle?.x).toBe(2880);
	});

	it('finds none before the first, after the last, or in a gap', () => {
		expect(thumbnailAt(thumbnails, -1)).toBeUndefined();
		expect(thumbnailAt(thumbnails, 8888.299)).toBeUndefined();
		// The fixture skips from 01:00 to 2:28:00.
		expect(thumbnailAt(thumbnails, 4000)).toBeUndefined();
		expect(thumbnailAt([], 0)).toBeUndefined();
	});
});

describe('getThumbnails', () => {
	it('fetches the index with the playback headers', async () => {
		const host = fakeStreamHost({ [LIGHT_INDEX]: fixtureText('light-thumbnails.vtt') });
		const thumbnails = await getThumbnails(LIGHT_INDEX, {
			headerSet: 'cinejoy',
			fetch: host.fetch
		});
		expect(thumbnails.ok && thumbnails.value.length).toBe(7);
		expect(host.requests).toStrictEqual([
			{ url: LIGHT_INDEX, headers: PLAYBACK_HEADERS.cinejoy, headerSet: 'cinejoy' }
		]);
	});

	it('reports a refused request and an unreadable index', async () => {
		const refused = await getThumbnails(LIGHT_INDEX, {
			headerSet: 'cinejoy',
			fetch: fakeStreamHost({ [LIGHT_INDEX]: 403 }).fetch
		});
		expect(refused).toStrictEqual({
			ok: false,
			error: {
				kind: 'upstream',
				message:
					'lightspeed.st/hls/8e7e7dad-ed31-47d4-8243-925232bdeae3/1/thumbnails/thumbnails.vtt: HTTP 403',
				status: 403
			}
		});
		const missing = await getThumbnails(LIGHT_INDEX, {
			headerSet: 'cinejoy',
			fetch: fakeStreamHost({}).fetch
		});
		expect(!missing.ok && missing.error.kind).toBe('notFound');
		const broken = await getThumbnails(LIGHT_INDEX, {
			headerSet: 'cinejoy',
			fetch: fakeStreamHost({ [LIGHT_INDEX]: '<html></html>' }).fetch
		});
		expect(broken).toStrictEqual({
			ok: false,
			error: {
				kind: 'invalidResponse',
				message:
					'lightspeed.st/hls/8e7e7dad-ed31-47d4-8243-925232bdeae3/1/thumbnails/thumbnails.vtt: not a WebVTT file'
			}
		});
	});

	it('reports an aborted request', async () => {
		const aborted = await getThumbnails(LIGHT_INDEX, {
			headerSet: 'cinejoy',
			fetch: fakeStreamHost({}).fetch,
			signal: AbortSignal.abort()
		});
		expect(!aborted.ok && aborted.error.kind).toBe('aborted');
	});
});
