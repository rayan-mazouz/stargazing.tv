/**
 * Tests of watch together as the app holds it: of two joins at once, or a join and a leave, only
 * the latest ends in a room, and a superseded one never opens its socket (a start overtaken so
 * says it ended in no room of its own); what shows the room is told when it goes away.
 * @module
 */

import { displayNameSchema, roomCodeSchema } from '@stargazing/room-protocol';
import * as v from 'valibot';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeServices } from '#lib/player/fixtures/fake-player.ts';
import { PlayerState } from '#lib/player/player-state.svelte.ts';
import { playable } from '#lib/streams/fixtures/streams.ts';
import type { SocketHandlers } from './socket/room-connection.ts';
import { Together } from './together.svelte.ts';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

const FIRST = v.parse(roomCodeSchema, '7KQ2M9XD');
const SECOND = v.parse(roomCodeSchema, 'ABCD1234');

/** Watch together whose sockets are recorded by their URL's path, never opened. */
function together() {
	const fake = fakeServices([playable('Light', 1080)]);
	const opened: string[] = [];
	let handlers: SocketHandlers | undefined;
	const instance = new Together({
		settings: { displayName: v.parse(displayNameSchema, 'Alex') },
		player: new PlayerState(() => Promise.resolve(fake.services)),
		nowPlaying: { joinRoom: () => () => undefined, onPlayerPage: false },
		backendOrigin: 'https://api.stargazing.tv',
		websiteOrigin: 'https://stargazing.tv',
		openSocket: (url, socketHandlers) => {
			opened.push(url.pathname);
			handlers = socketHandlers;
			return { send: () => undefined, close: () => undefined };
		}
	});
	/** The room ends: it refuses the socket with `roomEnded`. */
	function roomEnds(): void {
		handlers?.open();
		handlers?.message(JSON.stringify({ type: 'error', code: 'roomEnded' }));
		handlers?.close(4000);
	}
	return { together: instance, opened, roomEnds };
}

afterEach(() => {
	vi.unstubAllGlobals();
});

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

	it('says a start overtaken by a join ended in no room of its own', async () => {
		const { together: instance, opened } = together();
		vi.stubGlobal(
			'fetch',
			vi.fn(() => Promise.resolve(Response.json({ code: '7KQ2M9XD' }, { status: 201 })))
		);
		const join = instance.join.bind(instance);
		// The created room's join, and the user's join of another while the room loads.
		vi.spyOn(instance, 'join').mockImplementationOnce(async (code) => {
			const entering = join(code);
			const overtaking = join(SECOND);
			await Promise.all([entering, overtaking]);
		});
		expect(await instance.start()).toBe(false);
		expect(instance.room?.code).toBe(SECOND);
		expect(opened).toEqual(['/v0/rooms/ABCD1234/socket']);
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

	it('tells its listeners when the room goes away: left, or ended', async () => {
		const { together: instance, roomEnds } = together();
		let gone = 0;
		const stop = instance.onRoomGone(() => {
			gone++;
		});
		await instance.join(FIRST);
		instance.leave();
		instance.leave();
		expect(gone).toBe(1);
		await instance.join(SECOND);
		roomEnds();
		expect([gone, instance.room, instance.problem?.kind]).toEqual([2, undefined, 'ended']);
		stop();
		await instance.join(FIRST);
		instance.leave();
		expect(gone).toBe(2);
	});
});
