/**
 * Tests of playback in a room, on the real player state class with a fake video and services:
 * the user's commands become requests, the room's states are applied (newer revisions only,
 * another media opens its page, where play on the one left opens it again), the first stream sets the room's provider, drift is corrected
 * at the room's speed, the user's own seek holds until the room's state follows it, a pause the
 * player didn't command stays local until "Catch up" or play, and buffering is reported only once
 * it lasts.
 * @module
 */

import {
	participantIdSchema,
	type RevisedState,
	type RoomChange,
	type RoomState
} from '@stargazing/room-protocol';
import * as v from 'valibot';
import { describe, expect, it, vi } from 'vitest';
import { tmdbIdSchema } from '#lib/catalog/ids.ts';
import { FakeVideo, fakeServices, settle } from '#lib/player/fixtures/fake-player.ts';
import type { NowPlayingRoom } from '#lib/player/now-playing.svelte.ts';
import { PlayerState } from '#lib/player/player-state.svelte.ts';
import { sameMedia, type WatchItem } from '#lib/player/watch-item.ts';
import { seconds } from '#lib/seconds.ts';
import { playable } from '#lib/streams/fixtures/streams.ts';
import type { StreamMedia } from '#lib/streams/stream-media.ts';
import { streamMediaOf } from '../room-media.ts';
import { RoomPlayback } from './room-playback.svelte.ts';

const movieId = v.parse(tmdbIdSchema, 550);
const movie: StreamMedia = { kind: 'movie', id: movieId };
const otherMovie: StreamMedia = { kind: 'movie', id: v.parse(tmdbIdSchema, 551) };
const SELF = v.parse(participantIdSchema, '0b6c3c1e-5f0a-4c8e-9d2a-7a1b2c3d4e5f');
const OTHER = v.parse(participantIdSchema, '6f1d2e3c-4b5a-4c8e-9d2a-7a1b2c3d4e5f');

/** A watch item of `media`, as the player's page gives it. */
function item(media: StreamMedia): WatchItem {
	return {
		media,
		title: { kind: 'movie', id: movieId, name: 'Fight Club' },
		runtime: seconds(8340),
		seasonEpisodes: []
	};
}

/**
 * The room's state `revision`, playing `media` at 100 s as of room time 10 000: the room's first
 * at revision 0, otherwise made by another participant's seek.
 */
function revised(revision: number, state: Partial<RoomState> = {}): RevisedState {
	const full: RoomState = {
		media: { kind: 'movie', id: 550 },
		speed: 1,
		playing: true,
		position: 100,
		at: 10_000,
		...state
	};
	if (revision === 0) return { revision, state: full };
	return { revision, changedBy: OTHER, change: 'seek', requestNumber: 0, state: full };
}

/** A room's playback over a player whose fake video is opened on `movie` once it starts. */
function inRoom(options: { roomTime?: number } = {}) {
	const fake = fakeServices([playable('Light', 2160), playable('Nebula', 1080)]);
	const player = new PlayerState(() => Promise.resolve(fake.services));
	const video = new FakeVideo();
	player.attach(video);
	const requests: RoomChange[] = [];
	const opened: StreamMedia[] = [];
	const statuses: [boolean, string | undefined][] = [];
	let room: NowPlayingRoom | undefined;
	const clock = { roomTime: options.roomTime ?? 10_000 };
	const playback: RoomPlayback = new RoomPlayback({
		player,
		nowPlaying: {
			joinRoom: (joined) => {
				room = joined;
				return () => {
					room = undefined;
				};
			}
		},
		request: (change) => {
			requests.push(change);
			return true;
		},
		reportStatus: (buffering, provider) => statuses.push([buffering, provider]),
		roomTime: () => clock.roomTime,
		self: () => SELF,
		// Without requests of its own on their way: the room's movie or episode is its state's.
		playsElsewhere: () => {
			const state = playback.state;
			const media = state?.media === undefined ? undefined : streamMediaOf(state.media);
			const playing = player.media;
			return media !== undefined && playing !== undefined && !sameMedia(playing, media);
		},
		openPage: (media) => opened.push(media)
	});
	playback.start();
	/** Opens `media` as the player's page would, through the room. */
	async function open(media: StreamMedia): Promise<void> {
		const opening = room?.opening(item(media));
		player.open({
			media,
			runtime: seconds(8340),
			startPosition: opening?.position ?? seconds(0),
			paused: opening?.paused ?? false
		});
		await settle();
		video.dispatchEvent(new Event('playing'));
	}
	return {
		player,
		video,
		playback,
		requests,
		opened,
		statuses,
		clock,
		open,
		engines: fake.engines,
		changeProviders: fake.changeProviders
	};
}

describe('RoomPlayback', () => {
	it("opens the room's media where the room is, and sets its provider from the first stream", async () => {
		const { playback, player, requests, open, clock } = inRoom();
		const state: RoomState = {
			media: { kind: 'movie', id: 550 },
			speed: 1,
			playing: true,
			position: 100,
			at: 10_000
		};
		playback.receive(revised(1, state), true);
		clock.roomTime = 12_000;
		await open(movie);
		expect(player.position).toBe(102);
		expect(player.paused).toBe(false);
		expect(requests).toEqual([
			{ kind: 'firstProvider', media: { kind: 'movie', id: 550 }, provider: 'Light' }
		]);
	});

	it('asks the room to play what the user opens on their own, from its start', async () => {
		const { playback, requests, open } = inRoom();
		playback.receive(revised(1), true);
		await open(otherMovie);
		expect(requests[0]).toEqual({ kind: 'media', media: { kind: 'movie', id: 551 } });
	});

	it('asks an empty room to play what plays, from where it stands, when joining', async () => {
		const { playback, player, requests, open } = inRoom();
		await open(movie);
		player.applySeek(300);
		playback.receive(
			{ revision: 0, state: { speed: 1, playing: false, position: 0, at: 10_000 } },
			true
		);
		expect(requests.at(-1)).toEqual({
			kind: 'media',
			media: { kind: 'movie', id: 550 },
			position: 300,
			playing: true,
			provider: 'Light'
		});
	});

	it('opens the page of another media the room plays', async () => {
		const { playback, opened, open } = inRoom();
		playback.receive(revised(1), true);
		await open(movie);
		playback.receive(revised(2, { media: { kind: 'movie', id: 551 } }), false);
		expect(opened).toEqual([movie, otherMovie]);
	});

	it("seeks only here on the media the room left, and opens the room's on play", async () => {
		const { playback, player, requests, opened, open } = inRoom();
		playback.receive(revised(1), true);
		await open(movie);
		playback.receive(revised(2, { media: { kind: 'movie', id: 551 } }), false);
		requests.length = 0;
		vi.useFakeTimers();
		try {
			player.seek(700);
			vi.advanceTimersByTime(1000);
			expect(player.position).toBe(700);
			player.play();
			expect(opened).toEqual([movie, otherMovie, otherMovie]);
			expect(requests).toEqual([]);
		} finally {
			vi.useRealTimers();
		}
	});

	it("opens the player's page only when the room's media changes, not while the user browses", () => {
		const { playback, opened } = inRoom();
		playback.receive(revised(1), true);
		expect(opened).toEqual([movie]);
		// The user closed the player: the others' pause, seek and speed are recorded only.
		playback.receive(revised(2, { playing: false, position: 120 }), false);
		playback.receive(revised(3, { position: 300 }), false);
		playback.receive(revised(4, { speed: 1.5 }), false);
		expect(opened).toEqual([movie]);
		expect(playback.state?.speed).toBe(1.5);
		// Rejoining a room that still plays it opens nothing either.
		playback.receive(revised(5, { speed: 1.5 }), true);
		expect(opened).toEqual([movie]);
		playback.receive(revised(6, { media: { kind: 'movie', id: 551 } }), false);
		expect(opened).toEqual([movie, otherMovie]);
		playback.catchUp();
		expect(opened).toEqual([movie, otherMovie, otherMovie]);
	});

	it('applies only newer states: pause, speed, provider', async () => {
		const { playback, player, open, engines } = inRoom();
		playback.receive(revised(1, { provider: 'Light' }), true);
		await open(movie);
		playback.receive(revised(3, { provider: 'Light', playing: false, position: 101 }), false);
		expect([player.paused, player.position]).toEqual([true, 101]);
		playback.receive(revised(2, { provider: 'Light', playing: true }), false);
		expect(player.paused).toBe(true);
		playback.receive(
			revised(4, { provider: 'Nebula', playing: false, position: 101, speed: 1.5 }),
			false
		);
		expect([player.speed, engines.at(-1)?.provider]).toEqual([1.5, 'Nebula']);
	});

	it("keeps off the room's provider that failed here, until the room or the user picks one", async () => {
		const { playback, player, open, engines, requests } = inRoom();
		playback.receive(revised(1, { provider: 'Light' }), true);
		await open(movie);
		engines[0]?.fail();
		await settle();
		expect([player.stream?.provider, playback.ownProvider]).toEqual(['Nebula', 'Nebula']);
		playback.receive(revised(2, { provider: 'Light', playing: false, position: 101 }), false);
		playback.receive(revised(3, { provider: 'Light', playing: true, position: 101 }), false);
		expect(engines.map((engine) => engine.provider)).toEqual(['Light', 'Nebula']);
		expect(playback.ownProvider).toBe('Nebula');

		playback.receive(revised(4, { provider: 'Nebula' }), false);
		expect(engines).toHaveLength(2);
		expect(playback.ownProvider).toBeUndefined();
		playback.receive(revised(5, { provider: 'Light' }), false);
		expect(engines.map((engine) => engine.provider)).toEqual(['Light', 'Nebula', 'Light']);
		expect(playback.ownProvider).toBeUndefined();

		engines[2]?.fail();
		await settle();
		requests.length = 0;
		player.switchProvider('Light');
		expect(engines.map((engine) => engine.provider)).toEqual([
			'Light',
			'Nebula',
			'Light',
			'Nebula',
			'Light'
		]);
		expect(playback.ownProvider).toBeUndefined();
		expect(requests).toEqual([{ kind: 'provider', provider: 'Light' }]);
	});

	it("moves to the room's provider once it answers, when it hadn't as the stream started", async () => {
		const { playback, player, open, engines, changeProviders, video } = inRoom();
		const light = playable('Light', 2160);
		changeProviders([
			{ name: 'Light', status: 'playable', stream: light },
			{ name: 'Nebula', status: 'pending' }
		]);
		playback.receive(revised(1, { provider: 'Nebula' }), true);
		await open(movie);
		expect([player.stream?.provider, playback.ownProvider]).toEqual(['Light', 'Light']);
		video.playTo(100);
		changeProviders([
			{ name: 'Light', status: 'playable', stream: light },
			{ name: 'Nebula', status: 'playable', stream: playable('Nebula', 1080) }
		]);
		expect(engines.map((engine) => [engine.provider, engine.position])).toEqual([
			['Light', 100],
			['Nebula', 100]
		]);
		expect(playback.ownProvider).toBeUndefined();
	});

	it("moves to a paused room's position at once, the element's pause event still on its way", async () => {
		const { playback, player, video, open } = inRoom();
		playback.receive(revised(1, { provider: 'Light' }), true);
		await open(movie);
		video.deferEvents = true;
		playback.receive(revised(2, { provider: 'Light', playing: false, position: 104 }), false);
		expect([video.paused, player.position]).toEqual([true, 104]);
		video.flushEvents();
		expect([player.paused, player.position]).toEqual([true, 104]);
	});

	it("turns the user's commands into requests, applied at once", async () => {
		const { playback, player, requests, open } = inRoom();
		playback.receive(revised(1, { provider: 'Light' }), true);
		await open(movie);
		requests.length = 0;
		player.pause();
		expect(player.paused).toBe(true);
		player.setSpeed(2);
		player.switchProvider('Nebula');
		expect(player.speed).toBe(2);
		expect(requests).toEqual([
			{ kind: 'pause', position: 100 },
			{ kind: 'speed', speed: 2 },
			{ kind: 'provider', provider: 'Nebula' }
		]);
		// The room applied the pause.
		playback.receive(
			revised(2, { provider: 'Nebula', speed: 2, playing: false, position: 100 }),
			false
		);
		player.play();
		expect(requests.at(-1)).toEqual({ kind: 'play' });
		expect(player.paused).toBe(false);
	});

	it('asks the room for no speed it already plays', async () => {
		const { playback, player, requests, open } = inRoom();
		playback.receive(revised(1, { provider: 'Light' }), true);
		await open(movie);
		requests.length = 0;
		player.setSpeed(2);
		player.setSpeed(2);
		player.setSpeed(1);
		expect(requests).toEqual([
			{ kind: 'speed', speed: 2 },
			{ kind: 'speed', speed: 1 }
		]);
	});

	it("corrects the drift at the room's speed: a nudge, then a seek", async () => {
		const { playback, player, video, open, clock } = inRoom();
		playback.receive(revised(1, { provider: 'Light', speed: 2 }), true);
		await open(movie);
		// 1 s at 2x: the room expects 102; playback at 101 is 1 s behind.
		clock.roomTime = 11_000;
		video.playTo(101);
		expect(video.playbackRate).toBeCloseTo(2.1);
		clock.roomTime = 20_000;
		video.playTo(101);
		expect(player.position).toBe(120);
		expect(video.playbackRate).toBe(2);
	});

	it("holds the user's seek in a playing room until the room's state follows it", async () => {
		const { playback, player, video, requests, open, clock } = inRoom();
		playback.receive(revised(1, { provider: 'Light' }), true);
		await open(movie);
		requests.length = 0;
		vi.useFakeTimers();
		try {
			player.seek(500);
			// 0.1 s on, the room expects 100.1: no seek back.
			clock.roomTime = 10_100;
			video.playTo(500.1);
			vi.advanceTimersByTime(300);
			expect(requests).toEqual([{ kind: 'seek', position: 500 }]);
			// Another participant's change, made before the seek reached the room.
			clock.roomTime = 10_400;
			playback.receive(
				{
					...revised(2, { provider: 'Light', position: 100.4, at: 10_400 }),
					changedBy: OTHER,
					change: 'speed',
					requestNumber: 0
				},
				false
			);
			video.playTo(500.4);
			expect(player.position).toBe(500.4);
			// The room follows the seek: 500 at 10 450, so 500.05 at 10 500; 500.4 is 0.35 ahead.
			clock.roomTime = 10_500;
			playback.receive(
				{
					...revised(3, { provider: 'Light', position: 500, at: 10_450 }),
					changedBy: SELF,
					change: 'seek',
					requestNumber: 0
				},
				false
			);
			expect(video.playbackRate).toBeCloseTo(0.95);
			// 9.55 s after the seek's state, the room expects 509.55.
			clock.roomTime = 20_000;
			video.playTo(501);
			expect(player.position).toBeCloseTo(509.55);
			expect(video.playbackRate).toBe(1);
		} finally {
			vi.useRealTimers();
		}
	});

	it('holds a seek made after a pause, the pause reaching the room first', async () => {
		const { playback, player, requests, open } = inRoom();
		playback.receive(revised(1, { provider: 'Light' }), true);
		await open(movie);
		requests.length = 0;
		vi.useFakeTimers();
		try {
			player.pause();
			player.seek(300);
			playback.receive(
				{
					...revised(2, { provider: 'Light', playing: false, position: 100 }),
					changedBy: SELF,
					change: 'pause',
					requestNumber: 0
				},
				false
			);
			expect([player.paused, player.position]).toEqual([true, 300]);
			vi.advanceTimersByTime(300);
			expect(requests).toEqual([
				{ kind: 'pause', position: 100 },
				{ kind: 'seek', position: 300 }
			]);
			playback.receive(
				{
					...revised(3, { provider: 'Light', playing: false, position: 300 }),
					changedBy: SELF,
					change: 'seek',
					requestNumber: 1
				},
				false
			);
			// The seek followed: the room's position holds again, as another's seek shows.
			playback.receive(
				{
					...revised(4, { provider: 'Light', playing: false, position: 42 }),
					changedBy: OTHER,
					change: 'seek',
					requestNumber: 0
				},
				false
			);
			expect(player.position).toBe(42);
		} finally {
			vi.useRealTimers();
		}
	});

	it("follows the room again on rejoining, the seek's state never come", async () => {
		const { playback, player, video, open, clock } = inRoom();
		playback.receive(revised(1, { provider: 'Light' }), true);
		await open(movie);
		vi.useFakeTimers();
		try {
			player.seek(500);
			vi.advanceTimersByTime(300);
			// The request was lost with the connection: the room still plays from 100 at 10 000.
			clock.roomTime = 13_000;
			playback.receive(revised(1, { provider: 'Light' }), true);
			expect(player.position).toBe(103);
			clock.roomTime = 18_000;
			video.playTo(103);
			expect(player.position).toBe(108);
		} finally {
			vi.useRealTimers();
		}
	});

	it("keeps a pause the player didn't command local, until Catch up", async () => {
		const { playback, player, video, requests, open, opened, clock } = inRoom();
		playback.receive(revised(1, { provider: 'Light' }), true);
		await open(movie);
		requests.length = 0;
		video.systemPause();
		expect(playback.localPause).toBe(true);
		expect(requests).toEqual([]);
		playback.receive(revised(2, { provider: 'Light', position: 200, at: 10_000 }), false);
		expect([player.paused, player.position]).toEqual([true, 100]);
		playback.receive(revised(3, { media: { kind: 'movie', id: 551 }, position: 0 }), false);
		expect(opened).toEqual([movie, otherMovie]);
		playback.receive(revised(4, { provider: 'Light', position: 200, at: 10_000 }), false);
		clock.roomTime = 15_000;
		playback.catchUp();
		expect(playback.localPause).toBe(false);
		expect([player.paused, player.position]).toEqual([false, 205]);
		expect(requests).toEqual([]);
	});

	it('asks the room to play after a quick pause, the room still playing as far as it knows', async () => {
		const { playback, player, requests, open } = inRoom();
		playback.receive(revised(1, { provider: 'Light' }), true);
		await open(movie);
		requests.length = 0;
		player.pause();
		player.play();
		expect(requests).toEqual([{ kind: 'pause', position: 100 }, { kind: 'play' }]);
		expect(player.paused).toBe(false);
		// The room applies both in order: paused, then playing again, for everyone.
		playback.receive(
			{
				...revised(2, { provider: 'Light', playing: false, position: 100 }),
				changedBy: SELF,
				change: 'pause',
				requestNumber: 0
			},
			false
		);
		playback.receive(
			{
				...revised(3, { provider: 'Light', position: 100 }),
				changedBy: SELF,
				change: 'play',
				requestNumber: 1
			},
			false
		);
		expect(player.paused).toBe(false);
	});

	it('catches up on play, asking the room to play only while it is paused', async () => {
		const { playback, player, video, requests, open } = inRoom();
		playback.receive(revised(1, { provider: 'Light' }), true);
		await open(movie);
		requests.length = 0;
		video.systemPause();
		player.play();
		expect([playback.localPause, player.paused]).toEqual([false, false]);
		expect(requests).toEqual([]);
		video.systemPause();
		playback.receive(revised(2, { provider: 'Light', playing: false, position: 150 }), false);
		player.play();
		expect(player.position).toBe(150);
		expect(requests).toEqual([{ kind: 'play' }]);
	});

	it('reports the provider played, and buffering only once it lasts a second', async () => {
		const { playback, video, statuses, open } = inRoom();
		playback.receive(revised(1, { provider: 'Light' }), true);
		await open(movie);
		vi.useFakeTimers();
		try {
			expect(statuses).toEqual([[false, 'Light']]);
			video.dispatchEvent(new Event('waiting'));
			vi.advanceTimersByTime(999);
			video.dispatchEvent(new Event('seeking'));
			video.dispatchEvent(new Event('playing'));
			vi.advanceTimersByTime(5000);
			expect(statuses).toHaveLength(1);
			video.dispatchEvent(new Event('waiting'));
			vi.advanceTimersByTime(1000);
			video.dispatchEvent(new Event('playing'));
			expect(statuses).toEqual([
				[false, 'Light'],
				[true, 'Light'],
				[false, 'Light']
			]);
		} finally {
			vi.useRealTimers();
		}
	});

	it('gives the player back on stop', async () => {
		const { playback, player, requests, open } = inRoom();
		playback.receive(revised(1, { provider: 'Light' }), true);
		await open(movie);
		playback.stop();
		requests.length = 0;
		player.pause();
		expect(requests).toEqual([]);
		expect(player.paused).toBe(true);
	});
});
