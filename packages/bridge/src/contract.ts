/**
 * The contract between the app and the desktop shell: the bridge's version, the name under which
 * the preload exposes it to the app, its shape, and the IPC channels the preload and the main
 * process talk over (deep links, the trailer player's data, downloads, the backup folder, closing,
 * updates, the window's background). The app, the preload and the main process all import it, so none of them
 * can drift from the others.
 * @module
 */

import * as v from 'valibot';
import type { BackupMessage } from './backups.ts';
import type { DeepLink } from './deep-link.ts';
import type { DownloadSubtitles } from './downloads.ts';
import type { VideoExtension } from './download-names.ts';

/**
 * The bridge's protocol version. Every message carries it, and every reader refuses any other
 * (`AGENTS.md`, Formats).
 */
export const BRIDGE_VERSION = 0;

/** The global under which the preload exposes the bridge to the app (`window.stargazingDesktop`). */
export const BRIDGE_GLOBAL_NAME = 'stargazingDesktop';

/** The IPC channels between the preload and the main process. */
export const CHANNELS = {
	/** Preload to main: the page is ready to receive deep links ({@link DeepLinksReadyMessage}). */
	deepLinksReady: 'deep-links:ready',
	/** Main to preload: a deep link for the app ({@link DeepLinkMessage}). */
	deepLink: 'deep-links:link',
	/**
	 * Preload to main, answered: clear the trailer player's data ({@link ClearTrailerDataMessage}).
	 */
	clearTrailerData: 'trailers:clear',
	/** Preload to main, answered: where to save a download ({@link ChooseDownloadTargetMessage}). */
	chooseDownloadTarget: 'downloads:choose',
	/** Preload to main, answered: get a download's file ready ({@link OpenDownloadFileMessage}). */
	openDownloadFile: 'downloads:open',
	/** Preload to main, answered: write a chunk of a download ({@link WriteDownloadFileMessage}). */
	writeDownloadFile: 'downloads:write',
	/** Preload to main, answered: name a whole download ({@link FinishDownloadFileMessage}). */
	finishDownloadFile: 'downloads:finish',
	/** Preload to main, answered: delete a partial download ({@link DiscardDownloadFileMessage}). */
	discardDownloadFile: 'downloads:discard',
	/**
	 * Preload to main, answered: whether a finished download's file is still there
	 * ({@link CheckDownloadFileMessage}).
	 */
	checkDownloadFile: 'downloads:check',
	/** Preload to main, answered: an operation on the backup folder ({@link BackupMessage}). */
	backups: 'backups:operation',
	/** Main to preload: the app is closing (`AppClosingMessage`). */
	appClosing: 'app:closing',
	/** Preload to main: the page is ready to close (`ReadyToCloseMessage`). */
	readyToClose: 'app:ready-to-close',
	/** Preload to main, answered: check for a newer release ({@link CheckForUpdateMessage}). */
	checkForUpdate: 'updates:check',
	/** Preload to main, answered: download that release ({@link DownloadUpdateMessage}). */
	downloadUpdate: 'updates:download',
	/** Main to preload: the release download's progress ({@link UpdateProgressMessage}). */
	updateProgress: 'updates:progress',
	/** Preload to main: restart into the downloaded release ({@link InstallUpdateMessage}). */
	installUpdate: 'updates:install',
	/** Preload to main: the page's background colour ({@link WindowBackgroundMessage}). */
	windowBackground: 'window:background'
} as const;

/** Validates a message's `version` against {@link BRIDGE_VERSION}, naming both on a mismatch. */
export const bridgeVersionSchema = v.literal(
	BRIDGE_VERSION,
	(issue) =>
		`bridge version ${issue.received} is not the supported version ${String(BRIDGE_VERSION)}`
);

/**
 * The shape of the bridge the preload exposes, as the app validates it: its version and its
 * functions. Functions crossing `contextBridge` arrive as proxies, so only their kind is checked;
 * what they hand back is validated where it arrives.
 */
export const desktopBridgeSchema = v.object({
	version: bridgeVersionSchema,
	listenToDeepLinks: v.function(),
	clearTrailerData: v.function(),
	chooseDownloadTarget: v.function(),
	openDownloadFile: v.function(),
	writeDownloadFile: v.function(),
	finishDownloadFile: v.function(),
	discardDownloadFile: v.function(),
	checkDownloadFile: v.function(),
	backups: v.function(),
	listenToAppClosing: v.function(),
	checkForUpdate: v.function(),
	downloadUpdate: v.function(),
	listenToUpdateProgress: v.function(),
	installUpdate: v.function(),
	setWindowBackground: v.function()
});

/** An operation on the backup folder, as the app asks it: a {@link BackupMessage} without its version. */
export type BackupOperation = DistributiveOmit<BackupMessage, 'version'>;

type DistributiveOmit<Type, Key extends PropertyKey> = Type extends unknown
	? Omit<Type, Key>
	: never;

/** The bridge as the preload defines it. */
export interface DesktopBridge {
	/** {@link BRIDGE_VERSION}, so the app can refuse a bridge it doesn't speak. */
	readonly version: typeof BRIDGE_VERSION;
	/**
	 * Calls `listener` with each deep link the shell receives, including the one that launched
	 * the app. A link that arrives while nothing listens waits for the next listener (only the
	 * newest one is kept). Returns the function that stops listening.
	 */
	readonly listenToDeepLinks: (listener: (link: DeepLink) => void) => () => void;
	/**
	 * Asks the shell to clear the cookies and storage YouTube's player left
	 * ({@link ClearTrailerDataMessage}). Settles once the shell is done; never rejects, since the
	 * page has nothing to do about a failure (the shell logs it, and clears again later).
	 */
	readonly clearTrailerData: () => Promise<void>;
	/**
	 * Asks the user where to save a download named `baseName` ({@link ChooseDownloadTargetMessage}),
	 * with the system's save dialog. Each download function answers a `DownloadAnswer`
	 * (`downloads.ts`), which the app validates; none rejects.
	 */
	readonly chooseDownloadTarget: (baseName: string) => Promise<unknown>;
	/** Gets the file of `target` ready ({@link OpenDownloadFileMessage}). */
	readonly openDownloadFile: (target: string, extension: VideoExtension) => Promise<unknown>;
	/** Writes `bytes` at `offset` of the file of `target` ({@link WriteDownloadFileMessage}). */
	readonly writeDownloadFile: (
		target: string,
		offset: number,
		bytes: Uint8Array<ArrayBuffer>
	) => Promise<unknown>;
	/** Names the whole file of `target`, with its subtitles ({@link FinishDownloadFileMessage}). */
	readonly finishDownloadFile: (
		target: string,
		subtitles: DownloadSubtitles | undefined
	) => Promise<unknown>;
	/** Deletes the partial file of `target` ({@link DiscardDownloadFileMessage}). */
	readonly discardDownloadFile: (target: string) => Promise<unknown>;
	/**
	 * Asks whether the finished file of `target` is still there ({@link CheckDownloadFileMessage}),
	 * answering a `DownloadCheckAnswer`; never rejects.
	 */
	readonly checkDownloadFile: (target: string) => Promise<unknown>;
	/**
	 * Asks the shell to do `operation` on the backup folder. Settles with the main process's
	 * answer, a `BackupReply` the app validates; never rejects (a failed call answers `failed`).
	 */
	readonly backups: (operation: BackupOperation) => Promise<unknown>;
	/**
	 * Calls `listener` when the app is about to close; the window closes once the promise it
	 * returns settles (or after the shell's own limit). Returns the function that stops listening.
	 */
	readonly listenToAppClosing: (listener: () => Promise<void>) => () => void;
	/**
	 * Asks the shell whether a newer release exists. Resolves with the shell's reply, which the app
	 * validates (`updateCheckReplySchema`); never rejects.
	 */
	readonly checkForUpdate: () => Promise<unknown>;
	/**
	 * Asks the shell to download the release its last check found. Resolves with the shell's reply
	 * (`updateDownloadReplySchema`) once it is downloaded and verified, or failed; never rejects.
	 */
	readonly downloadUpdate: () => Promise<unknown>;
	/**
	 * Calls `listener` with the share of the download done so far (0 to 1), validated. Returns the
	 * function that stops listening.
	 */
	readonly listenToUpdateProgress: (listener: (fraction: number) => void) => () => void;
	/** Quits the app, installs the downloaded release and starts it ("Restart now"). */
	readonly installUpdate: () => void;
	/**
	 * Paints the window's background in `colour` (`#rrggbb`), the page background in effect, so
	 * the window matches the page while it resizes.
	 */
	readonly setWindowBackground: (colour: string) => void;
}
