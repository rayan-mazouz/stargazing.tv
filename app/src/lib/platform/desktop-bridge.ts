/**
 * The desktop shell's bridge, as the app sees it: reads the object the Electron preload exposes
 * (`window.stargazingDesktop`, `@stargazing/bridge`), checks its shape and version, and wraps it
 * so every deep link it hands over, and every answer of its download writer
 * (`desktop-download-files.ts`), is validated again before the app sees it; every answer about
 * the backup folder is validated by `desktop-backup-folder.ts`. Outside the desktop app, or with
 * a bridge of another version, there is none. Pure, so it is tested alone;
 * `desktop-shell.ts` connects it.
 * @module
 */

import {
	BRIDGE_GLOBAL_NAME,
	desktopBridgeSchema,
	type BackupOperation
} from '@stargazing/bridge/contract';
import { deepLinkSchema, type DeepLink } from '@stargazing/bridge/deep-link';
import * as v from 'valibot';
import { desktopDownloadFiles } from './desktop-download-files.ts';
import type { DownloadFiles } from './download-files.ts';

/** What the desktop shell offers the app. */
export interface DesktopShell {
	/**
	 * Calls `listener` with each deep link the shell receives (validated), including the one that
	 * launched the app. Returns the function that stops listening.
	 */
	readonly listenToDeepLinks: (listener: (link: DeepLink) => void) => () => void;
	/** Asks the shell to clear what YouTube's player left. Settles once done; never rejects. */
	readonly clearTrailerData: () => Promise<void>;
	/** Writes downloads where the user chooses. */
	readonly downloadFiles: DownloadFiles;
	/** Asks the shell for an operation on the backup folder: its answer, still to validate. */
	readonly backups: (operation: BackupOperation) => Promise<unknown>;
	/**
	 * Calls `listener` when the app is about to close; the window closes once its promise settles.
	 * Returns the function that stops listening.
	 */
	readonly listenToAppClosing: (listener: () => Promise<void>) => () => void;
}

/** What the bridge's `listenToDeepLinks` hands back: the function that stops listening. */
const unsubscribeSchema = v.function();

/**
 * The desktop shell, if `host` (the page's `globalThis`, or a stand-in in tests) holds a valid
 * desktop bridge of the app's version; `undefined` otherwise.
 */
export function desktopShell(host: object): DesktopShell | undefined {
	const result = v.safeParse(desktopBridgeSchema, Reflect.get(host, BRIDGE_GLOBAL_NAME));
	if (!result.success) return undefined;
	const bridge = result.output;
	return {
		listenToDeepLinks(listener) {
			const stop = v.safeParse(
				unsubscribeSchema,
				bridge.listenToDeepLinks((link: unknown) => {
					const parsed = v.safeParse(deepLinkSchema, link);
					if (parsed.success) listener(parsed.output);
				})
			);
			return () => {
				if (stop.success) stop.output();
			};
		},
		downloadFiles: desktopDownloadFiles(bridge),
		async clearTrailerData() {
			try {
				// A promise of nothing: only that it settled matters.
				await bridge.clearTrailerData();
			} catch {
				// The shell logs its failures, and clears again when the dialog opens or closes next.
			}
		},
		async backups(operation) {
			try {
				const reply: unknown = await bridge.backups(operation);
				return reply;
			} catch {
				return undefined;
			}
		},
		listenToAppClosing(listener) {
			const stop = v.safeParse(unsubscribeSchema, bridge.listenToAppClosing(listener));
			return () => {
				if (stop.success) stop.output();
			};
		}
	};
}
