/**
 * Tests of what a participant sends its room while playback moves: a run of seeks (a key held)
 * makes one request and no status, buffering is reported only once it lasts, and statuses never
 * come closer than their interval, so the room's message budget (30 at once, then 3 a second) is
 * never spent by playback alone.
 * @module
 */

import { displayNameSchema, roomCodeSchema } from '@stargazing/room-protocol';
import * as v from 'valibot';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tmdbIdSchema } from '#lib/catalog/ids.ts';
import { FakeVideo, fakeServices } from '#lib/player/fixtures/fake-player.ts';
import type { NowPlayingRoom } from '#lib/player/now-playing.svelte.ts';
import { PlayerState } from '#lib/player/player-state.svelte.ts';
import { seconds } from '#lib/seconds.ts';
import { playable } from '#lib/streams/fixtures/streams.ts';
import type { StreamMedia } from '#lib/streams/stream-media.ts';
import type { SocketHandlers } from '../socket/room-connection.ts';
import { Room } from './room.svelte.ts';

const movieId = v.parse(tmdbIdSchema, 550);
const movie: StreamMedia = { kind: 'movie', id: movieId };
const PARTICIPANT = '0b6c3c1e-5f0a-4c8e-9d2a-7a1b2c3d4e5f';

/** The room's welcome: it plays the movie on Light, from 100 s. */
const welcome = {
	type: 'welcome',
	participantId: PARTICIPANT,
	rejoinToken: 'A'.repeat(43),
	revised: {
		revision: 1,
		state: {
			media: { kind: 'movie', id: 550 },
			provider: 'Light',
			speed: 1,
			playing: true,
			position: 100,
			at: 1000
		}
	},
	participants: [{ id: PARTICIPANT, displayName: 'Alex', buffering: false }]
};

/** A participant in the room, playing the movie, with the messages it sent from now on. */
async function playingInRoom() {
	const fake = fakeServices([playable('Light', 2160)]);
	const player = new PlayerState(() => Promise.resolve(fake.services));
	const video = new FakeVideo();
	player.attach(video);
	const sent: unknown[] = [];
	let handlers: SocketHandlers | undefined;
	let joined: NowPlayingRoom | undefined;
	const room = new Room({
		code: v.parse(roomCodeSchema, '7KQ2M9XD'),
		displayName: v.parse(displayNameSchema, 'Alex'),
		backendOrigin: 'https://api.stargazing.tv',
		websiteOrigin: 'https://stargazing.tv',
		player,
		nowPlaying: {
			joinRoom: (playback) => {
				joined = playback;
				return () => undefined;
			}
		},
		openPage: () => undefined,
		onEnded: () => undefined,
		openSocket: (_url, socketHandlers) => {
			handlers = socketHandlers;
			return {
				send: (data) => {
					if (data !== 'ping') sent.push(JSON.parse(data));
				},
				close: () => undefined
			};
		}
	});
	room.start();
	handlers?.open();
	handlers?.message(JSON.stringify(welcome));
	const opening = joined?.opening({
		media: movie,
		title: { kind: 'movie', id: movieId, name: 'Fight Club' },
		runtime: seconds(8340),
		seasonEpisodes: []
	});
	player.open({
		media: movie,
		runtime: seconds(8340),
		startPosition: opening?.position ?? seconds(0),
		paused: opening?.paused ?? false
	});
	await vi.advanceTimersByTimeAsync(0);
	video.dispatchEvent(new Event('playing'));
	// Past the clock samples of the join.
	await vi.advanceTimersByTimeAsync(2000);
	sent.length = 0;
	return { player, video, sent };
}

/** A key held on "seek forward": a seek every 33 ms (the key's repeat) for `durationMs`. */
async function holdSeekKey(
	player: PlayerState,
	video: FakeVideo,
	durationMs: number,
	seekTakesMs: number | undefined
): Promise<void> {
	for (let elapsed = 0; elapsed < durationMs; elapsed += 33) {
		player.seek(player.position + 10);
		// As a playing element does: a seek waits for data at its new position.
		video.dispatchEvent(new Event('seeking'));
		video.dispatchEvent(new Event('waiting'));
		if (seekTakesMs !== undefined) {
			await vi.advanceTimersByTimeAsync(seekTakesMs);
			video.dispatchEvent(new Event('seeked'));
			video.dispatchEvent(new Event('canplay'));
			video.dispatchEvent(new Event('playing'));
			await vi.advanceTimersByTimeAsync(33 - seekTakesMs);
		} else {
			await vi.advanceTimersByTimeAsync(33);
		}
	}
}

/** The data arrived: the last seek ends, and playback goes on. */
function dataArrives(video: FakeVideo): void {
	video.dispatchEvent(new Event('seeked'));
	video.dispatchEvent(new Event('canplay'));
	video.dispatchEvent(new Event('playing'));
}

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
});

describe('Room', () => {
	it('sends one request and no status for a key held on seek, its seeks quick', async () => {
		const { player, video, sent } = await playingInRoom();
		await holdSeekKey(player, video, 3000, 20);
		await vi.advanceTimersByTimeAsync(5000);
		expect(sent).toEqual([
			{ type: 'request', change: { kind: 'seek', position: player.position } }
		]);
	});

	it('reports buffering once, and its end, for a key held on seek, its seeks slow', async () => {
		const { player, video, sent } = await playingInRoom();
		await holdSeekKey(player, video, 3000, undefined);
		await vi.advanceTimersByTimeAsync(1500);
		dataArrives(video);
		await vi.advanceTimersByTimeAsync(5000);
		expect(sent).toEqual([
			{ type: 'status', buffering: true, provider: 'Light' },
			{ type: 'request', change: { kind: 'seek', position: player.position } },
			{ type: 'status', buffering: false, provider: 'Light' }
		]);
	});

	it('keeps statuses apart by their interval, sending the latest', async () => {
		const { video, sent } = await playingInRoom();
		video.dispatchEvent(new Event('waiting'));
		await vi.advanceTimersByTimeAsync(1200);
		// Reported after 1 s.
		expect(sent).toEqual([{ type: 'status', buffering: true, provider: 'Light' }]);
		video.dispatchEvent(new Event('playing'));
		await vi.advanceTimersByTimeAsync(100);
		video.dispatchEvent(new Event('waiting'));
		await vi.advanceTimersByTimeAsync(1300);
		video.dispatchEvent(new Event('playing'));
		// 2.6 s in: the end of the first wait still waits for the interval (until 3 s).
		expect(sent).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(400);
		expect(sent).toEqual([
			{ type: 'status', buffering: true, provider: 'Light' },
			{ type: 'status', buffering: false, provider: 'Light' }
		]);
		await vi.advanceTimersByTimeAsync(10_000);
		expect(sent).toHaveLength(2);
	});
});
