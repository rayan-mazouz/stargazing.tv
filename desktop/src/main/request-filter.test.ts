/**
 * Tests of the filter of `app` requests: other sites' frames, and the stream proxy as a document.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { isRefusedAppRequest } from './request-filter.ts';

const PAGE = 'app://stargazing/';
const STREAM = `app://stargazing/stream?url=${encodeURIComponent('https://cdn.example.com/a.ts')}`;

describe('isRefusedAppRequest', () => {
	it("lets the page's own requests and the window's navigation through", () => {
		const own = { url: STREAM, resourceType: 'xhr', frameOrigin: 'app://stargazing' };
		const navigation = { url: PAGE, resourceType: 'mainFrame', frameOrigin: undefined };
		expect(isRefusedAppRequest(own)).toBe(false);
		expect(isRefusedAppRequest(navigation)).toBe(false);
	});

	it('lets requests without a frame (workers) through', () => {
		const worker = { url: STREAM, resourceType: 'xhr', frameOrigin: undefined };
		expect(isRefusedAppRequest(worker)).toBe(false);
	});

	it('refuses requests from a frame of another origin', () => {
		const youtube = 'https://www.youtube-nocookie.com';
		expect(isRefusedAppRequest({ url: STREAM, resourceType: 'xhr', frameOrigin: youtube })).toBe(
			true
		);
		expect(isRefusedAppRequest({ url: PAGE, resourceType: 'image', frameOrigin: 'null' })).toBe(
			true
		);
	});

	it('refuses the stream proxy as a page or a frame', () => {
		for (const resourceType of ['mainFrame', 'subFrame']) {
			const request = { url: STREAM, resourceType, frameOrigin: 'app://stargazing' };
			expect(isRefusedAppRequest(request), resourceType).toBe(true);
		}
	});
});
