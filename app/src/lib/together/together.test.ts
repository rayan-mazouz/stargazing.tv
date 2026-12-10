/**
 * Tests of watch together as the app holds it: of two joins at once, or a join and a leave, only
 * the latest ends in a room, and a superseded one never opens its socket (a start overtaken so
 * says it ended in no room of its own); a join by code is told apart from a start's own join, a
 * start under way included; what shows the room is told when it goes away.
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
// Loaded on demand by watch together: imported here, they are transformed before the first test
// runs, which would otherwise spend its time limit on it.
import '#lib/backend/backend-client.ts';
import './room/room.svelte.ts';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

const FIRST = v.parse(roomCodeSchema, '7KQ2M9XD');
const SECOND = v.parse(roomCodeSchema, 'ABCD1234');

/**
 * Watch together whose sockets are recorded by their URL's path, never opened. `onJoin` runs as
 * each join reads the display name, the first thing it does.
 */
function together(onJoin: () => void = () => undefined) {
	const fake = fakeServices([playable('Light', 1080)]);
	const opened: string[] = [];
	let handlers: SocketHandlers | undefined;
	const displayName = v.parse(displayNameSchema, 'Alex');
	const instance = new Together({
		settings: {
			get displayName() {
				onJoin();
				return displayName;
			}
		},
		player: new PlayerState(() => Promise.resolve(fake.services)),
		nowPlaying: {
			joinRoom: () => () => undefined,
			switchTo: () => undefined,
			media: undefined,
			openPage: () => undefined
		},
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
		let overtaking: Promise<void> | undefined;
		const states: [boolean, boolean][] = [];
		const { together: instance, opened } = together(() => {
			if (overtaking !== undefined) return;
			// The created room's join: a start's, not a join by code.
			states.push([instance.busy, instance.joining]);
			// The user's join of another while the room loads.
			overtaking = Promise.resolve().then(() => instance.join(SECOND));
		});
		vi.stubGlobal(
			'fetch',
			vi.fn(() => Promise.resolve(Response.json({ code: '7KQ2M9XD' }, { status: 201 })))
		);
		expect(await instance.start()).toBe(false);
		await overtaking;
		expect(states).toEqual([[true, false]]);
		expect(instance.room?.code).toBe(SECOND);
		expect(opened).toEqual(['/v0/rooms/ABCD1234/socket']);
	});

	it('says a join by code is under way while a start is too', async () => {
		const { together: instance } = together();
		let requested = false;
		// The room's creation answers only once aborted.
		vi.stubGlobal(
			'fetch',
			vi.fn(
				(...[, init]: Parameters<typeof fetch>) =>
					new Promise<Response>((_resolve, reject) => {
						requested = true;
						init?.signal?.addEventListener('abort', () => {
							reject(new DOMException('Aborted', 'AbortError'));
						});
					})
			)
		);
		const starting = instance.start();
		await vi.waitFor(() => {
			expect(requested).toBe(true);
		});
		expect([instance.busy, instance.joining]).toEqual([true, false]);
		const joining = instance.join(SECOND);
		expect([instance.busy, instance.joining]).toEqual([true, true]);
		expect(await starting).toBe(false);
		await joining;
		expect([instance.busy, instance.joining, instance.room?.code]).toEqual([false, false, SECOND]);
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
