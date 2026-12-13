/**
 * Tests of when the player's progress is saved: every 10 s of playback at most, and on pause,
 * end, close and page hide; never before the video really played, nor before 10 s unless
 * watched.
 * @module
 */

import { describe, expect, it } from 'vitest';
import type { PlayerEvent } from '#lib/player/player-state.svelte.ts';
import { seconds, type Seconds } from '#lib/seconds.ts';
import { NO_SKIP_SEGMENTS, type SkipSegments } from '#lib/streams/skip-times.ts';
import type { StreamMedia } from '#lib/streams/stream-media.ts';
import { movie } from './fixtures/entries.ts';
import type { ProgressUpdate } from './library-state.svelte.ts';
import { ProgressRecorder, type RecordedPlayer } from './progress-recorder.ts';

/** A player whose state the test sets, and whose events it sends. */
class FakePlayer implements RecordedPlayer {
	media: StreamMedia | undefined = movie(1);
	position: Seconds = seconds(0);
	duration: Seconds | undefined = seconds(3000);
	skipSegments: SkipSegments = NO_SKIP_SEGMENTS;
	#listener: ((event: PlayerEvent) => void) | undefined;

	onEvent(listener: (event: PlayerEvent) => void): () => void {
		this.#listener = listener;
		return () => {
			this.#listener = undefined;
		};
	}

	send(event: PlayerEvent): void {
		this.#listener?.(event);
	}

	/** The video really starts playing. */
	starts(): void {
		this.send({ type: 'playing' });
	}

	/** Playback reaches `position`. */
	playTo(position: number): void {
		this.position = seconds(position);
		this.send({ type: 'timeUpdated', position: this.position });
	}
}

function setUp() {
	let time = 0;
	const player = new FakePlayer();
	const saved: { media: StreamMedia; update: ProgressUpdate }[] = [];
	const recorder = new ProgressRecorder(
		player,
		{ record: (media, update) => saved.push({ media, update }) },
		{ now: () => time }
	);
	recorder.attach();
	player.send({ type: 'opened', media: movie(1) });
	return {
		player,
		recorder,
		saved,
		/** The clock moves on by `ms`. */
		wait: (ms: number) => {
			time += ms;
		}
	};
}

describe('ProgressRecorder', () => {
	it('saves at most every 10 s while the video plays', () => {
		const { player, saved, wait } = setUp();
		player.starts();
		player.playTo(20);
		wait(9999);
		player.playTo(30);
		expect(saved).toEqual([]);
		wait(1);
		player.playTo(30.2);
		wait(5000);
		player.playTo(35);
		expect(saved.map((each) => each.update.position)).toEqual([30.2]);
	});

	it('saves at once on pause, at the end (watched) and on close', () => {
		const { player, saved } = setUp();
		player.starts();
		player.playTo(600);
		player.send({ type: 'paused' });
		player.playTo(3000);
		player.send({ type: 'ended' });
		player.send({ type: 'closing', media: movie(1) });
		expect(saved.map((each) => each.update)).toEqual([
			{ position: 600, duration: 3000, watched: false },
			{ position: 3000, duration: 3000, watched: true },
			{ position: 3000, duration: 3000, watched: true }
		]);
	});

	it('saves when the page is hidden, the open video only', () => {
		const { player, recorder, saved } = setUp();
		player.starts();
		player.playTo(600);
		recorder.save();
		player.send({ type: 'closing', media: movie(1) });
		recorder.save();
		expect(saved).toHaveLength(2);
	});

	it('saves nothing of a video that hasn’t played since it opened', () => {
		const { player, saved, wait } = setUp();
		// The start seek moves the position to where the video resumes, while it waits to play.
		wait(20_000);
		player.playTo(595);
		player.send({ type: 'paused' });
		player.send({ type: 'closing', media: movie(1) });
		expect(saved).toEqual([]);

		// Once it plays, it is saved.
		player.starts();
		player.send({ type: 'paused' });
		expect(saved.map((each) => each.update.position)).toEqual([595]);
	});

	it('saves nothing before the first moment of playback, unless the video is watched', () => {
		const { player, saved } = setUp();
		player.starts();
		player.playTo(0.095);
		player.send({ type: 'paused' });
		expect(saved).toEqual([]);
		player.duration = seconds(0.1);
		player.send({ type: 'paused' });
		expect(saved.map((each) => each.update.watched)).toEqual([true]);
	});

	it('counts the credits as watched', () => {
		const { player, saved } = setUp();
		player.starts();
		player.skipSegments = {
			...NO_SKIP_SEGMENTS,
			outro: [{ start: seconds(2500), end: seconds(2700) }]
		};
		player.playTo(2500);
		player.send({ type: 'closing', media: movie(1) });
		expect(saved.map((each) => each.update.watched)).toEqual([true]);
	});
});
