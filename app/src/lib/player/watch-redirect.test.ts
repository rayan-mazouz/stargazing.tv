/**
 * Tests of where a player's page goes before it loads: in a room, a page the user didn't choose
 * of another movie or episode than the room's gives way to the room's; a choice, or a page the
 * room leaves alone, loads.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { tmdbIdSchema } from '#lib/catalog/ids.ts';
import type { StreamMedia } from '#lib/streams/stream-media.ts';
import { RoomAudience } from '#lib/together/room-audience.ts';
import { WatchChoices } from './watch-choice.ts';
import { sameMedia } from './watch-item.ts';
import { watchRedirect } from './watch-redirect.ts';

const movie: StreamMedia = { kind: 'movie', id: v.parse(tmdbIdSchema, 550) };
const roomMovie: StreamMedia = { kind: 'movie', id: v.parse(tmdbIdSchema, 551) };
const page = new URL('https://localhost/watch/movie/550');
/** A navigation's `complete`, while it is under way. */
const underWay = new Promise<void>(() => undefined);

/** The app's services, in a room playing `roomMovie`, with nothing started yet. */
function inRoom() {
	const roomAudience = new RoomAudience();
	roomAudience.follow({
		media: () => roomMovie,
		replacement: (media) => (sameMedia(media, roomMovie) ? undefined : roomMovie)
	});
	return { watchChoices: new WatchChoices(), roomAudience };
}

describe('watchRedirect', () => {
	it("leads a page reached through history to the room's", () => {
		const services = inRoom();
		services.watchChoices.navigationStarts('popstate', page, underWay);
		expect(watchRedirect(page, movie, services)).toBe('/watch/movie/551');
	});

	it("loads the page of the room's own movie, a choice, and any page outside a room", () => {
		const services = inRoom();
		services.watchChoices.navigationStarts(
			'popstate',
			new URL('https://localhost/watch/movie/551'),
			underWay
		);
		expect(
			watchRedirect(new URL('https://localhost/watch/movie/551'), roomMovie, services)
		).toBeUndefined();
		services.watchChoices.navigationStarts('link', page, underWay);
		expect(watchRedirect(page, movie, services)).toBeUndefined();
		const alone = { watchChoices: new WatchChoices(), roomAudience: new RoomAudience() };
		alone.watchChoices.navigationStarts('popstate', page, underWay);
		expect(watchRedirect(page, movie, alone)).toBeUndefined();
	});
});
