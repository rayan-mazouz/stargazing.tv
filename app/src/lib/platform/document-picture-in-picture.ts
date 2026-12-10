/**
 * The standard Picture-in-Picture API (the desktop app's Chromium): the `<video>` element pops
 * out into the system's window, which keeps playing while the user browses. Chromium draws the
 * window's buttons from the Media Session, so it needs nothing more of the player, and pauses the
 * video itself when its window closes.
 * @module
 */

import type { PictureInPictureEvent, PictureInPictureWindow } from './picture-in-picture.ts';

/** The window for `video`, or `undefined` where the page can't use the API. */
export function connectDocumentPictureInPicture(
	video: HTMLVideoElement,
	listener: (event: PictureInPictureEvent) => void
): PictureInPictureWindow | undefined {
	if (!('pictureInPictureEnabled' in document) || !document.pictureInPictureEnabled) {
		return undefined;
	}
	const entered = (): void => {
		listener({ type: 'entered' });
	};
	const left = (): void => {
		listener({ type: 'left' });
	};
	video.addEventListener('enterpictureinpicture', entered);
	video.addEventListener('leavepictureinpicture', left);
	return {
		holds: 'video',
		toggle: async () => {
			if (document.pictureInPictureElement === video) await document.exitPictureInPicture();
			else await video.requestPictureInPicture();
		},
		exit: async () => {
			if (document.pictureInPictureElement !== video) return;
			try {
				await document.exitPictureInPicture();
			} catch {
				// Refused (already leaving, through the system's own gesture): nothing to undo.
			}
		},
		update: () => undefined,
		disconnect: () => {
			video.removeEventListener('enterpictureinpicture', entered);
			video.removeEventListener('leavepictureinpicture', left);
		}
	};
}
