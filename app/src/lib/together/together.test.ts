/**
 * Tests of watch together as the app holds it: of two joins at once, or a join and a leave, only
 * the latest ends in a room, and a superseded one never opens its socket.
 * @module
 */

import { displayNameSchema, roomCodeSchema } from '@stargazing/room-protocol';
import * as v from 'valibot';
import { describe, expect, it, vi } from 'vitest';
import { fakeServices } from '#lib/player/fixtures/fake-player.ts';
import { PlayerState } from '#lib/player/player-state.svelte.ts';
import { playable } from '#lib/streams/fixtures/streams.ts';
import { Together } from './together.svelte.ts';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

const FIRST = v.parse(roomCodeSchema, '7KQ2M9XD');
const SECOND = v.parse(roomCodeSchema, 'ABCD1234');

/** Watch together whose sockets are recorded by their URL's path, never opened. */
function together() {
	const fake = fakeServices([playable('Light', 1080)]);
	const opened: string[] = [];
	const instance = new Together({
		settings: { displayName: v.parse(displayNameSchema, 'Alex') },
		player: new PlayerState(() => Promise.resolve(fake.services)),
		nowPlaying: { joinRoom: () => () => undefined, onPlayerPage: false },
		backendOrigin: 'https://api.stargazing.tv',
		websiteOrigin: 'https://stargazing.tv',
		openSocket: (url) => {
			opened.push(url.pathname);
			return { send: () => undefined, close: () => undefined };
		}
	});
	return { together: instance, opened };
}

describe('Together', () => {
	it('ends in the room of the latest of two joins at once, the other never connected', async () => {
		const { together: instance, opened } = together();
		const first = instance.join(FIRST);
		const second = instance.join(SECOND);
		expect(instance.entering).toBe(true);
		await Promise.all([first, second]);
		expect(instance.room?.code).toBe(SECOND);
		expect(opened).toEqual(['/v0/rooms/ABCD1234/socket']);
		expect([instance.entering, instance.roomOpen]).toEqual([false, true]);
	});

	it('ends in no room when the user leaves while the room loads', async () => {
		const { together: instance, opened } = together();
		const joining = instance.join(FIRST);
		instance.leave();
		await joining;
		expect(instance.room).toBeUndefined();
		expect(opened).toEqual([]);
		expect(instance.roomOpen).toBe(false);
	});
});
