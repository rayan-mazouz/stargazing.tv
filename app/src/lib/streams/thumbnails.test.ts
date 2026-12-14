/**
 * Tests of seek thumbnails: the one for a moment, its image through the stream proxy.
 * @module
 */

import { expect, it } from 'vitest';
import { seconds } from '#lib/seconds.ts';
import { SeekThumbnails } from './thumbnails.ts';

it('finds the thumbnail of a moment, its image through the stream proxy', () => {
	const sprite = 'https://cdn.example.com/sprite-0.jpg';
	const thumbnails = new SeekThumbnails(
		[
			{ start: 0, end: 10, imageUrl: sprite, rectangle: { x: 0, y: 0, width: 160, height: 90 } },
			{ start: 10, end: 20, imageUrl: sprite, rectangle: { x: 160, y: 0, width: 160, height: 90 } }
		],
		'megaplay'
	);
	expect(thumbnails.at(seconds(12))).toEqual({
		start: 10,
		end: 20,
		imageUrl: '/stream?url=https%3A%2F%2Fcdn.example.com%2Fsprite-0.jpg&headers=megaplay',
		rectangle: { x: 160, y: 0, width: 160, height: 90 }
	});
	expect(thumbnails.at(seconds(25))).toBeUndefined();
});

it('shows no thumbnail whose image the proxy would refuse', () => {
	const thumbnails = new SeekThumbnails(
		[{ start: 0, end: 10, imageUrl: 'https://10.0.0.1/sprite-0.jpg', rectangle: undefined }],
		'cinejoy'
	);
	expect(thumbnails.at(seconds(5))).toBeUndefined();
});
