/**
 * Tests of the trailer player's address.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { youTubeVideoIdSchema } from '#lib/catalog/trailer.ts';
import { youTubeEmbedUrl } from './youtube-embed.ts';

describe('youTubeEmbedUrl', () => {
	it("embeds the video from YouTube's privacy-enhanced origin", () => {
		expect(youTubeEmbedUrl(v.parse(youTubeVideoIdSchema, 'ByXuk9QqQkk'))).toBe(
			'https://www.youtube-nocookie.com/embed/ByXuk9QqQkk?autoplay=1&rel=0&playsinline=1'
		);
	});
});
