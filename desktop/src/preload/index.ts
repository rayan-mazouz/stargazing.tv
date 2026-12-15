/**
 * The preload script: exposes the typed bridge (`@stargazing/bridge/contract`) to the app as
 * `window.stargazingDesktop`, through `contextBridge`, and nothing else. It runs sandboxed, so it
 * can only use Electron's `contextBridge` and `ipcRenderer`.
 *
 * It tells the main process the page is ready for deep links as soon as it loads, validates each
 * link that arrives, and keeps the newest one until the app listens (the app subscribes after it
 * starts, which may be after the link that launched it arrived). It asks the main process to
 * clear the trailer player's data and for operations on the backup folder, and waits for them.
 * It relays the download messages (writing, and checking that a finished file is still there),
 * answering each with the main process's answer once validated (a failure otherwise). It passes the app's update requests on, and the update download's
 * progress back, validated. When the app is closing, it lets the app's listener finish, then
 * tells the main process the page is ready to close.
 * @module
 */

import {
	appClosingMessageSchema,
	type BackupMessage,
	type ReadyToCloseMessage
} from '@stargazing/bridge/backups';
import {
	BRIDGE_GLOBAL_NAME,
	BRIDGE_VERSION,
	CHANNELS,
	type DesktopBridge
} from '@stargazing/bridge/contract';
import {
	deepLinkMessageSchema,
	type DeepLink,
	type DeepLinksReadyMessage
} from '@stargazing/bridge/deep-link';
import {
	downloadAnswerSchema,
	downloadCheckAnswerSchema,
	type CheckDownloadFileMessage,
	type ChooseDownloadTargetMessage,
	type DiscardDownloadFileMessage,
	type FinishDownloadFileMessage,
	type OpenDownloadFileMessage,
	type WriteDownloadFileMessage
} from '@stargazing/bridge/downloads';
import type { ClearTrailerDataMessage } from '@stargazing/bridge/trailers';
import {
	updateProgressMessageSchema,
	type CheckForUpdateMessage,
	type DownloadUpdateMessage,
	type InstallUpdateMessage
} from '@stargazing/bridge/updates';
import type { WindowBackgroundMessage } from '@stargazing/bridge/window-background';
import { contextBridge, ipcRenderer } from 'electron';
import * as v from 'valibot';

const listeners = new Set<(link: DeepLink) => void>();
let pendingLink: DeepLink | undefined;
const closingListeners = new Set<() => Promise<void>>();

ipcRenderer.on(CHANNELS.appClosing, (_event, message: unknown) => {
	if (!v.safeParse(appClosingMessageSchema, message).success) return;
	const ready: ReadyToCloseMessage = { type: 'readyToClose', version: BRIDGE_VERSION };
	// Every listener settles, whether it succeeded or not, before the window closes.
	void Promise.allSettled([...closingListeners].map((listener) => listener())).then(() => {
		ipcRenderer.send(CHANNELS.readyToClose, ready);
	});
});

ipcRenderer.on(CHANNELS.deepLink, (_event, message: unknown) => {
	const result = v.safeParse(deepLinkMessageSchema, message);
	if (!result.success) return;
	const link = result.output.link;
	if (listeners.size === 0) {
		pendingLink = link;
		return;
	}
	for (const listener of listeners) listener(link);
});

const FAILED = { type: 'downloadFailed', version: BRIDGE_VERSION, error: 'failed' } as const;

/**
 * Sends a download message on `channel` and resolves with the main process's answer, valid by
 * `schema`.
 */
async function askMain<Answer>(
	channel: string,
	message: unknown,
	schema: v.GenericSchema<unknown, Answer>
): Promise<Answer | typeof FAILED> {
	try {
		const answer = v.safeParse(schema, await ipcRenderer.invoke(channel, message));
		return answer.success ? answer.output : FAILED;
	} catch {
		return FAILED;
	}
}

const progressListeners = new Set<(fraction: number) => void>();

ipcRenderer.on(CHANNELS.updateProgress, (_event, message: unknown) => {
	const result = v.safeParse(updateProgressMessageSchema, message);
	if (!result.success) return;
	for (const listener of progressListeners) listener(result.output.fraction);
});

const bridge: DesktopBridge = {
	version: BRIDGE_VERSION,
	listenToDeepLinks(listener) {
		listeners.add(listener);
		const link = pendingLink;
		pendingLink = undefined;
		if (link !== undefined) listener(link);
		return () => {
			listeners.delete(listener);
		};
	},
	async clearTrailerData() {
		const message: ClearTrailerDataMessage = { type: 'clearTrailerData', version: BRIDGE_VERSION };
		// The main process answers nothing worth reading; a failure there is logged there.
		await ipcRenderer.invoke(CHANNELS.clearTrailerData, message).catch(() => undefined);
	},
	chooseDownloadTarget(baseName) {
		const message: ChooseDownloadTargetMessage = {
			type: 'chooseDownloadTarget',
			version: BRIDGE_VERSION,
			baseName
		};
		return askMain(CHANNELS.chooseDownloadTarget, message, downloadAnswerSchema);
	},
	openDownloadFile(target, extension) {
		const message: OpenDownloadFileMessage = {
			type: 'openDownloadFile',
			version: BRIDGE_VERSION,
			target,
			extension
		};
		return askMain(CHANNELS.openDownloadFile, message, downloadAnswerSchema);
	},
	writeDownloadFile(target, offset, bytes) {
		const message: WriteDownloadFileMessage = {
			type: 'writeDownloadFile',
			version: BRIDGE_VERSION,
			target,
			offset,
			bytes
		};
		return askMain(CHANNELS.writeDownloadFile, message, downloadAnswerSchema);
	},
	finishDownloadFile(target, subtitles) {
		const message: FinishDownloadFileMessage = {
			type: 'finishDownloadFile',
			version: BRIDGE_VERSION,
			target,
			...(subtitles === undefined ? {} : { subtitles })
		};
		return askMain(CHANNELS.finishDownloadFile, message, downloadAnswerSchema);
	},
	discardDownloadFile(target) {
		const message: DiscardDownloadFileMessage = {
			type: 'discardDownloadFile',
			version: BRIDGE_VERSION,
			target
		};
		return askMain(CHANNELS.discardDownloadFile, message, downloadAnswerSchema);
	},
	checkDownloadFile(target) {
		const message: CheckDownloadFileMessage = {
			type: 'checkDownloadFile',
			version: BRIDGE_VERSION,
			target
		};
		return askMain(CHANNELS.checkDownloadFile, message, downloadCheckAnswerSchema);
	},
	async backups(operation) {
		const message: BackupMessage = { ...operation, version: BRIDGE_VERSION };
		try {
			// The main process's answer, validated by the app.
			const reply: unknown = await ipcRenderer.invoke(CHANNELS.backups, message);
			return reply;
		} catch {
			return { ok: false, error: { kind: 'failed' } };
		}
	},
	listenToAppClosing(listener) {
		closingListeners.add(listener);
		return () => {
			closingListeners.delete(listener);
		};
	},
	async checkForUpdate() {
		const message: CheckForUpdateMessage = { type: 'checkForUpdate', version: BRIDGE_VERSION };
		// The app validates the reply; a rejection reaches it as nothing, which it refuses.
		const reply: unknown = await ipcRenderer
			.invoke(CHANNELS.checkForUpdate, message)
			.catch(() => undefined);
		return reply;
	},
	async downloadUpdate() {
		const message: DownloadUpdateMessage = { type: 'downloadUpdate', version: BRIDGE_VERSION };
		const reply: unknown = await ipcRenderer
			.invoke(CHANNELS.downloadUpdate, message)
			.catch(() => undefined);
		return reply;
	},
	listenToUpdateProgress(listener) {
		progressListeners.add(listener);
		return () => {
			progressListeners.delete(listener);
		};
	},
	installUpdate() {
		const message: InstallUpdateMessage = { type: 'installUpdate', version: BRIDGE_VERSION };
		ipcRenderer.send(CHANNELS.installUpdate, message);
	},
	setWindowBackground(colour) {
		const message: WindowBackgroundMessage = {
			type: 'windowBackground',
			version: BRIDGE_VERSION,
			colour
		};
		ipcRenderer.send(CHANNELS.windowBackground, message);
	}
};

contextBridge.exposeInMainWorld(BRIDGE_GLOBAL_NAME, bridge);

const ready: DeepLinksReadyMessage = { type: 'deepLinksReady', version: BRIDGE_VERSION };
ipcRenderer.send(CHANNELS.deepLinksReady, ready);
