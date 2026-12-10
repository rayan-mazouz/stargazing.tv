/**
 * Android's picture-in-picture window, through our plugin (`PictureInPictureWindow.kt`): the
 * whole activity goes into it, the page with it, which then shows the picture alone. The plugin
 * hears how the video plays (whether it plays, which alone lets leaving the app enter the
 * window; the picture's size, which shapes the window; where it shows in the page, for the
 * entering animation; the window's buttons and their names), sent again only when that changes, and
 * whenever the page is resized or scrolled (the picture moves; a scroll once it settles, since each
 * message is a call on Android's main thread).
 * Every event the plugin sends is validated here before the player hears of it.
 * @module
 */

import * as v from 'valibot';
import {
	listenToPlugin,
	type AndroidShellPlugin,
	type AndroidWindowPlayback
} from './android-plugin.ts';
import type {
	PictureInPictureControl,
	PictureInPictureEvent,
	PictureInPicturePlayback,
	PictureInPictureWindow
} from './picture-in-picture.ts';

/** The largest picture side, in pixels, the plugin takes (`WindowPlayback.kt`). */
const MAX_PICTURE_SIDE = 16_384;

/**
 * How long, in milliseconds, scrolling must stop before the plugin hears where the picture moved:
 * a timer rather than `scrollend`, which Chromium has only from 114 on.
 */
const SCROLL_SETTLE_MS = 100;

const describeSchema = v.object({ supported: v.boolean() });

const changedSchema = v.object({ active: v.boolean() });

const CONTROLS = [
	'play',
	'pause',
	'seekBackward',
	'seekForward',
	'nextEpisode'
] as const satisfies readonly PictureInPictureControl[];

const controlSchema = v.object({ control: v.picklist(CONTROLS) });

/** A rectangle in the page, in CSS pixels. */
export interface PageBox {
	readonly left: number;
	readonly top: number;
	readonly width: number;
	readonly height: number;
}

/** What the window reads of the `<video>` element. */
export interface MeasuredVideo extends EventTarget {
	readonly videoWidth: number;
	readonly videoHeight: number;
	getBoundingClientRect(): PageBox;
}

/** The page the window follows: its size, its resizes and scrolls, and its timers. */
export interface WindowPage extends Pick<EventTarget, 'addEventListener' | 'removeEventListener'> {
	readonly innerWidth: number;
	readonly innerHeight: number;
	setTimeout(handler: () => void, delay: number): number;
	clearTimeout(id: number): void;
}

/** Scrolls of any element of the page, heard as they pass the page (they don't bubble). */
const SCROLLS = { capture: true, passive: true } as const;

/** What the plugin needs of the `<video>` element, measured. */
export interface WindowVideo {
	readonly videoWidth: number;
	readonly videoHeight: number;
	/** The element's box in the page. */
	readonly box: PageBox;
	/** The page's size, in CSS pixels. */
	readonly pageWidth: number;
	readonly pageHeight: number;
}

/**
 * Where a picture of `width` by `height` shows in an element of `box` that fits it whole
 * (`object-contain`); `undefined` when the element has no room (out of sight).
 */
export function containedPicture(box: PageBox, width: number, height: number): PageBox | undefined {
	if (box.width <= 1 || box.height <= 1) return undefined;
	const scale = Math.min(box.width / width, box.height / height);
	const shown = { width: width * scale, height: height * scale };
	return {
		left: box.left + (box.width - shown.width) / 2,
		top: box.top + (box.height - shown.height) / 2,
		...shown
	};
}

/**
 * What the plugin is told of `playback`, for `video` as it stands: where the picture shows in
 * fractions of the page's size, which the shell maps onto the WebView whatever its scale.
 */
export function windowPlayback(
	playback: PictureInPicturePlayback,
	video: WindowVideo
): AndroidWindowPlayback {
	const { videoWidth: width, videoHeight: height, pageWidth, pageHeight } = video;
	const known = [width, height].every(
		(side) => Number.isInteger(side) && side > 0 && side <= MAX_PICTURE_SIDE
	);
	const shown = known ? containedPicture(video.box, width, height) : undefined;
	const picture =
		shown === undefined || pageWidth <= 0 || pageHeight <= 0
			? undefined
			: {
					left: shown.left / pageWidth,
					top: shown.top / pageHeight,
					width: shown.width / pageWidth,
					height: shown.height / pageHeight
				};
	const { controls } = playback;
	const nextEpisode = controls?.nextEpisode?.label;
	return {
		playing: playback.playing,
		...(known && { width, height }),
		...(picture !== undefined && { picture }),
		...(controls !== undefined && {
			controls: {
				seekStep: controls.seekStep,
				...controls.labels,
				...(nextEpisode !== undefined && { nextEpisode })
			}
		})
	};
}

/** What the plugin's `pictureInPictureControl` event says was pressed; `undefined` if invalid. */
export function pressedControl(data: unknown): PictureInPictureControl | undefined {
	const parsed = v.safeParse(controlSchema, data);
	return parsed.success ? parsed.output.control : undefined;
}

/** Whether the plugin's `pictureInPictureChanged` event says the window is open. */
export function windowActive(data: unknown): boolean | undefined {
	const parsed = v.safeParse(changedSchema, data);
	return parsed.success ? parsed.output.active : undefined;
}

/** The element as the plugin needs it, in `page`. */
function measure(video: MeasuredVideo, page: WindowPage): WindowVideo {
	const { left, top, width, height } = video.getBoundingClientRect();
	return {
		videoWidth: video.videoWidth,
		videoHeight: video.videoHeight,
		box: { left, top, width, height },
		pageWidth: page.innerWidth,
		pageHeight: page.innerHeight
	};
}

/**
 * The window for `video`, through `plugin`, following the resizes and scrolls of `page`; `undefined` where
 * the device has no picture-in-picture (or the plugin can't say).
 */
export async function connectAndroidPictureInPicture(
	plugin: AndroidShellPlugin,
	video: MeasuredVideo,
	listener: (event: PictureInPictureEvent) => void,
	page: WindowPage = window
): Promise<PictureInPictureWindow | undefined> {
	const described = v.safeParse(
		describeSchema,
		await plugin.describePictureInPicture().catch(() => undefined)
	);
	if (!described.success || !described.output.supported) return undefined;

	let active = false;
	let playback: PictureInPicturePlayback = { playing: false, controls: undefined };
	let sent: string | undefined;
	const send = (): void => {
		const description = windowPlayback(playback, measure(video, page));
		const key = JSON.stringify(description);
		if (key === sent) return;
		sent = key;
		plugin.setPictureInPicture(description).catch(() => {
			// The plugin refused it (a bug, not a state of the user's): the window keeps the last.
			sent = undefined;
		});
	};

	const stops = [
		listenToPlugin(plugin, 'pictureInPictureChanged', (data) => {
			const now = windowActive(data);
			if (now === undefined || now === active) return;
			active = now;
			listener({ type: active ? 'entered' : 'left' });
		}),
		listenToPlugin(plugin, 'pictureInPictureStopped', () => {
			listener({ type: 'stopped' });
		}),
		listenToPlugin(plugin, 'pictureInPictureControl', (data) => {
			const control = pressedControl(data);
			if (control !== undefined) listener({ type: 'control', control });
		})
	];
	let settling: number | undefined;
	const scrolled = (): void => {
		if (settling !== undefined) page.clearTimeout(settling);
		settling = page.setTimeout(() => {
			settling = undefined;
			send();
		}, SCROLL_SETTLE_MS);
	};
	video.addEventListener('resize', send);
	page.addEventListener('resize', send);
	page.addEventListener('scroll', scrolled, SCROLLS);

	return {
		holds: 'app',
		toggle: async () => {
			if (!active) await plugin.enterPictureInPicture();
		},
		exit: async () => {
			if (active) await plugin.leavePictureInPicture().catch(() => undefined);
		},
		update: (next) => {
			playback = next;
			send();
		},
		disconnect: () => {
			for (const stop of stops) stop();
			video.removeEventListener('resize', send);
			page.removeEventListener('resize', send);
			page.removeEventListener('scroll', scrolled, SCROLLS);
			if (settling !== undefined) page.clearTimeout(settling);
			void plugin.setPictureInPicture({ playing: false }).catch(() => undefined);
		}
	};
}
