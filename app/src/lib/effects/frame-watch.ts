/**
 * The frame-rate watch: while something animates (a transition, an animation, a scroll), it
 * measures a window of {@link WATCH_WINDOW_MS} with the Long Animation Frames API, or from
 * `requestAnimationFrame` intervals where that API is missing, and hands each window to a
 * {@link FrameDropDetector}. Nothing runs while nothing animates, nor while the page is hidden
 * (frames aren't drawn then, which would read as dropped).
 * @module
 */

import {
	FrameDropDetector,
	LONG_FRAME_MS,
	WATCH_WINDOW_MS,
	type FrameWindow
} from './frame-drop-detector.ts';

/** Measures the long frames of one window; `stop` ends it and returns the time they took. */
type Measurement = () => number;

function measureLongAnimationFrames(start: number): Measurement {
	let longFramesMs = 0;
	const add = (entries: readonly PerformanceEntry[]): void => {
		for (const entry of entries) {
			if (entry.startTime >= start) longFramesMs += entry.duration;
		}
	};
	const observer = new PerformanceObserver((list) => {
		add(list.getEntries());
	});
	observer.observe({ type: 'long-animation-frame' });
	return () => {
		add(observer.takeRecords());
		observer.disconnect();
		return longFramesMs;
	};
}

function measureFrameIntervals(start: number): Measurement {
	let longFramesMs = 0;
	let previous = start;
	const tick = (time: number): void => {
		const interval = time - previous;
		if (interval > LONG_FRAME_MS) longFramesMs += interval;
		previous = time;
		frame = requestAnimationFrame(tick);
	};
	let frame = requestAnimationFrame(tick);
	return () => {
		cancelAnimationFrame(frame);
		return longFramesMs;
	};
}

const ANIMATION_EVENTS = ['transitionrun', 'animationstart', 'scroll'] as const;

/**
 * Watches the frame rate while something animates, and calls `onPersistentDrops` once frames
 * drop persistently, after which the watch stops.
 *
 * @returns A function that stops the watch.
 */
export function watchFrameRate(onPersistentDrops: () => void): () => void {
	const detector = new FrameDropDetector();
	const supportsLongAnimationFrames =
		typeof PerformanceObserver !== 'undefined' &&
		PerformanceObserver.supportedEntryTypes.includes('long-animation-frame');
	let current:
		| { readonly start: number; readonly measurement: Measurement; readonly timer: number }
		| undefined;

	const close = (judge: boolean): void => {
		if (current === undefined) return;
		const { start, measurement, timer } = current;
		current = undefined;
		clearTimeout(timer);
		const window: FrameWindow = {
			durationMs: performance.now() - start,
			longFramesMs: measurement()
		};
		if (judge && detector.record(window)) {
			stop();
			onPersistentDrops();
		}
	};
	const open = (): void => {
		if (current !== undefined || document.visibilityState !== 'visible') return;
		const start = performance.now();
		current = {
			start,
			measurement: supportsLongAnimationFrames
				? measureLongAnimationFrames(start)
				: measureFrameIntervals(start),
			timer: window.setTimeout(() => {
				close(true);
			}, WATCH_WINDOW_MS)
		};
	};
	const visibilityChanged = (): void => {
		if (document.visibilityState !== 'visible') close(false);
	};
	const stop = (): void => {
		for (const type of ANIMATION_EVENTS) document.removeEventListener(type, open, true);
		document.removeEventListener('visibilitychange', visibilityChanged);
		close(false);
	};

	for (const type of ANIMATION_EVENTS) {
		document.addEventListener(type, open, { capture: true, passive: true });
	}
	document.addEventListener('visibilitychange', visibilityChanged);
	return stop;
}
