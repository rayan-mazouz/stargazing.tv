/**
 * The preload script: exposes the typed bridge (`@stargazing/bridge/contract`) to the app as
 * `window.stargazingDesktop`, through `contextBridge`, and nothing else. It runs sandboxed, so it
 * can only use Electron's `contextBridge` and `ipcRenderer`.
 *
 * It tells the main process the page is ready for deep links as soon as it loads, validates each
 * link that arrives, and keeps the newest one until the app listens (the app subscribes after it
 * starts, which may be after the link that launched it arrived). It asks the main process to
 * clear the trailer player's data, and waits for it. It relays the download messages, answering
 * each with the main process's answer once validated (a failure otherwise).
 * @module
 */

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
	type ChooseDownloadTargetMessage,
	type DiscardDownloadFileMessage,
	type DownloadAnswer,
	type FinishDownloadFileMessage,
	type OpenDownloadFileMessage,
	type WriteDownloadFileMessage
} from '@stargazing/bridge/downloads';
import type { ClearTrailerDataMessage } from '@stargazing/bridge/trailers';
import { contextBridge, ipcRenderer } from 'electron';
import * as v from 'valibot';

const listeners = new Set<(link: DeepLink) => void>();
let pendingLink: DeepLink | undefined;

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

const FAILED: DownloadAnswer = { type: 'downloadFailed', version: BRIDGE_VERSION, error: 'failed' };

/** Sends a download message on `channel` and resolves with the main process's valid answer. */
async function askMain(channel: string, message: unknown): Promise<DownloadAnswer> {
	try {
		const answer = v.safeParse(downloadAnswerSchema, await ipcRenderer.invoke(channel, message));
		return answer.success ? answer.output : FAILED;
	} catch {
		return FAILED;
	}
}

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
		return askMain(CHANNELS.chooseDownloadTarget, message);
	},
	openDownloadFile(target, extension) {
		const message: OpenDownloadFileMessage = {
			type: 'openDownloadFile',
			version: BRIDGE_VERSION,
			target,
			extension
		};
		return askMain(CHANNELS.openDownloadFile, message);
	},
	writeDownloadFile(target, offset, bytes) {
		const message: WriteDownloadFileMessage = {
			type: 'writeDownloadFile',
			version: BRIDGE_VERSION,
			target,
			offset,
			bytes
		};
		return askMain(CHANNELS.writeDownloadFile, message);
	},
	finishDownloadFile(target, subtitles) {
		const message: FinishDownloadFileMessage = {
			type: 'finishDownloadFile',
			version: BRIDGE_VERSION,
			target,
			...(subtitles === undefined ? {} : { subtitles })
		};
		return askMain(CHANNELS.finishDownloadFile, message);
	},
	discardDownloadFile(target) {
		const message: DiscardDownloadFileMessage = {
			type: 'discardDownloadFile',
			version: BRIDGE_VERSION,
			target
		};
		return askMain(CHANNELS.discardDownloadFile, message);
	}
};

contextBridge.exposeInMainWorld(BRIDGE_GLOBAL_NAME, bridge);

const ready: DeepLinksReadyMessage = { type: 'deepLinksReady', version: BRIDGE_VERSION };
ipcRenderer.send(CHANNELS.deepLinksReady, ready);
