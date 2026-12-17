/**
 * Tests of playback in a room, on the real player state class and what the player holds open,
 * with a fake video and services: the user's commands become requests, the room's states are
 * applied (newer revisions only; another media switches the open player to it in place, nothing
 * reaching the room for the one left or during the switch, or opens its page with the player
 * closed), the first stream sets the room's provider, drift is corrected at the room's speed,
 * the user's own seek holds until the room's state follows it, a pause the player didn't command
 * stays local until "Catch up" or play (the room's new media loading paused), and buffering is
 * reported only once it lasts.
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
import { goto } from '$app/navigation';
import type { CatalogResult } from '#lib/catalog/catalog-error.ts';
import { date, rulesOn } from '#lib/catalog/fixtures/values.ts';
import { tmdbIdSchema } from '#lib/catalog/ids.ts';
import { FakeVideo, fakeServices, settle } from '#lib/player/fixtures/fake-player.ts';
import { NowPlaying } from '#lib/player/now-playing.svelte.ts';
import { WatchChoices } from '#lib/player/watch-choice.ts';
import { PlayerState } from '#lib/player/player-state.svelte.ts';
import type { WatchItem } from '#lib/player/watch-item.ts';
import { failure, success } from '#lib/result.ts';
import { seconds } from '#lib/seconds.ts';
import { playable } from '#lib/streams/fixtures/streams.ts';
import type { StreamMedia } from '#lib/streams/stream-media.ts';
import { streamMediaOf } from '../room-media.ts';
import { RoomPlayback } from './room-playback.svelte.ts';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

const movieId = v.parse(tmdbIdSchema, 550);
const movie: StreamMedia = { kind: 'movie', id: movieId };
const otherMovie: StreamMedia = { kind: 'movie', id: v.parse(tmdbIdSchema, 551) };
const SELF = v.parse(participantIdSchema, '0b6c3c1e-5f0a-4c8e-9d2a-7a1b2c3d4e5f');
const OTHER = v.parse(participantIdSchema, '6f1d2e3c-4b5a-4c8e-9d2a-7a1b2c3d4e5f');

/** A watch item of `media`, as the player's page gives it. */
function item(media: StreamMedia): WatchItem {
	return {
		media,
		title: {
			kind: 'movie',
			id: movieId,
			name: 'Fight Club',
			releaseDate: date('1999-10-15'),
			adult: false,
			softcore: false
		},
		runtime: seconds(8340),
		titleNames: undefined,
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

/** A movie or episode loading for the player, until `finish` hands its result over. */
interface Load {
	readonly media: StreamMedia;
	readonly finish: (result: CatalogResult<WatchItem>) => Promise<void>;
}

/**
 * A room's playback over a player whose fake video is opened by its page (`open`), and whose
 * movies and episodes loading outside a page wait for their `finish` (`loads`).
 */
function inRoom(options: { roomTime?: number } = {}) {
	vi.mocked(goto).mockClear();
	const fake = fakeServices([playable('Light', 2160), playable('Nebula', 1080)]);
	const player = new PlayerState(() => Promise.resolve(fake.services));
	const video = new FakeVideo();
	player.attach(video);
	const loads: Load[] = [];
	const nowPlaying = new NowPlaying(
		player,
		(media) =>
			new Promise((resolve) => {
				loads.push({
					media,
					finish: async (result) => {
						resolve(result);
						await settle();
						video.dispatchEvent(new Event('playing'));
					}
				});
			}),
		() => undefined,
		new WatchChoices(),
		() => rulesOn('2026-12-09')
	);
	const requests: RoomChange[] = [];
	/** The movie or episode the participant last asked the room for, until the room answers. */
	const asked: { media: StreamMedia | undefined } = { media: undefined };
	const opened: StreamMedia[] = [];
	const statuses: [boolean, string | undefined][] = [];
	const clock = { roomTime: options.roomTime ?? 10_000 };
	const playback = new RoomPlayback({
		player,
		nowPlaying,
		request: (change) => {
			requests.push(change);
			if (change.kind === 'media') asked.media = streamMediaOf(change.media);
			return true;
		},
		reportStatus: (buffering, provider) => statuses.push([buffering, provider]),
		roomTime: () => clock.roomTime,
		self: () => SELF,
		requestedMedia: () => asked.media,
		openPage: (media) => opened.push(media)
	});
	playback.start();
	/** Opens `media`'s player's page, whose player opens it through the room. */
	async function open(media: StreamMedia): Promise<void> {
		nowPlaying.navigated(item(media));
		await settle();
		video.dispatchEvent(new Event('playing'));
	}
	return {
		player,
		video,
		nowPlaying,
		playback,
		requests,
		asked,
		opened,
		loads,
		statuses,
		clock,
		open,
		engines: fake.engines,
		changeProviders: fake.changeProviders,
		pictureInPicture: fake.pictureInPicture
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

	it('asks an empty room to play what is about to play, its stream still looked up, when joining', () => {
		const { playback, nowPlaying, requests } = inRoom();
		// Opened before the room welcomed the participant: its request went nowhere.
		nowPlaying.navigated(item(movie));
		playback.receive(
			{ revision: 0, state: { speed: 1, playing: false, position: 0, at: 10_000 } },
			true
		);
		expect(requests.at(-1)).toEqual({
			kind: 'media',
			media: { kind: 'movie', id: 550 },
			position: 0,
			playing: true
		});
	});

	it('asks an empty room to play what was just played, its play event still to come, when joining', async () => {
		const { playback, nowPlaying, player, video, requests } = inRoom();
		video.deferEvents = true;
		nowPlaying.navigated(item(movie));
		await settle();
		expect(player.paused).toBe(true);
		playback.receive(
			{ revision: 0, state: { speed: 1, playing: false, position: 0, at: 10_000 } },
			true
		);
		expect(requests.at(-1)).toMatchObject({ kind: 'media', playing: true });
	});

	it("switches the player in picture-in-picture to the room's new media, in place", async () => {
		const { playback, player, video, nowPlaying, requests, opened, loads, open } = inRoom();
		playback.receive(revised(1, { provider: 'Light' }), true);
		await open(movie);
		video.dispatchEvent(new Event('enterpictureinpicture'));
		// The user browses another page while the video plays in picture-in-picture.
		nowPlaying.navigated(undefined);
		requests.length = 0;
		vi.useFakeTimers();
		try {
			// A seek whose request waits for the end of a quick run of seeks.
			player.seek(700);
			playback.receive(
				revised(2, { media: { kind: 'movie', id: 551 }, provider: 'Light', position: 0 }),
				false
			);
			expect([player.status, player.media]).toEqual(['idle', undefined]);
			expect(nowPlaying.switching).toEqual({ media: otherMovie });
			vi.advanceTimersByTime(1000);
		} finally {
			vi.useRealTimers();
		}
		expect(requests).toEqual([]);
		expect(loads.map((load) => load.media)).toEqual([otherMovie]);
		await loads[0]?.finish(success(item(otherMovie)));
		expect([player.media, player.position, player.paused]).toEqual([otherMovie, 0, false]);
		expect(requests).toEqual([]);
		expect(opened).toEqual([movie]);
		expect(goto).not.toHaveBeenCalled();
	});

	it("makes the player's page follow the room's new media once", async () => {
		const { playback, player, nowPlaying, loads, open, engines } = inRoom();
		playback.receive(revised(1, { provider: 'Light' }), true);
		await open(movie);
		playback.receive(revised(2, { media: { kind: 'movie', id: 551 }, provider: 'Light' }), false);
		await loads[0]?.finish(success(item(otherMovie)));
		expect(goto).toHaveBeenCalledExactlyOnceWith('/watch/movie/551', {
			replace: true,
			reset: false
		});
		await open(otherMovie);
		expect(player.media).toEqual(otherMovie);
		expect(engines.map((engine) => engine.position)).toEqual([100, 100]);
		expect(nowPlaying.item?.media).toEqual(otherMovie);
	});

	it("shows the room's new media can't load, never going back to the one before", async () => {
		const { playback, player, nowPlaying, loads, open } = inRoom();
		playback.receive(revised(1, { provider: 'Light' }), true);
		await open(movie);
		playback.receive(revised(2, { media: { kind: 'movie', id: 551 }, provider: 'Light' }), false);
		await loads[0]?.finish(failure({ kind: 'network' }));
		expect(nowPlaying.switching?.error).toEqual({ kind: 'network' });
		// The others' changes on it change nothing; the user's commands reach nothing.
		playback.receive(revised(3, { media: { kind: 'movie', id: 551 }, playing: false }), false);
		player.play();
		expect([player.media, loads.length]).toEqual([undefined, 1]);
		nowPlaying.retry();
		await loads[1]?.finish(failure({ kind: 'network' }));
		// The room changing its media again tries that one.
		playback.receive(revised(4, { provider: 'Light' }), false);
		await loads[2]?.finish(success(item(movie)));
		expect([player.media, nowPlaying.switching]).toEqual([movie, undefined]);
	});

	it("puts the room's media in place of a page of another reached through history", async () => {
		const { playback, player, video, nowPlaying, requests, loads, open } = inRoom();
		// Nothing replaces a page while the room plays nothing.
		expect(playback.replacement(movie)).toBeUndefined();
		playback.receive(revised(1, { provider: 'Light' }), true);
		await open(movie);
		video.dispatchEvent(new Event('enterpictureinpicture'));
		nowPlaying.navigated(undefined);
		playback.receive(revised(2, { media: { kind: 'movie', id: 551 }, provider: 'Light' }), false);
		await loads[0]?.finish(success(item(otherMovie)));
		requests.length = 0;
		// Back leads to the page of the movie the room played before: the room's takes its place.
		expect(playback.replacement(movie)).toEqual(otherMovie);
		expect(playback.replacement(otherMovie)).toBeUndefined();
		expect([player.media, requests]).toEqual([otherMovie, []]);
		// The user choosing it asks the room for it.
		await open(movie);
		expect(requests[0]).toEqual({ kind: 'media', media: { kind: 'movie', id: 550 } });
	});

	it("puts the room's media in place of the page a failed switch left behind", async () => {
		const { playback, nowPlaying, requests, loads, open } = inRoom();
		playback.receive(revised(1, { provider: 'Light' }), true);
		await open(movie);
		playback.receive(revised(2, { media: { kind: 'movie', id: 551 }, provider: 'Light' }), false);
		await loads[0]?.finish(failure({ kind: 'network' }));
		requests.length = 0;
		expect(playback.replacement(movie)).toEqual(otherMovie);
		expect(requests).toEqual([]);
		expect(nowPlaying.switching?.error).toEqual({ kind: 'network' });
	});

	it('puts the media the user asked the room for in place of a page reached through history', async () => {
		const { playback, requests, open, asked } = inRoom();
		const thirdMovie: StreamMedia = { kind: 'movie', id: v.parse(tmdbIdSchema, 552) };
		playback.receive(revised(1, { provider: 'Light' }), true);
		await open(otherMovie);
		expect(asked.media).toEqual(otherMovie);
		requests.length = 0;
		// The room hasn't answered yet: the movie asked for loads as it is; Back to the room's own
		// movie, or to another, leads to the one asked for.
		expect(playback.replacement(otherMovie)).toBeUndefined();
		expect(playback.replacement(movie)).toEqual(otherMovie);
		expect(playback.replacement(thirdMovie)).toEqual(otherMovie);
		expect(requests).toEqual([]);
	});

	it('keeps the movie the user opened while the room, not there yet, still plays the one before', async () => {
		const { playback, player, nowPlaying, loads, open, requests } = inRoom();
		playback.receive(revised(1, { provider: 'Light' }), true);
		await open(movie);
		await open(otherMovie);
		expect(requests.at(-1)).toEqual({ kind: 'media', media: { kind: 'movie', id: 551 } });
		// Another participant's pause, applied before the user's movie.
		playback.receive(revised(2, { provider: 'Light', playing: false }), false);
		expect([player.media, nowPlaying.switching, loads]).toEqual([otherMovie, undefined, []]);
	});

	it('acts here only during the switch: a pause holds, the new media opening paused', async () => {
		const { playback, player, requests, loads, open } = inRoom();
		playback.receive(revised(1, { provider: 'Light' }), true);
		await open(movie);
		playback.receive(
			revised(2, { media: { kind: 'movie', id: 551 }, provider: 'Light', position: 0 }),
			false
		);
		requests.length = 0;
		vi.useFakeTimers();
		try {
			player.seek(500);
			player.setSpeed(2);
			player.pause();
			vi.advanceTimersByTime(1000);
		} finally {
			vi.useRealTimers();
		}
		expect(playback.localPause).toBe(true);
		await loads[0]?.finish(success(item(otherMovie)));
		expect([player.media, player.position, player.paused, player.speed]).toEqual([
			otherMovie,
			0,
			true,
			1
		]);
		expect(requests).toEqual([]);
		player.play();
		expect([playback.localPause, player.paused]).toEqual([false, false]);
		expect(requests).toEqual([]);
	});

	it('holds no pause during the switch to a paused room, which opens paused anyway', async () => {
		const { playback, player, requests, loads, open } = inRoom();
		playback.receive(revised(1, { provider: 'Light' }), true);
		await open(movie);
		playback.receive(
			revised(2, {
				media: { kind: 'movie', id: 551 },
				provider: 'Light',
				position: 0,
				playing: false
			}),
			false
		);
		requests.length = 0;
		player.pause();
		expect(playback.localPause).toBe(false);
		await loads[0]?.finish(success(item(otherMovie)));
		expect([player.media, player.paused]).toEqual([otherMovie, true]);
		// Someone presses play: the participant plays along.
		playback.receive(
			revised(3, { media: { kind: 'movie', id: 551 }, provider: 'Light', position: 0 }),
			false
		);
		expect(player.paused).toBe(false);
		expect(requests).toEqual([]);
	});

	it("switches in place in Android's window, whose closing pauses locally", async () => {
		const { playback, player, loads, open, requests, pictureInPicture } = inRoom();
		pictureInPicture.holds = 'app';
		playback.receive(revised(1, { provider: 'Light' }), true);
		await open(movie);
		pictureInPicture.emit({ type: 'entered' });
		playback.receive(
			revised(2, { media: { kind: 'movie', id: 551 }, provider: 'Light', position: 0 }),
			false
		);
		await loads[0]?.finish(success(item(otherMovie)));
		expect([player.media, player.paused, player.appInPictureInPicture]).toEqual([
			otherMovie,
			false,
			true
		]);
		expect(pictureInPicture.exits).toBe(0);
		requests.length = 0;
		// The user closes the window: the activity stops in it, then leaves it.
		pictureInPicture.emit({ type: 'stopped' });
		pictureInPicture.emit({ type: 'left' });
		expect([player.paused, playback.localPause, requests]).toEqual([true, true, []]);
	});

	it("keeps local the pause of Android's window closed before the stream's first frames", async () => {
		const { playback, player, video, nowPlaying, requests, pictureInPicture } = inRoom();
		pictureInPicture.holds = 'app';
		playback.receive(revised(1, { provider: 'Light' }), true);
		nowPlaying.navigated(item(movie));
		await settle();
		expect([player.stream?.provider, video.paused]).toEqual(['Light', false]);
		requests.length = 0;
		pictureInPicture.emit({ type: 'stopped' });
		expect([video.paused, player.pausedBySystem, playback.localPause]).toEqual([true, true, true]);
		playback.receive(revised(2, { provider: 'Light', position: 200 }), false);
		expect([video.paused, playback.localPause, requests]).toEqual([true, true, []]);
	});

	it('holds a pause as picture-in-picture ends during the switch, in a playing room only', async () => {
		for (const playing of [true, false]) {
			const { playback, player, video, nowPlaying, loads, open } = inRoom();
			playback.receive(revised(1, { provider: 'Light' }), true);
			await open(movie);
			video.dispatchEvent(new Event('enterpictureinpicture'));
			nowPlaying.navigated(undefined);
			playback.receive(
				revised(2, { media: { kind: 'movie', id: 551 }, provider: 'Light', position: 0, playing }),
				false
			);
			// The window closes: no video plays, so no pause event comes.
			video.dispatchEvent(new Event('leavepictureinpicture'));
			expect(playback.localPause).toBe(playing);
			await loads[0]?.finish(success(item(otherMovie)));
			expect([player.media, player.paused]).toEqual([otherMovie, true]);
		}
	});

	it('ends a local pause on play during the switch, the new media opening playing', async () => {
		const { playback, player, video, requests, loads, open } = inRoom();
		playback.receive(revised(1, { provider: 'Light' }), true);
		await open(movie);
		video.systemPause();
		playback.receive(
			revised(2, { media: { kind: 'movie', id: 551 }, provider: 'Light', position: 0 }),
			false
		);
		requests.length = 0;
		player.play();
		expect(playback.localPause).toBe(false);
		await loads[0]?.finish(success(item(otherMovie)));
		expect([player.media, player.paused]).toEqual([otherMovie, false]);
		expect(requests).toEqual([]);
	});

	it("switches back to the room's media on rejoining, the user's own lost with the connection", async () => {
		const { playback, player, loads, open, asked } = inRoom();
		playback.receive(revised(1, { provider: 'Light' }), true);
		await open(movie);
		await open(otherMovie);
		// The request was lost with the connection: the room still plays the movie.
		asked.media = undefined;
		playback.receive(revised(1, { provider: 'Light' }), true);
		expect(player.media).toBeUndefined();
		expect(loads.map((load) => load.media)).toEqual([movie]);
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
			{
				name: 'Light',
				audio: undefined,
				versionOf: undefined,
				tier: 1,
				language: undefined,
				status: 'playable',
				stream: light
			},
			{
				name: 'Nebula',
				audio: undefined,
				versionOf: undefined,
				tier: 1,
				language: undefined,
				status: 'pending'
			}
		]);
		playback.receive(revised(1, { provider: 'Nebula' }), true);
		await open(movie);
		expect([player.stream?.provider, playback.ownProvider]).toEqual(['Light', 'Light']);
		video.playTo(100);
		changeProviders([
			{
				name: 'Light',
				audio: undefined,
				versionOf: undefined,
				tier: 1,
				language: undefined,
				status: 'playable',
				stream: light
			},
			{
				name: 'Nebula',
				audio: undefined,
				versionOf: undefined,
				tier: 1,
				language: undefined,
				status: 'playable',
				stream: playable('Nebula', 1080)
			}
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
		const { playback, player, video, requests, open, loads, clock } = inRoom();
		playback.receive(revised(1, { provider: 'Light' }), true);
		await open(movie);
		requests.length = 0;
		video.systemPause();
		expect(playback.localPause).toBe(true);
		expect(requests).toEqual([]);
		playback.receive(revised(2, { provider: 'Light', position: 200, at: 10_000 }), false);
		expect([player.paused, player.position]).toEqual([true, 100]);
		const other = { media: { kind: 'movie', id: 551 }, provider: 'Light' } as const;
		playback.receive(revised(3, { ...other, position: 0 }), false);
		// The new movie loads paused.
		await loads[0]?.finish(success(item(otherMovie)));
		expect([player.media, player.paused, playback.localPause]).toEqual([otherMovie, true, true]);
		playback.receive(revised(4, { ...other, position: 200, at: 10_000 }), false);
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
