/**
 * Tests of Android's picture-in-picture window as the app drives it: what the plugin is told of
 * the video (its size, where the picture shows, the buttons), sent again only when it changes;
 * the plugin's events validated before the player hears of them; entering and closing the window
 * only when it makes sense; and everything released on disconnecting.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { seconds } from '#lib/seconds.ts';
import type { AndroidWindowPlayback } from './android-plugin.ts';
import {
	connectAndroidPictureInPicture,
	containedPicture,
	windowPlayback,
	type MeasuredVideo,
	type PageBox
} from './android-picture-in-picture.ts';
import { fakeShellPlugin } from './fixtures/fake-shell-plugin.ts';
import type { PictureInPictureControls, PictureInPictureEvent } from './picture-in-picture.ts';

const CONTROLS: PictureInPictureControls = {
	seekStep: seconds(10),
	labels: {
		play: 'Play',
		pause: 'Pause',
		seekBackward: 'Back 10 seconds',
		seekForward: 'Forward 10 seconds'
	},
	nextEpisode: undefined
};

/** A page of 400 × 800 CSS pixels, whose time passes when the test says. */
class FakePage extends EventTarget {
	innerWidth = 400;
	innerHeight = 800;
	/** The timers set, by id: when each is due and what it runs. */
	readonly timers = new Map<number, { readonly due: number; readonly handler: () => void }>();
	/** The options of the last listener added, by event type. */
	readonly options = new Map<string, unknown>();
	#now = 0;
	#nextTimer = 1;

	override addEventListener(
		type: string,
		listener: EventListenerOrEventListenerObject | null,
		options?: AddEventListenerOptions | boolean
	): void {
		this.options.set(type, options);
		super.addEventListener(type, listener, options);
	}

	setTimeout(handler: () => void, delay: number): number {
		const id = this.#nextTimer++;
		this.timers.set(id, { due: this.#now + delay, handler });
		return id;
	}

	clearTimeout(id: number): void {
		this.timers.delete(id);
	}

	/** Lets `ms` milliseconds pass, running the timers due meanwhile. */
	elapse(ms: number): void {
		this.#now += ms;
		for (const [id, timer] of this.timers) {
			if (timer.due > this.#now) continue;
			this.timers.delete(id);
			timer.handler();
		}
	}
}

/** A `<video>` element as the window measures it. */
class FakeVideo extends EventTarget implements MeasuredVideo {
	videoWidth = 1920;
	videoHeight = 1080;
	box: PageBox = { left: 0, top: 64, width: 400, height: 300 };

	getBoundingClientRect(): PageBox {
		return this.box;
	}
}

/** Lets the plugin's answers and listeners settle. */
async function settle(): Promise<void> {
	for (let turn = 0; turn < 5; turn++) await Promise.resolve();
}

/** A window connected through a fake plugin that has picture-in-picture (unless `described`). */
async function connected(described: unknown = { supported: true }) {
	const sent: AndroidWindowPlayback[] = [];
	const calls: string[] = [];
	const fake = fakeShellPlugin(() => ({
		describePictureInPicture: () => Promise.resolve(described),
		setPictureInPicture: (playback) => {
			sent.push(playback);
			return Promise.resolve({});
		},
		enterPictureInPicture: () => {
			calls.push('enter');
			return Promise.resolve({ entered: true });
		},
		leavePictureInPicture: () => {
			calls.push('leave');
			return Promise.resolve({});
		}
	}));
	const video = new FakeVideo();
	const page = new FakePage();
	const events: PictureInPictureEvent[] = [];
	const pictureInPicture = await connectAndroidPictureInPicture(
		fake.plugin,
		video,
		(event) => {
			events.push(event);
		},
		page
	);
	await settle();
	return { fake, sent, calls, video, page, events, pictureInPicture };
}

describe('containedPicture', () => {
	it('letterboxes a wide picture in a taller box', () => {
		expect(containedPicture({ left: 0, top: 64, width: 400, height: 300 }, 1920, 1080)).toEqual({
			left: 0,
			top: 101.5,
			width: 400,
			height: 225
		});
	});

	it('pillarboxes a picture in a wider box', () => {
		expect(containedPicture({ left: 10, top: 0, width: 400, height: 100 }, 800, 400)).toEqual({
			left: 110,
			top: 0,
			width: 200,
			height: 100
		});
	});

	it('finds no picture in an element out of sight', () => {
		expect(containedPicture({ left: 0, top: 0, width: 1, height: 1 }, 1920, 1080)).toBeUndefined();
	});
});

describe('windowPlayback', () => {
	/** A 1920 × 1080 video in a 400 × 300 element, below a header, in a 400 × 800 page. */
	const measured = {
		videoWidth: 1920,
		videoHeight: 1080,
		box: { left: 0, top: 64, width: 400, height: 300 },
		pageWidth: 400,
		pageHeight: 800
	};

	it('describes the picture, where it shows in the page and the buttons', () => {
		expect(windowPlayback({ playing: true, controls: CONTROLS }, measured)).toEqual({
			playing: true,
			width: 1920,
			height: 1080,
			picture: { left: 0, top: 0.126875, width: 1, height: 0.28125 },
			controls: {
				seekStep: 10,
				play: 'Play',
				pause: 'Pause',
				seekBackward: 'Back 10 seconds',
				seekForward: 'Forward 10 seconds'
			}
		});
	});

	it('names the next-episode button while there is a next episode', () => {
		const controls = { ...CONTROLS, nextEpisode: { label: 'Next episode', play: () => undefined } };
		expect(windowPlayback({ playing: true, controls }, measured).controls).toEqual({
			seekStep: 10,
			play: 'Play',
			pause: 'Pause',
			seekBackward: 'Back 10 seconds',
			seekForward: 'Forward 10 seconds',
			nextEpisode: 'Next episode'
		});
	});

	it('leaves out a size not known yet, and buttons while no video is open', () => {
		const video = { ...measured, videoWidth: 0, videoHeight: 0 };
		expect(windowPlayback({ playing: false, controls: undefined }, video)).toEqual({
			playing: false
		});
	});
});

describe('connectAndroidPictureInPicture', () => {
	it('connects nothing on a device without picture-in-picture, or an invalid answer', async () => {
		for (const described of [{ supported: false }, { supported: 'yes' }, {}]) {
			const { pictureInPicture, fake } = await connected(described);
			expect([pictureInPicture, fake.listening()]).toEqual([undefined, 0]);
		}
	});

	it('tells the plugin of a change, once, and again when the page is resized', async () => {
		const { pictureInPicture, sent, video, page } = await connected();
		pictureInPicture?.update({ playing: true, controls: CONTROLS });
		pictureInPicture?.update({ playing: true, controls: CONTROLS });
		expect(sent).toHaveLength(1);
		video.box = { left: 0, top: 0, width: 800, height: 450 };
		page.innerWidth = 800;
		page.dispatchEvent(new Event('resize'));
		expect(sent.at(-1)?.picture).toEqual({ left: 0, top: 0, width: 1, height: 0.5625 });
		video.videoWidth = 1280;
		video.videoHeight = 720;
		video.dispatchEvent(new Event('resize'));
		expect([sent.length, sent.at(-1)?.width]).toEqual([3, 1280]);
	});

	it('tells the plugin where the picture moved once anything stops scrolling', async () => {
		const { pictureInPicture, sent, video, page } = await connected();
		// Scrolls don't bubble: heard as they pass the page, whatever element scrolls.
		expect(page.options.get('scroll')).toEqual({ capture: true, passive: true });
		pictureInPicture?.update({ playing: true, controls: CONTROLS });
		video.box = { left: 0, top: -36, width: 400, height: 300 };
		page.dispatchEvent(new Event('scroll'));
		page.elapse(60);
		video.box = { left: 0, top: -136, width: 400, height: 300 };
		page.dispatchEvent(new Event('scroll'));
		page.elapse(99);
		expect([sent.length, page.timers.size]).toEqual([1, 1]);
		page.elapse(1);
		expect([sent.length, page.timers.size]).toEqual([2, 0]);
		expect(sent.at(-1)?.picture).toEqual({ left: 0, top: -0.123125, width: 1, height: 0.28125 });
	});

	it('passes on valid events only, and each change of the window once', async () => {
		const { fake, events } = await connected();
		fake.emit('pictureInPictureChanged', { active: true });
		fake.emit('pictureInPictureChanged', { active: true });
		fake.emit('pictureInPictureChanged', { active: 'no' });
		fake.emit('pictureInPictureControl', { control: 'pause' });
		fake.emit('pictureInPictureControl', { control: 'eject' });
		fake.emit('pictureInPictureControl', { control: 'nextEpisode' });
		fake.emit('pictureInPictureStopped', {});
		fake.emit('pictureInPictureChanged', { active: false });
		expect(events).toEqual([
			{ type: 'entered' },
			{ type: 'control', control: 'pause' },
			{ type: 'control', control: 'nextEpisode' },
			{ type: 'stopped' },
			{ type: 'left' }
		]);
	});

	it('enters only out of the window, and closes it only from inside', async () => {
		const { pictureInPicture, fake, calls } = await connected();
		await pictureInPicture?.exit();
		await pictureInPicture?.toggle();
		fake.emit('pictureInPictureChanged', { active: true });
		await pictureInPicture?.toggle();
		await pictureInPicture?.exit();
		expect(calls).toEqual(['enter', 'leave']);
	});

	it('stops listening and turns entering off on disconnecting', async () => {
		const { pictureInPicture, fake, sent, page, video } = await connected();
		pictureInPicture?.update({ playing: true, controls: CONTROLS });
		video.box = { left: 0, top: 0, width: 400, height: 300 };
		page.dispatchEvent(new Event('scroll'));
		pictureInPicture?.disconnect();
		await settle();
		page.dispatchEvent(new Event('resize'));
		page.dispatchEvent(new Event('scroll'));
		page.elapse(100);
		expect(page.timers.size).toBe(0);
		expect([fake.listening(), sent.at(-1), sent.length]).toEqual([0, { playing: false }, 2]);
	});
});
