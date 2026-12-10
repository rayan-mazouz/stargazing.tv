/**
 * Tests of whom a movie or episode loads for: the room's movie or episode loads for the room,
 * another episode of the series the room plays for the room's series; anything else, and
 * anything outside a room, as the user browses.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { episodeNumberSchema, seasonNumberSchema, tmdbIdSchema } from '#lib/catalog/ids.ts';
import type { StreamMedia } from '#lib/streams/stream-media.ts';
import { RoomAudience } from './room-audience.ts';

const id = (value: number) => v.parse(tmdbIdSchema, value);

function episode(seriesId: number, season: number, number: number): StreamMedia {
	return {
		kind: 'episode',
		seriesId: id(seriesId),
		season: v.parse(seasonNumberSchema, season),
		episode: v.parse(episodeNumberSchema, number)
	};
}

/** The audience of a room playing `playing`. */
function playing(media: StreamMedia | undefined): RoomAudience {
	const audience = new RoomAudience();
	audience.follow({ media: () => media, replacement: () => undefined });
	return audience;
}

describe('RoomAudience.of', () => {
	it("loads the room's episode for the room, its series' others for the series", () => {
		const audience = playing(episode(1396, 1, 2));
		expect(audience.of(episode(1396, 1, 2))).toBe('room');
		expect(audience.of(episode(1396, 1, 3))).toBe('roomSeries');
		expect(audience.of(episode(1396, 2, 2))).toBe('roomSeries');
		expect(audience.of(episode(1396, 0, 1))).toBe('roomSeries');
		expect(audience.of(episode(1399, 1, 2))).toBe('browsing');
		expect(audience.of({ kind: 'movie', id: id(1396) })).toBe('browsing');
	});

	it("loads only the room's movie for the room", () => {
		const audience = playing({ kind: 'movie', id: id(550) });
		expect(audience.of({ kind: 'movie', id: id(550) })).toBe('room');
		expect(audience.of({ kind: 'movie', id: id(551) })).toBe('browsing');
		expect(audience.of(episode(550, 1, 1))).toBe('browsing');
	});

	it('loads everything as the user browses outside a room, or while it plays nothing', () => {
		expect(new RoomAudience().of(episode(1396, 1, 2))).toBe('browsing');
		expect(playing(undefined).of(episode(1396, 1, 2))).toBe('browsing');
	});
});
