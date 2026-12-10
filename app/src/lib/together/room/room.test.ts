/**
 * Tests of what a participant sends its room while playback moves: a run of seeks (a key held)
 * makes one request and no status, buffering is reported only once it lasts, and statuses never
 * come closer than their interval, so the room's message budget (30 at once, then 1 a second) is
 * never spent by playback alone. The room answers clock samples at once, its clock at 1000 as the
 * participant joins, so the drift is corrected as in a real room: the user's own seek holds until
 * the room's state follows it. Requests are numbered across the participant's sockets, and a
 * state answering one answers every earlier one too. Requests beyond the room's budget are held
 * back, keeping the latest intent of each kind in the order last expressed (a held seek takes the
 * latest target, a press of play or pause the last), timed on the monotonic clock; those meant
 * for a movie or episode the room left are dropped, the player switching to the room's in
 * place, and commands made during the switch never become requests. A change the room couldn't store or dropped for a spent budget, or one held back as
 * the connection dropped, is said once, back in the room, when it was the user's.
 * @module
 */

import { displayNameSchema, roomCodeSchema } from '@stargazing/room-protocol';
import * as v from 'valibot';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CatalogResult } from '#lib/catalog/catalog-error.ts';
import { date, rulesOn } from '#lib/catalog/fixtures/values.ts';
import { tmdbIdSchema } from '#lib/catalog/ids.ts';
import { FakeVideo, fakeServices } from '#lib/player/fixtures/fake-player.ts';
import { NowPlaying } from '#lib/player/now-playing.svelte.ts';
import { WatchChoices } from '#lib/player/watch-choice.ts';
import { PlayerState } from '#lib/player/player-state.svelte.ts';
import { success } from '#lib/result.ts';
import { seconds } from '#lib/seconds.ts';
import { playable } from '#lib/streams/fixtures/streams.ts';
import type { WatchItem } from '#lib/player/watch-item.ts';
import type { StreamMedia } from '#lib/streams/stream-media.ts';
import type { SocketHandlers } from '../socket/room-connection.ts';
import { Room } from './room.svelte.ts';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

const movieId = v.parse(tmdbIdSchema, 550);
const movie: StreamMedia = { kind: 'movie', id: movieId };
const PARTICIPANT = '0b6c3c1e-5f0a-4c8e-9d2a-7a1b2c3d4e5f';
const OTHER = '6f1d2e3c-4b5a-4c8e-9d2a-7a1b2c3d4e5f';
const THIRD = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

/** The room's welcome: it plays the movie on Light, from 100 s. */
const welcome = {
	type: 'welcome',
	participantId: PARTICIPANT,
	rejoinToken: 'A'.repeat(43),
	revised: {
		revision: 1,
		changedBy: OTHER,
		change: 'media',
		requestNumber: 0,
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
	/** When each request was sent, in order. */
	const requestTimes: number[] = [];
	let handlers: SocketHandlers | undefined;
	/** The movies and episodes loading for the player outside a page, until their result. */
	const loads: {
		readonly media: StreamMedia;
		readonly finish: (result: CatalogResult<WatchItem>) => void;
	}[] = [];
	const nowPlaying = new NowPlaying(
		player,
		(media) =>
			new Promise((resolve) => {
				loads.push({ media, finish: resolve });
			}),
		() => undefined,
		new WatchChoices(),
		() => rulesOn('2026-12-09')
	);
	/** The player's pages the room opened. */
	const opened: StreamMedia[] = [];
	const joinedAt = Date.now();
	/** How far the room's clock moved that the local one didn't count (a sleep). */
	const clock = { slept: 0 };
	/** The room's clock: 1000 as the participant joins. */
	const roomTime = (): number => 1000 + Date.now() - joinedAt + clock.slept;
	const room = new Room({
		code: v.parse(roomCodeSchema, '7KQ2M9XD'),
		displayName: v.parse(displayNameSchema, 'Alex'),
		backendOrigin: 'https://api.stargazing.tv',
		websiteOrigin: 'https://stargazing.tv',
		player,
		nowPlaying,
		openPage: (media) => opened.push(media),
		onEnded: () => undefined,
		openSocket: (_url, socketHandlers) => {
			handlers = socketHandlers;
			return {
				send: (data) => {
					if (data === 'ping') return;
					const message: unknown = JSON.parse(data);
					sent.push(message);
					if (isRequest(message)) requestTimes.push(Date.now());
					if (isClockSample(message)) {
						const reply = { type: 'clockReply', id: message.id, roomTime: roomTime() };
						queueMicrotask(() => handlers?.message(JSON.stringify(reply)));
					}
				},
				close: () => undefined
			};
		}
	});
	room.start();
	handlers?.open();
	handlers?.message(JSON.stringify(welcome));
	nowPlaying.navigated({
		media: movie,
		title: {
			kind: 'movie',
			id: movieId,
			name: 'Fight Club',
			releaseDate: date('1999-10-15'),
			adult: false,
			softcore: false
		},
		runtime: seconds(8340),
		seasonEpisodes: []
	});
	await vi.advanceTimersByTimeAsync(0);
	video.dispatchEvent(new Event('playing'));
	// Past the clock samples of the join.
	await vi.advanceTimersByTimeAsync(2000);
	sent.length = 0;
	requestTimes.length = 0;
	opened.length = 0;
	/** A state from the room, made by `changedBy`'s `change`, its request numbered `requestNumber`. */
	function receiveState(
		revision: number,
		changedBy: string,
		change: string,
		state: { readonly position: number; readonly at: number },
		requestNumber = 0
	): void {
		const message = {
			type: 'state',
			revised: {
				revision,
				changedBy,
				change,
				requestNumber,
				state: { ...welcome.revised.state, ...state }
			}
		};
		handlers?.message(JSON.stringify(message));
	}
	/** The room's side of the participant's current socket. */
	function server(): SocketHandlers {
		if (handlers === undefined) throw new Error('No socket open');
		return handlers;
	}
	return {
		room,
		player,
		video,
		nowPlaying,
		loads,
		sent,
		requestTimes,
		opened,
		roomTime,
		clock,
		receiveState,
		server
	};
}

/** The room's welcome when it plays nothing yet. */
const emptyRoomWelcome = {
	...welcome,
	revised: {
		revision: 1,
		changedBy: OTHER,
		change: 'media',
		requestNumber: 0,
		state: { speed: 1, playing: false, position: 0, at: 1000 }
	}
};

/** A movie the room doesn't play. */
const another: WatchItem = {
	media: { kind: 'movie', id: v.parse(tmdbIdSchema, 551) },
	title: {
		kind: 'movie',
		id: v.parse(tmdbIdSchema, 551),
		name: 'Another',
		releaseDate: date('1999-10-15'),
		adult: false,
		softcore: false
	},
	runtime: seconds(6000),
	seasonEpisodes: []
};

/**
 * The room can't store a request: it closes the socket with `unavailable`; the participant comes
 * back at its first retry (within 1.2 s: 1 s, give or take its jitter) and is welcomed with
 * `roomWelcome`.
 */
async function dropAndRejoin(server: () => SocketHandlers, roomWelcome: object): Promise<void> {
	server().message(JSON.stringify({ type: 'error', code: 'unavailable' }));
	server().close(4012);
	await vi.advanceTimersByTimeAsync(1200);
	server().open();
	server().message(JSON.stringify(roomWelcome));
}

/** Whether `message` is a request the participant sent. */
function isRequest(
	message: unknown
): message is { readonly requestNumber: number; readonly change: unknown } {
	return (
		typeof message === 'object' &&
		message !== null &&
		'type' in message &&
		message.type === 'request' &&
		'requestNumber' in message &&
		typeof message.requestNumber === 'number'
	);
}

/** Whether `message` is a clock sample the participant sent. */
function isClockSample(message: unknown): message is { readonly id: number } {
	return (
		typeof message === 'object' &&
		message !== null &&
		'type' in message &&
		message.type === 'clockSample' &&
		'id' in message &&
		typeof message.id === 'number'
	);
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
			{ type: 'request', requestNumber: 0, change: { kind: 'seek', position: player.position } }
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
			{ type: 'request', requestNumber: 0, change: { kind: 'seek', position: player.position } },
			{ type: 'status', buffering: false, provider: 'Light' }
		]);
	});

	it("holds the user's seek until the room's state follows it, then corrects the drift", async () => {
		const { player, video, sent, roomTime, receiveState } = await playingInRoom();
		// 2 s after joining, the room expects 102.
		expect(roomTime()).toBe(3000);
		player.seek(400);
		await vi.advanceTimersByTimeAsync(100);
		video.playTo(400.1);
		receiveState(2, OTHER, 'speed', { position: 102.1, at: 3100 });
		expect(player.position).toBe(400.1);
		await vi.advanceTimersByTimeAsync(200);
		expect(sent).toEqual([
			{ type: 'request', requestNumber: 0, change: { kind: 'seek', position: 400 } }
		]);
		video.playTo(400.3);
		expect(player.position).toBe(400.3);
		// The room follows the seek at 3300: 400 then, 405 five seconds on.
		receiveState(3, PARTICIPANT, 'seek', { position: 400, at: 3300 }, 0);
		await vi.advanceTimersByTimeAsync(5000);
		video.playTo(400.3);
		expect(player.position).toBe(405);
	});

	it("tells the user once back in the room that their change didn't reach it", async () => {
		const { room, player, sent, server } = await playingInRoom();
		player.pause();
		expect(sent).toEqual([
			{ type: 'request', requestNumber: 0, change: { kind: 'pause', position: 100 } }
		]);
		server().message(JSON.stringify({ type: 'error', code: 'unavailable' }));
		server().close(4012);
		expect(room.status).toBe('reconnecting');
		expect(room.notices).toEqual([{ text: 'Connection to the room lost. Reconnecting…', id: 1 }]);
		// The first retry comes within 1.2 s (1 s, give or take its jitter).
		await vi.advanceTimersByTimeAsync(1200);
		server().open();
		server().message(JSON.stringify(welcome));
		expect(room.status).toBe('joined');
		expect(room.notices.at(-1)).toEqual({
			text: "Your change didn't reach the room. You're following the room again.",
			id: 2
		});
		await vi.advanceTimersByTimeAsync(5000);
		expect(room.notices.at(-1)?.id).toBe(2);
	});

	it("says so when the movie or episode the user opened didn't reach the room", async () => {
		const { room, player, sent, receiveState, server } = await playingInRoom();
		player.pause();
		receiveState(2, PARTICIPANT, 'pause', { position: 100, at: 3000 }, 0);
		room.playback.opening(another);
		expect(sent).toEqual([
			{ type: 'request', requestNumber: 0, change: { kind: 'pause', position: 100 } },
			{
				type: 'request',
				requestNumber: 1,
				change: { kind: 'media', media: { kind: 'movie', id: 551 } }
			}
		]);
		await dropAndRejoin(server, welcome);
		expect(room.notices.at(-1)?.text).toBe(
			"Your change didn't reach the room. You're following the room again."
		);
	});

	it('says only that the user is back when the change lost was one the app sent', async () => {
		const { room, sent, server } = await playingInRoom();
		// The room plays nothing as the participant comes back: the app offers what it plays.
		await dropAndRejoin(server, emptyRoomWelcome);
		expect(room.notices.at(-1)?.text).toBe('Back in the room');
		expect(sent.filter(isRequest)).toEqual([
			{
				type: 'request',
				requestNumber: 0,
				change: {
					kind: 'media',
					media: { kind: 'movie', id: 550 },
					position: 100,
					playing: true,
					provider: 'Light'
				}
			}
		]);
		await dropAndRejoin(server, emptyRoomWelcome);
		expect(room.notices.at(-1)?.text).toBe('Back in the room');
	});

	it('keeps numbering requests across sockets, so a late state answers none sent since', async () => {
		const { room, player, sent, receiveState, server } = await playingInRoom();
		await dropAndRejoin(server, emptyRoomWelcome);
		await dropAndRejoin(server, emptyRoomWelcome);
		expect(sent.filter(isRequest).map((message) => message.requestNumber)).toEqual([0, 1]);
		// The room plays the movie again: nothing is offered, and the user's pause is the first
		// request of this socket.
		await dropAndRejoin(server, welcome);
		sent.length = 0;
		player.pause();
		expect(sent.filter(isRequest).map((message) => message.requestNumber)).toEqual([2]);
		// A state the first socket's request made, arriving late: it answers that one only.
		receiveState(1, PARTICIPANT, 'media', { position: 100, at: 1000 }, 0);
		await dropAndRejoin(server, welcome);
		expect(room.notices.at(-1)?.text).toBe(
			"Your change didn't reach the room. You're following the room again."
		);
	});

	it('takes a state answering a request as the answer to every earlier one', async () => {
		const { room, player, sent, receiveState, server } = await playingInRoom();
		player.pause();
		player.pause();
		expect(sent.filter(isRequest).map((message) => message.requestNumber)).toEqual([0, 1]);
		// No state answers the first, as for a request that changed nothing; the second's does.
		receiveState(2, PARTICIPANT, 'pause', { position: 100, at: 3000 }, 1);
		await dropAndRejoin(server, welcome);
		expect(room.notices.at(-1)?.text).toBe('Back in the room');
	});

	it("estimates the room's clock afresh on rejoining, after the device slept", async () => {
		const { room, server, clock } = await playingInRoom();
		clock.slept = 60_000;
		await dropAndRejoin(server, welcome);
		await vi.advanceTimersByTimeAsync(2000);
		// 5.2 s since joining, plus the minute slept: the room's clock says 66 200, and the movie
		// it plays from 100 s at 1000 is at 165.2 s.
		const opening = room.playback.opening({
			media: movie,
			title: {
				kind: 'movie',
				id: movieId,
				name: 'Fight Club',
				releaseDate: date('1999-10-15'),
				adult: false,
				softcore: false
			},
			runtime: seconds(8340),
			seasonEpisodes: []
		});
		expect(opening.position).toBeCloseTo(165.2);
	});

	it('says who joined and left together, in one notice each', async () => {
		const { room, server } = await playingInRoom();
		const self = { id: PARTICIPANT, displayName: 'Alex', buffering: false };
		const sam = { id: OTHER, displayName: 'Sam', buffering: false };
		const kim = { id: THIRD, displayName: 'Kim', buffering: false };
		server().message(JSON.stringify({ type: 'participants', participants: [self, sam, kim] }));
		expect(room.notices.map((notice) => notice.text)).toEqual(['Sam and Kim joined']);
		server().message(JSON.stringify({ type: 'participants', participants: [self] }));
		expect(room.notices.map((notice) => notice.text)).toEqual([
			'Sam and Kim joined',
			'Sam and Kim left'
		]);
	});

	it('says who came and went while the participant was away, back in the room', async () => {
		const { room, server } = await playingInRoom();
		const self = { id: PARTICIPANT, displayName: 'Alex', buffering: false };
		const sam = { id: OTHER, displayName: 'Sam', buffering: false };
		const kim = { id: THIRD, displayName: 'Kim', buffering: false };
		server().message(JSON.stringify({ type: 'participants', participants: [self, sam] }));
		await dropAndRejoin(server, { ...welcome, participants: [self, kim] });
		expect(room.notices.map((notice) => notice.text)).toEqual([
			'Back in the room',
			'Kim joined',
			'Sam left'
		]);
	});

	it('names no one when rejoined as a new participant, the room having forgotten this one', async () => {
		const { room, server } = await playingInRoom();
		const sam = { id: OTHER, displayName: 'Sam', buffering: false };
		await dropAndRejoin(server, {
			...welcome,
			participantId: THIRD,
			participants: [sam, { id: THIRD, displayName: 'Alex', buffering: false }]
		});
		expect(room.notices.map((notice) => notice.text)).toEqual([
			'Connection to the room lost. Reconnecting…',
			'Back in the room',
			'Sam joined'
		]);
	});

	it('holds requests beyond the budget, a held seek taking the latest target', async () => {
		const { player, sent, requestTimes } = await playingInRoom();
		const start = Date.now();
		// 30 taps on seek forward, 350 ms apart: each tap's request leaves 300 ms after it.
		for (let tap = 0; tap < 30; tap++) {
			player.seek(player.position + 10);
			await vi.advanceTimersByTimeAsync(350);
		}
		await vi.advanceTimersByTimeAsync(10_000);
		// 18 at once, then 1 every 2 s: taps 0 to 20 leave at once (the budget is down to half a
		// request at the 21st, 7.3 s in); then the latest seek held leaves once the budget allows,
		// at 8.3 s (tap 22's), 10.3 s (tap 28's) and 12.3 s (tap 29's, the last: 400).
		const seeks = sent.filter(isRequest).map((message) => message.change);
		expect(seeks).toEqual([
			...Array.from({ length: 21 }, (_, tap) => ({ kind: 'seek', position: 110 + tap * 10 })),
			{ kind: 'seek', position: 330 },
			{ kind: 'seek', position: 390 },
			{ kind: 'seek', position: 400 }
		]);
		expect(requestTimes.map((time) => time - start)).toEqual([
			...Array.from({ length: 21 }, (_, tap) => 300 + tap * 350),
			8300,
			10_300,
			12_300
		]);
		expect(player.position).toBe(400);
		// The room's own budget (20 at once, then 1 every 2 s) is never spent: by each request,
		// at most 20 plus one per 2 s since the first were sent.
		const [first = 0] = requestTimes;
		requestTimes.forEach((time, index) => {
			expect(index + 1).toBeLessThanOrEqual(20 + Math.floor((time - first) / 2000));
		});
	});

	it('sends only the last of play and pause pressed again and again beyond the budget', async () => {
		const { player, sent } = await playingInRoom();
		// 41 presses: pause, play, pause… the last a pause.
		for (let press = 0; press <= 40; press++) {
			if (press % 2 === 0) player.pause();
			else player.play();
		}
		await vi.advanceTimersByTimeAsync(60_000);
		const changes = sent.filter(isRequest).map((message) => message.change);
		// 18 at once, then the last press alone, 2 s later.
		expect(changes).toEqual([
			...Array.from({ length: 18 }, (_, press) =>
				press % 2 === 0 ? { kind: 'pause', position: 100 } : { kind: 'play' }
			),
			{ kind: 'pause', position: 100 }
		]);
		expect(player.paused).toBe(true);
	});

	it('sends the latest intents held back in the order the user last expressed them', async () => {
		const { player, sent } = await playingInRoom();
		for (let press = 0; press < 18; press++) player.play();
		player.seek(500);
		await vi.advanceTimersByTimeAsync(300);
		player.pause();
		player.seek(600);
		await vi.advanceTimersByTimeAsync(10_000);
		// The room ends paused at 600, as the player: the pause at 500, then the seek to 600.
		expect(sent.filter(isRequest).slice(18)).toEqual([
			{ type: 'request', requestNumber: 18, change: { kind: 'pause', position: 500 } },
			{ type: 'request', requestNumber: 19, change: { kind: 'seek', position: 600 } }
		]);
		expect(player.paused).toBe(true);
		expect(player.position).toBe(600);
	});

	it('drops the requests held or waiting for a movie the room left for another', async () => {
		const { player, sent, server } = await playingInRoom();
		for (let press = 0; press < 18; press++) player.play();
		player.seek(500);
		await vi.advanceTimersByTimeAsync(300);
		player.pause();
		// A seek whose request waits for the end of a quick run of seeks.
		player.seek(700);
		// Before the budget allows them, someone else starts another movie.
		server().message(
			JSON.stringify({
				type: 'state',
				revised: {
					revision: 2,
					changedBy: OTHER,
					change: 'media',
					requestNumber: 0,
					state: {
						media: { kind: 'movie', id: 551 },
						speed: 1,
						playing: true,
						position: 0,
						at: 3300
					}
				}
			})
		);
		await vi.advanceTimersByTimeAsync(10_000);
		expect(sent.filter(isRequest)).toHaveLength(18);
	});

	it("switches the player to the room's new movie, sending nothing during the switch", async () => {
		const { room, player, video, nowPlaying, loads, sent, opened, server } = await playingInRoom();
		// The user browses another page while the video plays in picture-in-picture.
		video.dispatchEvent(new Event('enterpictureinpicture'));
		nowPlaying.navigated(undefined);
		server().message(
			JSON.stringify({
				type: 'state',
				revised: {
					revision: 2,
					changedBy: OTHER,
					change: 'media',
					requestNumber: 0,
					state: {
						media: { kind: 'movie', id: 551 },
						provider: 'Light',
						speed: 1,
						playing: true,
						position: 0,
						at: 3000
					}
				}
			})
		);
		// The movie the room left stops at once.
		expect([player.media, nowPlaying.switching]).toEqual([undefined, { media: another.media }]);
		player.seek(700);
		player.setSpeed(2);
		player.pause();
		await vi.advanceTimersByTimeAsync(1000);
		expect(sent.filter(isRequest)).toEqual([]);
		expect(room.playback.localPause).toBe(true);
		loads[0]?.finish(success(another));
		await vi.advanceTimersByTimeAsync(0);
		// The room's movie opens in place, paused by the user's pause, where the room is.
		expect([player.media, player.paused, player.position]).toEqual([another.media, true, 1]);
		expect(opened).toEqual([]);
		player.play();
		await vi.advanceTimersByTimeAsync(1000);
		expect([room.playback.localPause, player.paused]).toEqual([false, false]);
		expect(sent.filter(isRequest)).toEqual([]);
	});

	it('keeps a seek held for the movie the user started, once the room plays it', async () => {
		const { player, video, nowPlaying, sent, server } = await playingInRoom();
		for (let press = 0; press < 17; press++) player.play();
		nowPlaying.navigated(another);
		await vi.advanceTimersByTimeAsync(0);
		video.dispatchEvent(new Event('playing'));
		player.seek(300);
		await vi.advanceTimersByTimeAsync(300);
		server().message(
			JSON.stringify({
				type: 'state',
				revised: {
					revision: 2,
					changedBy: PARTICIPANT,
					change: 'media',
					requestNumber: 17,
					state: {
						media: { kind: 'movie', id: 551 },
						speed: 1,
						playing: true,
						position: 0,
						at: 3000
					}
				}
			})
		);
		await vi.advanceTimersByTimeAsync(10_000);
		expect(sent.filter(isRequest).slice(17)).toEqual([
			{
				type: 'request',
				requestNumber: 17,
				change: { kind: 'media', media: { kind: 'movie', id: 551 } }
			},
			{ type: 'request', requestNumber: 18, change: { kind: 'seek', position: 300 } }
		]);
	});

	it("doesn't hold a request for the time the device's clock is set back", async () => {
		const { player, sent } = await playingInRoom();
		for (let press = 0; press < 18; press++) player.play();
		vi.setSystemTime(Date.now() - 3_600_000);
		player.pause();
		// The budget allows one more 2 s after the last request, whatever the wall clock says.
		await vi.advanceTimersByTimeAsync(1999);
		expect(sent.filter(isRequest)).toHaveLength(18);
		await vi.advanceTimersByTimeAsync(1);
		expect(sent.filter(isRequest).at(-1)).toEqual({
			type: 'request',
			requestNumber: 18,
			change: { kind: 'pause', position: 100 }
		});
	});

	it("tells the user that changes held for the budget didn't reach the room", async () => {
		const { room, player, sent, server } = await playingInRoom();
		for (let press = 0; press < 19; press++) player.pause();
		expect(sent.filter(isRequest)).toHaveLength(18);
		server().close(1006);
		await vi.advanceTimersByTimeAsync(1200);
		server().open();
		server().message(JSON.stringify(welcome));
		expect(room.notices.at(-1)?.text).toBe(
			"Your change didn't reach the room. You're following the room again."
		);
		await vi.advanceTimersByTimeAsync(10_000);
		expect(sent.filter(isRequest)).toHaveLength(18);
	});

	it('says so when the room dropped a change of the user for a spent budget', async () => {
		const { room, player, server } = await playingInRoom();
		player.pause();
		server().message(JSON.stringify({ type: 'error', code: 'tooManyMessages' }));
		server().close(4008);
		await vi.advanceTimersByTimeAsync(1200);
		server().open();
		server().message(JSON.stringify(welcome));
		expect(room.notices.at(-1)?.text).toBe(
			"Your change didn't reach the room. You're following the room again."
		);
	});

	it("moves the player to a paused room's position on rejoining", async () => {
		const { player, roomTime, server } = await playingInRoom();
		server().close(1006);
		await vi.advanceTimersByTimeAsync(1200);
		// Meanwhile, someone paused the room and moved it to 1500.
		const paused = { ...welcome.revised.state, playing: false, position: 1500, at: roomTime() };
		server().open();
		server().message(
			JSON.stringify({
				...welcome,
				revised: { ...welcome.revised, revision: 5, change: 'seek', state: paused }
			})
		);
		expect(player.position).toBe(1500);
		expect(player.paused).toBe(true);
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
