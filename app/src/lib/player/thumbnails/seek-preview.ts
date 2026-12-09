/**
 * The seek preview's geometry: the moment under the pointer on the seek bar, the moment chosen
 * with arrow keys (a keyboard, a remote or a controller), where the preview sits above the bar,
 * and how to show one thumbnail's rectangle of its sprite. Thumbnails come from the provider's
 * sprites only (`#lib/streams/thumbnails.ts`); a provider without them shows the time alone.
 * @module
 */

import { seconds, type Seconds } from '#lib/seconds.ts';
import type { SpriteRectangle } from '#lib/streams/thumbnails.ts';
import { clampPosition } from '../seeking.ts';

/** The moment under a pointer `x` pixels along a seek bar `width` pixels wide. */
export function seekBarPosition(x: number, width: number, duration: Seconds): Seconds {
	if (width <= 0) return seconds(0);
	return clampPosition((x / width) * duration, duration);
}

/**
 * The preview's moment after an arrow press: `steps` seek steps from `preview` (negative: back),
 * within the video.
 */
export function movePreview(
	preview: Seconds,
	steps: number,
	step: Seconds,
	duration: Seconds
): Seconds {
	return clampPosition(preview + steps * step, duration);
}

/**
 * Where the preview's left edge sits, in pixels from the seek bar's: centred over `x`, the
 * preview (`previewWidth` wide) kept within the bar (`barWidth` wide).
 */
export function previewLeft(x: number, barWidth: number, previewWidth: number): number {
	const centred = x - previewWidth / 2;
	return Math.max(0, Math.min(centred, barWidth - previewWidth));
}

/**
 * How to show a sprite's rectangle `width` pixels wide: a box of `width` by `height`, clipping
 * the sprite image transformed by `scale(scale) translate(translateX px, translateY px)` from its
 * top left corner. Needs no knowledge of the sprite's own size.
 */
export interface SpriteView {
	readonly width: number;
	readonly height: number;
	readonly scale: number;
	readonly translateX: number;
	readonly translateY: number;
}

/** The view of `rectangle` of a sprite, shown `width` pixels wide. */
export function spriteView(rectangle: SpriteRectangle, width: number): SpriteView {
	const scale = width / rectangle.width;
	return {
		width,
		height: rectangle.height * scale,
		scale,
		translateX: -rectangle.x,
		translateY: -rectangle.y
	};
}
