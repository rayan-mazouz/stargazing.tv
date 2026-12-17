/**
 * Tests of the player state class, with a fake `<video>` and fake services: opening plays the
 * stream the lookup picks, pauses the player didn't command are told apart, a stream that fails
 * hands over to the next provider from where it stood, playback resumes after the media source
 * is rebuilt, closing releases everything, and the shell's picture-in-picture window follows the
 * video, pauses it when the app stops in it, and drives it with its buttons.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { tmdbIdSchema } from '#lib/catalog/ids.ts';
import { seconds } from '#lib/seconds.ts';
import { playable, playableVariant } from '#lib/streams/fixtures/streams.ts';
import type { PlayableStream } from '#lib/streams/playable-stream.ts';
import type { ProviderState } from '#lib/streams/stream-lookup.ts';
import type { StreamsError } from '#lib/streams/streams-error.ts';
import type { PictureInPictureControls } from '#lib/platform/picture-in-picture.ts';
import { FakeVideo, fakeServices, settle } from './fixtures/fake-player.ts';
import { bufferedEndAt, PlayerState, type PlayerEvent } from './player-state.svelte.ts';

const media = { kind: 'movie', id: v.parse(tmdbIdSchema, 27205) } as const;

const CONTROLS: PictureInPictureControls = {
	seekStep: seconds(10),
	labels: { play: 'Play', pause: 'Pause', seekBackward: 'Back', seekForward: 'Forward' },
	nextEpisode: undefined
};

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
			{ type: 'streamStarted', provider: 'Light', reason: 'first' },
			{ type: 'playing' }
		]);
	});

	it('has shown no picture until the first frames arrive, and none once closed', async () => {
		const fake = fakeServices([playable('Light', 2160)]);
		const player = new PlayerState(() => Promise.resolve(fake.services));
		const video = new FakeVideo();
		player.attach(video);
		player.open({ media, runtime: seconds(8880), startPosition: seconds(0) });
		await settle();
		expect(player.pictureShown).toBe(false);
		video.dispatchEvent(new Event('loadeddata'));
		expect(player.pictureShown).toBe(true);
		player.close();
		expect(player.pictureShown).toBe(false);
	});

	it('hands the engine the variants of its stream probed after it started', async () => {
		const light = playable('Light', 2160);
		const { engines, changeProviders } = await openPlayer([light]);
		const nebula = playable('Nebula', 1080);
		changeProviders([
			{
				name: 'Nebula',
				audio: undefined,
				versionOf: undefined,
				tier: 1,
				language: undefined,
				status: 'playable',
				stream: nebula
			}
		]);
		expect(engines[0]?.variants).toEqual([]);

		const variants = [...light.variants, playableVariant(1080)];
		changeProviders([
			{
				name: 'Light',
				audio: undefined,
				versionOf: undefined,
				tier: 1,
				language: undefined,
				status: 'playable',
				stream: { ...light, variants }
			},
			{
				name: 'Nebula',
				audio: undefined,
				versionOf: undefined,
				tier: 1,
				language: undefined,
				status: 'playable',
				stream: nebula
			}
		]);
		expect(engines[0]?.variants).toEqual([variants]);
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

	describe('Vega’s versions', () => {
		const original = { ...playable('Vega', 1080), audio: 'original' } as const;
		const dub = { ...playable('Vega Dub', 1080), audio: 'englishDub' } as const;
		const states: readonly ProviderState[] = [
			{
				name: 'Light',
				audio: undefined,
				versionOf: undefined,
				tier: 1,
				language: undefined,
				status: 'playable',
				stream: playable('Light', 720)
			},
			{
				name: 'Vega',
				audio: 'original',
				versionOf: undefined,
				tier: 1,
				language: undefined,
				status: 'playable',
				stream: original
			},
			{
				name: 'Vega Dub',
				audio: 'englishDub',
				versionOf: 'Vega',
				tier: 1,
				language: undefined,
				status: 'playable',
				stream: dub
			}
		];

		it('switches to the version in the audio picked, from where playback stands', async () => {
			const { player, video, engines, changeProviders } = await openPlayer([original, dub]);
			changeProviders(states);
			expect(player.audioVersions.map(({ name }) => name)).toEqual(['Vega', 'Vega Dub']);
			video.playTo(300);
			player.switchAudio('englishDub');
			expect(engines.map(({ provider, position }) => [provider, position])).toEqual([
				['Vega', 120],
				['Vega Dub', 300]
			]);
			expect(player.audio).toBe('englishDub');
			// The provider menu's Vega plays already: nothing changes.
			player.switchProvider('Vega');
			expect(engines).toHaveLength(2);
		});

		it('switches to another provider’s language, starting on it, and keeps it picked', async () => {
			const { player, video, engines, changeProviders } = await openPlayer([
				playable('Light', 720),
				original,
				dub
			]);
			changeProviders(states);
			video.playTo(300);
			player.switchToLanguage('Vega', 'ja');
			expect(
				engines.map(({ provider, position, language }) => [provider, position, language])
			).toEqual([
				['Light', 120, undefined],
				['Vega', 300, 'ja']
			]);
			expect(player.audioLanguage).toBe('ja');
			expect(player.audio).toBe('original');
		});

		it('keeps the language picked for the same title, and forgets it for another', async () => {
			const { player, engines, changeProviders } = await openPlayer([
				playable('Light', 720),
				original,
				dub
			]);
			changeProviders(states);
			player.switchToLanguage('Vega', 'ja');
			player.open({ media, runtime: seconds(8880), startPosition: seconds(0) });
			await settle();
			expect(engines.at(-1)?.language).toBe('ja');
			// A room's switch closes the player before opening the same title again.
			player.close();
			player.open({ media, runtime: seconds(8880), startPosition: seconds(0) });
			await settle();
			expect(engines.at(-1)?.language).toBe('ja');
			const matrix = { kind: 'movie', id: v.parse(tmdbIdSchema, 603) } as const;
			player.open({ media: matrix, runtime: seconds(8160), startPosition: seconds(0) });
			await settle();
			expect(engines.at(-1)?.language).toBeUndefined();
			expect(player.audioLanguage).toBeUndefined();
		});

		it('plays the saved audio’s version when Vega is picked in the provider menu', async () => {
			const fake = fakeServices([playable('Light', 720), original, dub]);
			const player = new PlayerState(
				() => Promise.resolve(fake.services),
				() => ({ anime: 'englishDub', language: 'en' })
			);
			player.attach(new FakeVideo());
			player.open({ media, runtime: seconds(8880), startPosition: seconds(120) });
			await settle();
			fake.changeProviders(states);
			expect(player.audio).toBe('englishDub');
			player.switchProvider('Vega');
			expect(fake.engines.map(({ provider }) => provider)).toEqual(['Light', 'Vega Dub']);
		});
	});

	it('sends the commands that change playback for everyone to the room while routed', async () => {
		const { player, video, engines } = await openPlayer([
			playable('Light', 2160),
			playable('Nebula', 1080)
		]);
		const calls: unknown[] = [];
		const stop = player.routeCommands({
			play: () => calls.push('play'),
			pause: () => calls.push('pause'),
			seek: (position) => calls.push(['seek', position]),
			setSpeed: (speed) => calls.push(['speed', speed]),
			switchProvider: (name) => calls.push(['provider', name])
		});
		player.pause();
		player.seekBy(-500);
		player.setSpeed(1.5);
		player.switchProvider('Nebula');
		player.togglePlay();
		expect(calls).toEqual(['pause', ['seek', 0], ['speed', 1.5], ['provider', 'Nebula'], 'pause']);
		expect(video.paused).toBe(false);
		expect(engines).toHaveLength(1);

		player.applyPause();
		player.applySeek(300);
		player.applySpeed(2);
		expect(player.applyProvider('Nebula')).toBe(true);
		expect([video.paused, player.speed, engines.at(-1)?.provider]).toEqual([true, 2, 'Nebula']);
		expect(player.applyProvider('Polaris')).toBe(false);

		stop();
		player.play();
		expect(calls).toHaveLength(5);
	});

	it('nudges the rate around the speed, and keeps the nudge across a speed of its own', async () => {
		const { player, video } = await openPlayer([playable('Light', 2160)]);
		player.applySpeed(2);
		player.nudge(1.05);
		expect(video.playbackRate).toBeCloseTo(2.1);
		expect(player.speed).toBe(2);
		player.nudge(1);
		expect(video.playbackRate).toBe(2);
		player.nudge(0.95);
		player.applySpeed(1);
		expect(video.playbackRate).toBe(1);
	});

	it('drops the nudge when another movie or episode opens', async () => {
		const { player, video } = await openPlayer([playable('Light', 2160)]);
		player.nudge(1.05);
		expect(video.playbackRate).toBeCloseTo(1.05);
		player.open({
			media: { kind: 'movie', id: v.parse(tmdbIdSchema, 155) },
			runtime: undefined,
			startPosition: seconds(0)
		});
		await settle();
		expect(video.playbackRate).toBe(1);
	});

	it('opens paused when asked, until a play', async () => {
		const fake = fakeServices([playable('Light', 1080)]);
		const player = new PlayerState(() => Promise.resolve(fake.services));
		const video = new FakeVideo();
		player.attach(video);
		player.open({ media, runtime: undefined, startPosition: seconds(30), paused: true });
		await settle();
		expect(fake.engines.map((engine) => engine.position)).toEqual([30]);
		expect(video.paused).toBe(true);
		player.play();
		expect(video.paused).toBe(false);
	});

	describe('picture-in-picture', () => {
		it('tells the window whether the video plays, and its buttons while one is open', async () => {
			const { player, video, pictureInPicture } = await openPlayer([playable('Light', 1080)]);
			player.setPictureInPictureControls(CONTROLS);
			expect(pictureInPicture.updates.at(-1)).toEqual({ playing: true, controls: CONTROLS });
			player.pause();
			expect(pictureInPicture.updates.at(-1)).toEqual({ playing: false, controls: CONTROLS });
			video.play().catch(() => undefined);
			expect(pictureInPicture.updates.at(-1)).toEqual({ playing: true, controls: CONTROLS });
			player.close();
			expect(pictureInPicture.updates.at(-1)).toEqual({ playing: false, controls: undefined });
			expect(player.pictureInPictureAvailable).toBe(true);
		});

		it('shows the picture alone while the app’s whole window is in it', async () => {
			const fake = fakeServices([playable('Light', 1080)]);
			fake.pictureInPicture.holds = 'app';
			const player = new PlayerState(() => Promise.resolve(fake.services));
			const video = new FakeVideo();
			player.attach(video);
			const events: PlayerEvent[] = [];
			player.onEvent((event) => events.push(event));
			player.open({ media, runtime: undefined, startPosition: seconds(0) });
			await settle();
			fake.pictureInPicture.emit({ type: 'entered' });
			expect([player.pictureInPicture, player.appInPictureInPicture]).toEqual([true, true]);
			fake.pictureInPicture.emit({ type: 'left' });
			expect([player.pictureInPicture, player.appInPictureInPicture]).toEqual([false, false]);
			expect(events.at(-1)).toEqual({ type: 'leftPictureInPicture' });
		});

		it('keeps the video alone in the desktop’s window', async () => {
			const { player, video } = await openPlayer([playable('Light', 1080)]);
			video.dispatchEvent(new Event('enterpictureinpicture'));
			expect([player.pictureInPicture, player.appInPictureInPicture]).toEqual([true, false]);
		});

		it('pauses as the system when the app stops in the window, and only a playing video', async () => {
			const { player, video, pictureInPicture, events } = await openPlayer([
				playable('Light', 1080)
			]);
			pictureInPicture.emit({ type: 'stopped' });
			expect([video.paused, player.paused, player.pausedBySystem]).toEqual([true, true, true]);
			expect(events.slice(-2)).toEqual([{ type: 'paused' }, { type: 'pausedBySystem' }]);

			player.play();
			player.pause();
			const count = events.length;
			pictureInPicture.emit({ type: 'stopped' });
			expect([player.pausedBySystem, events.length]).toEqual([false, count]);
		});

		it('records a system pause when the app stops in the window before the stream’s first frames', async () => {
			const fake = fakeServices([playable('Light', 1080)]);
			const player = new PlayerState(() => Promise.resolve(fake.services));
			const video = new FakeVideo();
			video.deferEvents = true;
			player.attach(video);
			const events: PlayerEvent[] = [];
			player.onEvent((event) => events.push(event));
			player.open({ media, runtime: undefined, startPosition: seconds(0) });
			await settle();
			expect([events.at(-1), video.paused]).toEqual([
				{ type: 'streamStarted', provider: 'Light', reason: 'first' },
				false
			]);
			fake.pictureInPicture.emit({ type: 'stopped' });
			video.flushEvents();
			expect([video.paused, player.paused, player.pausedBySystem]).toEqual([true, true, true]);
			expect(events.slice(-2)).toEqual([{ type: 'paused' }, { type: 'pausedBySystem' }]);
		});

		it('records a system pause when the app stops in the window as the media source is rebuilt', async () => {
			const { player, video, engines, pictureInPicture, events } = await openPlayer([
				playable('Light', 1080)
			]);
			video.reload();
			engines[0]?.recover();
			expect(video.paused).toBe(false);
			pictureInPicture.emit({ type: 'stopped' });
			expect([video.paused, player.paused, player.pausedBySystem]).toEqual([true, true, true]);
			expect(events.slice(-2)).toEqual([{ type: 'paused' }, { type: 'pausedBySystem' }]);
		});

		it('starts the next provider paused when the app stops in the window during a fallback', async () => {
			const { player, video, engines, pictureInPicture } = await openPlayer([
				playable('Light', 2160),
				playable('Nebula', 1080)
			]);
			engines[0]?.fail();
			pictureInPicture.emit({ type: 'stopped' });
			await settle();
			expect([engines.at(-1)?.provider, video.paused, player.pausedBySystem]).toEqual([
				'Nebula',
				true,
				true
			]);
		});

		it('starts the next video paused when the app stops in the window during its lookup', async () => {
			const { player, video, engines, pictureInPicture, events } = await openPlayer([
				playable('Light', 1080)
			]);
			player.setPictureInPictureControls(CONTROLS);
			player.open({
				media: { kind: 'movie', id: v.parse(tmdbIdSchema, 155) },
				runtime: undefined,
				startPosition: seconds(0)
			});
			pictureInPicture.emit({ type: 'stopped' });
			expect([player.paused, player.pausedBySystem]).toEqual([true, true]);
			expect(events.slice(-2)).toEqual([{ type: 'paused' }, { type: 'pausedBySystem' }]);
			await settle();
			expect([engines.length, video.paused, player.paused, player.pausedBySystem]).toEqual([
				2,
				true,
				true,
				true
			]);
			expect(pictureInPicture.updates.at(-1)).toEqual({ playing: false, controls: CONTROLS });

			player.play();
			expect([video.paused, player.pausedBySystem]).toEqual([false, false]);
		});

		it('keeps a pause made during the lookup the participant’s own in a room', async () => {
			const { player, video, pictureInPicture } = await openPlayer([playable('Light', 1080)]);
			const calls: unknown[] = [];
			player.routeCommands({
				play: () => calls.push('play'),
				pause: () => calls.push('pause'),
				seek: (position) => calls.push(['seek', position]),
				setSpeed: () => undefined,
				switchProvider: () => undefined
			});
			player.open({
				media: { kind: 'movie', id: v.parse(tmdbIdSchema, 155) },
				runtime: undefined,
				startPosition: seconds(0)
			});
			pictureInPicture.emit({ type: 'stopped' });
			await settle();
			expect([calls, video.paused, player.pausedBySystem]).toEqual([[], true, true]);
		});

		it('records nothing when the app stops in the window during a lookup that starts paused', async () => {
			const { player, video, pictureInPicture, events } = await openPlayer([
				playable('Light', 1080)
			]);
			player.open({ media, runtime: undefined, startPosition: seconds(0), paused: true });
			const count = events.length;
			pictureInPicture.emit({ type: 'stopped' });
			await settle();
			expect([video.paused, player.pausedBySystem]).toEqual([true, false]);
			expect(events.slice(count).map((event) => event.type)).toEqual(['streamStarted']);
		});

		it('tells the window nothing plays once paused while the source is replaced', async () => {
			const { player, engines, pictureInPicture } = await openPlayer([
				playable('Light', 2160),
				playable('Nebula', 1080)
			]);
			player.setPictureInPictureControls(CONTROLS);
			engines[0]?.fail();
			player.pause();
			expect(pictureInPicture.updates.at(-1)).toEqual({ playing: false, controls: CONTROLS });
		});

		it('tells the window nothing plays once every provider failed', async () => {
			const { player, engines, pictureInPicture } = await openPlayer([playable('Light', 2160)]);
			player.setPictureInPictureControls(CONTROLS);
			engines[0]?.fail();
			await settle();
			expect(player.status).toBe('failed');
			expect(pictureInPicture.updates.at(-1)).toEqual({ playing: false, controls: CONTROLS });
		});

		it('takes the window’s buttons as the user’s commands, a room’s while routed', async () => {
			const { player, video, pictureInPicture } = await openPlayer([playable('Light', 1080)]);
			video.playTo(300);
			player.setPictureInPictureControls(CONTROLS);
			pictureInPicture.emit({ type: 'control', control: 'seekBackward' });
			expect(player.position).toBe(290);
			pictureInPicture.emit({ type: 'control', control: 'seekForward' });
			expect(player.position).toBe(300);
			pictureInPicture.emit({ type: 'control', control: 'pause' });
			expect([video.paused, player.pausedBySystem]).toEqual([true, false]);

			const calls: unknown[] = [];
			player.routeCommands({
				play: () => calls.push('play'),
				pause: () => calls.push('pause'),
				seek: (position) => calls.push(['seek', position]),
				setSpeed: () => undefined,
				switchProvider: () => undefined
			});
			pictureInPicture.emit({ type: 'control', control: 'play' });
			pictureInPicture.emit({ type: 'control', control: 'seekForward' });
			expect(calls).toEqual(['play', ['seek', 310]]);
		});

		it('plays the next episode from the window’s button only while there is one', async () => {
			const { player, pictureInPicture } = await openPlayer([playable('Light', 1080)]);
			pictureInPicture.emit({ type: 'control', control: 'nextEpisode' });
			player.setPictureInPictureControls(CONTROLS);
			pictureInPicture.emit({ type: 'control', control: 'nextEpisode' });
			const pressed: string[] = [];
			const nextEpisode = { label: 'Next episode', play: () => pressed.push('next') };
			player.setPictureInPictureControls({ ...CONTROLS, nextEpisode });
			pictureInPicture.emit({ type: 'control', control: 'nextEpisode' });
			expect(pressed).toEqual(['next']);
			expect(pictureInPicture.updates.at(-1)).toEqual({
				playing: true,
				controls: { ...CONTROLS, nextEpisode }
			});
		});

		it('disconnects the window as its element goes', async () => {
			const { player, detach, pictureInPicture } = await openPlayer([playable('Light', 1080)]);
			detach();
			pictureInPicture.emit({ type: 'entered' });
			expect([player.pictureInPicture, player.pictureInPictureAvailable]).toEqual([false, false]);
		});
	});
});
