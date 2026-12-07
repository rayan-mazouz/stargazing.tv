/**
 * Tests of the player state class, with a fake `<video>` and fake services: opening plays the
 * stream the lookup picks, pauses the player didn't command are told apart, a stream that fails
 * hands over to the next provider from where it stood, playback resumes after the media source
 * is rebuilt, and closing releases everything.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { tmdbIdSchema } from '#lib/catalog/ids.ts';
import { failure, success, type Result } from '#lib/result.ts';
import { seconds, type Seconds } from '#lib/seconds.ts';
import { playable } from '#lib/streams/fixtures/streams.ts';
import type { PlayableStream } from '#lib/streams/playable-stream.ts';
import { NO_SKIP_SEGMENTS } from '#lib/streams/skip-times.ts';
import type { StreamsError } from '#lib/streams/streams-error.ts';
import type { EngineEvent } from './playback-engine.ts';
import type { PlayerServices, PlayerVideo } from './player-services.ts';
import { bufferedEndAt, PlayerState, type PlayerEvent } from './player-state.svelte.ts';

/** A `<video>` element's behaviour, as far as the player uses it. */
class FakeVideo extends EventTarget implements PlayerVideo {
	paused = true;
	ended = false;
	duration = Number.NaN;
	currentTime = 0;
	playbackRate = 1;
	defaultPlaybackRate = 1;
	volume = 1;
	muted = false;
	ranges: (readonly [number, number])[] = [];
	readonly buffered = {
		length: 0,
		start: (index: number) => this.ranges[index]?.[0] ?? 0,
		end: (index: number) => this.ranges[index]?.[1] ?? 0
	};

	play(): Promise<void> {
		if (this.paused) {
			this.paused = false;
			this.dispatchEvent(new Event('play'));
		}
		return Promise.resolve();
	}

	pause(): void {
		if (!this.paused) this.systemPause();
	}

	/** The system pauses the video, as Android does when it takes the audio focus. */
	systemPause(): void {
		this.paused = true;
		this.dispatchEvent(new Event('pause'));
	}

	/**
	 * The element reloads, as when its source is removed or replaced: paused without a `pause`
	 * event, back at 0 and at its default speed. Its `timeupdate` comes later, as a task.
	 */
	reload(): void {
		this.paused = true;
		this.playbackRate = this.defaultPlaybackRate;
		this.currentTime = 0;
	}

	/** Playback reaches `position`. */
	playTo(position: number): void {
		this.currentTime = position;
		this.dispatchEvent(new Event('timeupdate'));
	}

	/** The video plays to its end. */
	end(): void {
		this.ended = true;
		this.systemPause();
		this.dispatchEvent(new Event('ended'));
	}
}

/** An engine started by the fake services. */
interface StartedEngine {
	readonly provider: string;
	readonly position: Seconds;
	readonly fail: () => void;
	/** The engine rebuilds the media source after a media error. */
	readonly recover: () => void;
	destroyed: boolean;
}

/** Fake services: the lookup hands out `streams` in order, skipping failed providers. */
function fakeServices(streams: readonly PlayableStream[], lookupError?: StreamsError) {
	const engines: StartedEngine[] = [];
	const signals: AbortSignal[] = [];
	const wakeLocks = { held: 0 };
	const services: PlayerServices = {
		lookUp: (_media, _runtime, signal) => {
			signals.push(signal);
			if (lookupError !== undefined) return Promise.resolve(failure(lookupError));
			return Promise.resolve(
				success({
					providers: [],
					subscribe: () => () => undefined,
					pick: (excluded): Promise<Result<PlayableStream, StreamsError>> => {
						const next = streams.find((stream) => !excluded.has(stream.provider));
						return Promise.resolve(
							next === undefined ? failure({ kind: 'playbackFailed' }) : success(next)
						);
					}
				})
			);
		},
		fetchSkipSegments: () =>
			Promise.resolve(
				success({ ...NO_SKIP_SEGMENTS, intro: [{ start: seconds(30), end: seconds(90) }] })
			),
		fetchListedSubtitles: () => Promise.resolve(failure({ kind: 'network' })),
		startEngine: (_video, stream, position, listener: (event: EngineEvent) => void) => {
			const engine: StartedEngine = {
				provider: stream.provider,
				position,
				fail: () => {
					listener({ type: 'failed', reason: 'fatal network error' });
				},
				recover: () => {
					listener({ type: 'recovered' });
				},
				destroyed: false
			};
			engines.push(engine);
			return {
				setQuality: () => undefined,
				setAudioTrack: () => undefined,
				destroy: () => {
					engine.destroyed = true;
				}
			};
		},
		keepScreenAwake: () => {
			wakeLocks.held++;
			return () => {
				wakeLocks.held--;
			};
		},
		togglePictureInPicture: () => Promise.resolve()
	};
	return { services, engines, signals, wakeLocks };
}

/** Lets the player's promises run. */
function settle(): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, 0));
}

const media = { kind: 'movie', id: v.parse(tmdbIdSchema, 27205) } as const;

/** A player attached to a fake video, opened on `media` at 120 s. */
async function openPlayer(streams: readonly PlayableStream[], lookupError?: StreamsError) {
	const fake = fakeServices(streams, lookupError);
	const player = new PlayerState(() => Promise.resolve(fake.services));
	const video = new FakeVideo();
	const detach = player.attach(video);
	const events: PlayerEvent[] = [];
	player.onEvent((event) => events.push(event));
	player.open({ media, runtime: seconds(8880), startPosition: seconds(120) });
	await settle();
	// The first frames arrive.
	video.dispatchEvent(new Event('playing'));
	return { ...fake, player, video, detach, events };
}

describe('bufferedEndAt', () => {
	const ranges = [
		[0, 40],
		[100, 160]
	] as const;
	const buffered = {
		length: ranges.length,
		start: (index: number) => ranges[index]?.[0] ?? 0,
		end: (index: number) => ranges[index]?.[1] ?? 0
	};

	it('gives the end of the range holding the position, or the position', () => {
		expect(bufferedEndAt(buffered, seconds(10))).toBe(40);
		expect(bufferedEndAt(buffered, seconds(100))).toBe(160);
		expect(bufferedEndAt(buffered, seconds(60))).toBe(60);
	});
});

describe('PlayerState', () => {
	it('plays the stream the lookup picks, from the start position, with skip times alongside', async () => {
		const { player, video, engines, events } = await openPlayer([playable('Light', 2160)]);
		expect(engines.map(({ provider, position }) => [provider, position])).toEqual([['Light', 120]]);
		expect(player.status).toBe('playing');
		expect(player.stream?.provider).toBe('Light');
		expect(player.skipSegments.intro).toEqual([{ start: 30, end: 90 }]);
		expect(video.paused).toBe(false);
		expect(events).toEqual([
			{ type: 'opened', media },
			{ type: 'streamStarted', provider: 'Light', reason: 'first' }
		]);
	});

	it('tells the user’s pause from one the system made', async () => {
		const { player, video, events } = await openPlayer([playable('Light', 2160)]);
		player.pause();
		expect(player.paused).toBe(true);
		expect(player.pausedBySystem).toBe(false);

		player.play();
		video.systemPause();
		expect(player.paused).toBe(true);
		expect(player.pausedBySystem).toBe(true);
		expect(events.at(-1)).toEqual({ type: 'pausedBySystem' });

		player.play();
		expect(player.pausedBySystem).toBe(false);
	});

	it('never takes the end of the video for a pause', async () => {
		const { player, video, events } = await openPlayer([playable('Light', 2160)]);
		video.end();
		expect(player.ended).toBe(true);
		expect(player.pausedBySystem).toBe(false);
		expect(events.at(-1)).toEqual({ type: 'ended' });
	});

	it('moves to the next provider from the same position when a stream fails', async () => {
		const { player, video, engines, events } = await openPlayer([
			playable('Light', 2160),
			playable('Nebula', 1080)
		]);
		video.playTo(600);
		engines[0]?.fail();
		await settle();
		expect(
			engines.map(({ provider, position, destroyed }) => [provider, position, destroyed])
		).toEqual([
			['Light', 120, true],
			['Nebula', 600, false]
		]);
		expect(player.stream?.provider).toBe('Nebula');
		expect(events.at(-1)).toEqual({
			type: 'streamStarted',
			provider: 'Nebula',
			reason: 'fallback'
		});

		engines[1]?.fail();
		await settle();
		expect(player.status).toBe('failed');
		expect(player.error).toEqual({ kind: 'playbackFailed' });
	});

	it('starts the next provider paused when the user paused during the fallback', async () => {
		const { player, video, engines } = await openPlayer([
			playable('Light', 2160),
			playable('Nebula', 1080)
		]);
		engines[0]?.fail();
		// Tearing the engine down reloads the element: paused, without a `pause` event.
		video.reload();
		player.pause();
		expect(player.paused).toBe(true);
		await settle();
		expect(engines[1]?.provider).toBe('Nebula');
		expect(video.paused).toBe(true);
		expect(player.paused).toBe(true);
		expect(player.pausedBySystem).toBe(false);
	});

	it('plays the next provider when the user paused, then played, during the fallback', async () => {
		const { player, video, engines } = await openPlayer([
			playable('Light', 2160),
			playable('Nebula', 1080)
		]);
		engines[0]?.fail();
		video.reload();
		player.pause();
		player.play();
		expect(player.paused).toBe(false);
		await settle();
		expect(engines[1]?.provider).toBe('Nebula');
		expect(video.paused).toBe(false);
	});

	it('keeps the position while the source is replaced', async () => {
		const { player, video, engines, events } = await openPlayer([
			playable('Light', 2160),
			playable('Nebula', 1080)
		]);
		video.playTo(600);
		engines[0]?.fail();
		video.reload();
		video.dispatchEvent(new Event('timeupdate'));
		await settle();
		// The new source's element starts at 0 until it seeks to the start position.
		video.playTo(0);
		expect(player.position).toBe(600);
		expect(events.filter((event) => event.type === 'timeUpdated')).toEqual([
			{ type: 'timeUpdated', position: 600 }
		]);

		video.playTo(600);
		video.dispatchEvent(new Event('playing'));
		video.playTo(601);
		expect(player.position).toBe(601);
		expect(engines[1]?.position).toBe(600);
	});

	it('plays on where it stood, at its speed, after the media source is rebuilt', async () => {
		const { player, video, engines } = await openPlayer([playable('Light', 2160)]);
		player.setSpeed(1.5);
		video.playTo(600);
		video.reload();
		engines[0]?.recover();
		video.dispatchEvent(new Event('timeupdate'));
		expect(video.playbackRate).toBe(1.5);
		expect(video.defaultPlaybackRate).toBe(1.5);
		expect(video.currentTime).toBe(600);
		expect(video.paused).toBe(false);
		expect(player.paused).toBe(false);
		expect(player.position).toBe(600);
		expect(player.status).toBe('playing');
	});

	it('stays paused after the media source is rebuilt when the user paused', async () => {
		const { player, video, engines } = await openPlayer([playable('Light', 2160)]);
		player.pause();
		video.reload();
		engines[0]?.recover();
		expect(video.paused).toBe(true);
		expect(player.paused).toBe(true);
		expect(player.pausedBySystem).toBe(false);
	});

	it('says why nothing plays', async () => {
		const { player, engines, events } = await openPlayer([], { kind: 'notAired' });
		expect(engines).toEqual([]);
		expect(player.status).toBe('failed');
		expect(events).toEqual([
			{ type: 'opened', media },
			{ type: 'failed', error: { kind: 'notAired' } }
		]);
	});

	it('releases the lookup, the engine and the wake lock on close', async () => {
		const { player, engines, signals, wakeLocks } = await openPlayer([playable('Light', 2160)]);
		expect(wakeLocks.held).toBe(1);
		player.close();
		expect(signals[0]?.aborted).toBe(true);
		expect(engines[0]?.destroyed).toBe(true);
		expect(wakeLocks.held).toBe(0);
		expect(player.status).toBe('idle');
		expect(player.stream).toBeUndefined();
	});

	it('waits for its video element before starting a stream', async () => {
		const fake = fakeServices([playable('Light', 1080)]);
		const player = new PlayerState(() => Promise.resolve(fake.services));
		player.open({ media, runtime: undefined, startPosition: seconds(0) });
		await settle();
		expect(fake.engines).toEqual([]);
		const detach = player.attach(new FakeVideo());
		expect(fake.engines.map((engine) => engine.provider)).toEqual(['Light']);
		detach();
		expect(fake.engines[0]?.destroyed).toBe(true);
	});
});
