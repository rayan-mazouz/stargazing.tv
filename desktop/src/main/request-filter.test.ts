/**
 * Tests of the filter of `app` requests: other sites' frames, and the stream proxy as a document.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { isRefusedAppRequest } from './request-filter.ts';

const ORIGIN = 'app://stargazing';
const PAGE = 'app://stargazing/';
const STREAM = `app://stargazing/stream?url=${encodeURIComponent('https://cdn.example.com/a.ts')}&headers=cinejoy`;

describe('isRefusedAppRequest', () => {
	it("lets the page's own requests and the window's navigation through", () => {
		const own = { url: STREAM, resourceType: 'xhr', frameOrigin: 'app://stargazing' };
		const navigation = { url: PAGE, resourceType: 'mainFrame', frameOrigin: undefined };
		expect(isRefusedAppRequest(own, ORIGIN)).toBe(false);
		expect(isRefusedAppRequest(navigation, ORIGIN)).toBe(false);
	});

	it('lets requests without a frame (workers) through', () => {
		const worker = { url: STREAM, resourceType: 'xhr', frameOrigin: undefined };
		expect(isRefusedAppRequest(worker, ORIGIN)).toBe(false);
	});

	it('refuses requests from a frame of another origin', () => {
		const youtube = 'https://www.youtube-nocookie.com';
		expect(
			isRefusedAppRequest({ url: STREAM, resourceType: 'xhr', frameOrigin: youtube }, ORIGIN)
		).toBe(true);
		expect(
			isRefusedAppRequest({ url: PAGE, resourceType: 'image', frameOrigin: 'null' }, ORIGIN)
		).toBe(true);
	});

	it('refuses the stream proxy as a page or a frame', () => {
		for (const resourceType of ['mainFrame', 'subFrame']) {
			const request = { url: STREAM, resourceType, frameOrigin: 'app://stargazing' };
			expect(isRefusedAppRequest(request, ORIGIN), resourceType).toBe(true);
		}
	});

	it('applies the same rules to the dev server’s origin in `just dev`', () => {
		const origin = 'http://localhost:5173';
		const stream = `${origin}/stream?url=${encodeURIComponent('https://cdn.example.com/a.ts')}&headers=cinejoy`;
		const own = { url: stream, resourceType: 'xhr', frameOrigin: origin };
		const youtube = { ...own, frameOrigin: 'https://www.youtube-nocookie.com' };
		expect(isRefusedAppRequest(own, origin)).toBe(false);
		expect(isRefusedAppRequest(youtube, origin)).toBe(true);
		expect(isRefusedAppRequest({ ...own, resourceType: 'mainFrame' }, origin)).toBe(true);
	});
});
