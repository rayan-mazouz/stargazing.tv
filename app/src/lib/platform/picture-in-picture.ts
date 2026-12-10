/**
 * The system's picture-in-picture window (AGENTS.md, Player), behind one interface for both
 * shells: the desktop app pops the `<video>` element out with the standard Picture-in-Picture API
 * (`document-picture-in-picture.ts`); the Android app puts the whole activity, the app's page
 * with it, into Android's window through our plugin (`android-picture-in-picture.ts`), and the
 * page then shows the picture alone. The player state class drives it and hears what happens to
 * it: entering and leaving the window, the app stopping while in it (Android: the window closed
 * or the screen off), and the window's own buttons where the shell draws them (Android, whose
 * WebView has no Media Session of the system's: back by the seek step, play or pause, forward,
 * and the next episode while there is one). Loaded with the player's services.
 * @module
 */

import type { Seconds } from '#lib/seconds.ts';
import { androidShellPlugin } from './android-plugin.ts';
import { connectAndroidPictureInPicture } from './android-picture-in-picture.ts';
import { connectDocumentPictureInPicture } from './document-picture-in-picture.ts';

/** A button of the window: what the player does when it is pressed. */
export type PictureInPictureControl =
	'play' | 'pause' | 'seekBackward' | 'seekForward' | 'nextEpisode';

/** What happens to the window. */
export type PictureInPictureEvent =
	| { readonly type: 'entered' }
	/** The window closed, or the user went back to the app ("Back to tab", expanding it). */
	| { readonly type: 'left' }
	/** The app stopped while in the window (closed, or the screen went off): the video pauses. */
	| { readonly type: 'stopped' }
	| { readonly type: 'control'; readonly control: PictureInPictureControl };

/** The window's buttons and their names, through the i18n layer. */
export interface PictureInPictureControls {
	/** How far the seek buttons go (the "Seek step" setting). */
	readonly seekStep: Seconds;
	readonly labels: Readonly<Record<Exclude<PictureInPictureControl, 'nextEpisode'>, string>>;
	/**
	 * The next-episode button, while there is a next episode to offer: its name, and what it
	 * does (as the player's own next-episode button).
	 */
	readonly nextEpisode: { readonly label: string; readonly play: () => void } | undefined;
}

/** How the video plays, which the window follows. */
export interface PictureInPicturePlayback {
	/** Playing (not paused): only then does leaving the app enter the window. */
	readonly playing: boolean;
	/** The window's buttons; `undefined` while no video is open. */
	readonly controls: PictureInPictureControls | undefined;
}

/** The window, for one `<video>` element. */
export interface PictureInPictureWindow {
	/**
	 * What goes into the window: the video alone (desktop), or the app's whole window (Android),
	 * where the page shows the picture alone while in it.
	 */
	readonly holds: 'video' | 'app';
	/** Pops the video out into the window, or brings it back. A refusal changes nothing. */
	toggle(): Promise<void>;
	/** Brings the video back from the window, if it is there. A refusal changes nothing. */
	exit(): Promise<void>;
	/** Tells the window how the video plays now. */
	update(playback: PictureInPicturePlayback): void;
	/** Stops listening; the window no longer follows the video. */
	disconnect(): void;
}

/**
 * Connects `video` to the shell's picture-in-picture window, with `listener` told what happens to
 * it; `undefined` where there is none (a device without the feature, a page outside the shells
 * without the API).
 */
export async function connectPictureInPicture(
	video: HTMLVideoElement,
	listener: (event: PictureInPictureEvent) => void
): Promise<PictureInPictureWindow | undefined> {
	const plugin = await androidShellPlugin();
	if (plugin !== undefined) return connectAndroidPictureInPicture(plugin.shell, video, listener);
	return connectDocumentPictureInPicture(video, listener);
}
