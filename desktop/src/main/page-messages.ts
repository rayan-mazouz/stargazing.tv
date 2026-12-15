/**
 * The IPC messages the page sends the main process, received and checked here: each must come
 * from the main frame of our window, showing our page, and match its schema. Anything else is
 * dropped and logged. The page says it is ready for deep links, and that it is ready to close;
 * and, waiting for the answer, asks to clear the trailer player's data, to write its downloads
 * (and whether a finished one's file is still there) and for operations on the backup folder (a
 * refused download or backup message is answered as failed). It asks to check for an update and to download it (each answered with its outcome,
 * the download's progress sent as it goes), and to restart into the downloaded update. It says
 * which background colour the window should paint, as the page's theme changes.
 * @module
 */

import {
	backupMessageSchema,
	readyToCloseMessageSchema,
	type BackupMessage,
	type BackupReply
} from '@stargazing/bridge/backups';
import { deepLinksReadyMessageSchema } from '@stargazing/bridge/deep-link';
import {
	checkDownloadFileMessageSchema,
	chooseDownloadTargetMessageSchema,
	discardDownloadFileMessageSchema,
	finishDownloadFileMessageSchema,
	openDownloadFileMessageSchema,
	writeDownloadFileMessageSchema,
	type CheckDownloadFileMessage,
	type ChooseDownloadTargetMessage,
	type DiscardDownloadFileMessage,
	type DownloadAnswer,
	type DownloadCheckAnswer,
	type FinishDownloadFileMessage,
	type OpenDownloadFileMessage,
	type WriteDownloadFileMessage
} from '@stargazing/bridge/downloads';
import { clearTrailerDataMessageSchema } from '@stargazing/bridge/trailers';
import {
	checkForUpdateMessageSchema,
	downloadUpdateMessageSchema,
	installUpdateMessageSchema,
	type UpdateCheckReply,
	type UpdateDownloadReply,
	type UpdateProgressMessage
} from '@stargazing/bridge/updates';
import { windowBackgroundMessageSchema } from '@stargazing/bridge/window-background';
import type { IpcMain, IpcMainEvent, IpcMainInvokeEvent, WebContents } from 'electron';
import * as v from 'valibot';
import { BRIDGE_VERSION, CHANNELS } from '@stargazing/bridge/contract';
import { logWarning } from './log.ts';
import { isPageUrl } from './page-origin.ts';

/** What identifies a message's sender, as the checks need it. */
export interface MessageSender {
	/** The id of the web contents that sent it. */
	readonly contentsId: number;
	/** Whether it came from the top frame (not a frame inside the page). */
	readonly isTopFrame: boolean;
	/** The URL of the frame that sent it, if the frame still exists. */
	readonly frameUrl: string | undefined;
}

/** Whether `sender` is the main frame of the web contents `contentsId`, showing our page. */
export function isTrustedSender(
	sender: MessageSender,
	contentsId: number,
	pageOrigin: string
): boolean {
	return (
		sender.contentsId === contentsId &&
		sender.isTopFrame &&
		sender.frameUrl !== undefined &&
		isPageUrl(sender.frameUrl, pageOrigin)
	);
}

/** The sender of `event`, as {@link isTrustedSender} checks it. */
function senderOf(event: IpcMainEvent | IpcMainInvokeEvent): MessageSender {
	const frame = event.senderFrame;
	return {
		contentsId: event.sender.id,
		isTopFrame: frame !== null && frame.parent === null,
		frameUrl: frame?.url
	};
}

/** What the page's messages trigger. */
export interface PageMessageHandlers {
	/** The page is ready to receive deep links. */
	readonly deepLinksReady: () => void;
	/** Clear the trailer player's data; the page waits until it settles. Never rejects. */
	readonly clearTrailerData: () => Promise<void>;
	/** Each download message, answered (`download-files.ts`). Never rejects. */
	readonly chooseDownloadTarget: (message: ChooseDownloadTargetMessage) => Promise<DownloadAnswer>;
	readonly openDownloadFile: (message: OpenDownloadFileMessage) => Promise<DownloadAnswer>;
	readonly writeDownloadFile: (message: WriteDownloadFileMessage) => Promise<DownloadAnswer>;
	readonly finishDownloadFile: (message: FinishDownloadFileMessage) => Promise<DownloadAnswer>;
	readonly discardDownloadFile: (message: DiscardDownloadFileMessage) => Promise<DownloadAnswer>;
	readonly checkDownloadFile: (message: CheckDownloadFileMessage) => Promise<DownloadCheckAnswer>;
	/** An operation on the backup folder; the page waits for its answer. Never rejects. */
	readonly backups: (message: BackupMessage) => Promise<BackupReply<unknown>>;
	/** The page is done with what it had to do before the window closes. */
	readonly readyToClose: () => void;
	/** Check for a newer release. Never rejects. */
	readonly checkForUpdate: () => Promise<UpdateCheckReply['result']>;
	/** Download the release the last check found, reporting progress (0 to 1). Never rejects. */
	readonly downloadUpdate: (
		onProgress: (fraction: number) => void
	) => Promise<UpdateDownloadReply['result']>;
	/** Restart into the downloaded release. */
	readonly installUpdate: () => void;
	/** Paint the window's background in `colour` (`#rrggbb`), the page's background. */
	readonly windowBackground: (colour: string) => void;
}

/** The answer to a download message that was refused. */
const REFUSED_DOWNLOAD: DownloadAnswer = {
	type: 'downloadFailed',
	version: BRIDGE_VERSION,
	error: 'failed'
};

/** The answer to a refused backup message: the page never waits forever. */
const REFUSED_BACKUP: BackupReply<never> = { ok: false, error: { kind: 'failed' } };

/** Where a message must come from: the main frame of the web contents `contentsId`, showing `pageOrigin`. */
interface ExpectedSender {
	readonly contentsId: number;
	readonly pageOrigin: string;
}

/**
 * The message `event` brought on `channel`, when it comes from `expected` and `schema` accepts
 * it; `undefined` (and why, logged) otherwise.
 */
function accepted<Message>(
	channel: string,
	schema: v.GenericSchema<unknown, Message>,
	expected: ExpectedSender,
	event: IpcMainEvent | IpcMainInvokeEvent,
	message: unknown
): Message | undefined {
	if (!isTrustedSender(senderOf(event), expected.contentsId, expected.pageOrigin)) {
		logWarning(`dropped a message on ${channel} from an unknown sender`);
		return undefined;
	}
	const result = v.safeParse(schema, message);
	if (!result.success) {
		logWarning(`dropped an invalid message on ${channel}: ${result.issues[0].message}`);
		return undefined;
	}
	return result.output;
}

/**
 * Receives the page's messages from `contents` (our window's), checks them and calls the
 * matching handler. Returns the function that stops receiving them.
 */
export function receivePageMessages(
	ipc: IpcMain,
	contents: WebContents,
	pageOrigin: string,
	handlers: PageMessageHandlers
): () => void {
	const expected: ExpectedSender = { contentsId: contents.id, pageOrigin };
	const onDeepLinksReady = (event: IpcMainEvent, message: unknown): void => {
		const ready = accepted(
			CHANNELS.deepLinksReady,
			deepLinksReadyMessageSchema,
			expected,
			event,
			message
		);
		if (ready !== undefined) handlers.deepLinksReady();
	};
	const onInstallUpdate = (event: IpcMainEvent, message: unknown): void => {
		const install = accepted(
			CHANNELS.installUpdate,
			installUpdateMessageSchema,
			expected,
			event,
			message
		);
		if (install !== undefined) handlers.installUpdate();
	};
	const onWindowBackground = (event: IpcMainEvent, message: unknown): void => {
		const background = accepted(
			CHANNELS.windowBackground,
			windowBackgroundMessageSchema,
			expected,
			event,
			message
		);
		if (background !== undefined) handlers.windowBackground(background.colour);
	};
	ipc.on(CHANNELS.deepLinksReady, onDeepLinksReady);
	ipc.on(CHANNELS.installUpdate, onInstallUpdate);
	ipc.on(CHANNELS.windowBackground, onWindowBackground);
	const onReadyToClose = (event: IpcMainEvent, message: unknown): void => {
		const ready = accepted(
			CHANNELS.readyToClose,
			readyToCloseMessageSchema,
			expected,
			event,
			message
		);
		if (ready !== undefined) handlers.readyToClose();
	};
	ipc.on(CHANNELS.readyToClose, onReadyToClose);
	ipc.handle(CHANNELS.backups, async (event, message: unknown) => {
		if (!isTrustedSender(senderOf(event), expected.contentsId, expected.pageOrigin)) {
			logWarning(`dropped a message on ${CHANNELS.backups} from an unknown sender`);
			return REFUSED_BACKUP;
		}
		// Not logged with its issue, which could quote the library a backup holds.
		const parsed = v.safeParse(backupMessageSchema, message);
		if (!parsed.success) {
			logWarning(`dropped an invalid message on ${CHANNELS.backups}`);
			return REFUSED_BACKUP;
		}
		return handlers.backups(parsed.output);
	});
	// A refused message is answered too (with nothing), so the page never waits forever.
	ipc.handle(CHANNELS.clearTrailerData, async (event, message: unknown) => {
		const clear = accepted(
			CHANNELS.clearTrailerData,
			clearTrailerDataMessageSchema,
			expected,
			event,
			message
		);
		if (clear !== undefined) await handlers.clearTrailerData();
	});
	/** Answers the download messages on `channel` with `handler`, a refused one as failed. */
	function handleDownloads<Message, Answer extends DownloadAnswer | DownloadCheckAnswer>(
		channel: string,
		schema: v.GenericSchema<unknown, Message>,
		handler: (message: Message) => Promise<Answer>
	): void {
		ipc.handle(channel, (event, message: unknown) => {
			const valid = accepted(channel, schema, expected, event, message);
			return valid === undefined ? Promise.resolve(REFUSED_DOWNLOAD) : handler(valid);
		});
	}
	handleDownloads(
		CHANNELS.chooseDownloadTarget,
		chooseDownloadTargetMessageSchema,
		handlers.chooseDownloadTarget
	);
	handleDownloads(
		CHANNELS.openDownloadFile,
		openDownloadFileMessageSchema,
		handlers.openDownloadFile
	);
	handleDownloads(
		CHANNELS.writeDownloadFile,
		writeDownloadFileMessageSchema,
		handlers.writeDownloadFile
	);
	handleDownloads(
		CHANNELS.finishDownloadFile,
		finishDownloadFileMessageSchema,
		handlers.finishDownloadFile
	);
	handleDownloads(
		CHANNELS.discardDownloadFile,
		discardDownloadFileMessageSchema,
		handlers.discardDownloadFile
	);
	handleDownloads(
		CHANNELS.checkDownloadFile,
		checkDownloadFileMessageSchema,
		handlers.checkDownloadFile
	);
	ipc.handle(
		CHANNELS.checkForUpdate,
		async (event, message: unknown): Promise<UpdateCheckReply> => {
			const result =
				accepted(CHANNELS.checkForUpdate, checkForUpdateMessageSchema, expected, event, message) !==
				undefined
					? await handlers.checkForUpdate()
					: ({ kind: 'failed', error: 'unavailable' } as const);
			return { type: 'updateCheckResult', version: BRIDGE_VERSION, result };
		}
	);
	ipc.handle(
		CHANNELS.downloadUpdate,
		async (event, message: unknown): Promise<UpdateDownloadReply> => {
			const result =
				accepted(CHANNELS.downloadUpdate, downloadUpdateMessageSchema, expected, event, message) !==
				undefined
					? await handlers.downloadUpdate((fraction) => {
							const progress: UpdateProgressMessage = {
								type: 'updateProgress',
								version: BRIDGE_VERSION,
								fraction
							};
							if (!contents.isDestroyed()) contents.send(CHANNELS.updateProgress, progress);
						})
					: ({ kind: 'failed', error: 'unavailable' } as const);
			return { type: 'updateDownloadResult', version: BRIDGE_VERSION, result };
		}
	);
	return () => {
		ipc.off(CHANNELS.deepLinksReady, onDeepLinksReady);
		ipc.off(CHANNELS.readyToClose, onReadyToClose);
		ipc.off(CHANNELS.installUpdate, onInstallUpdate);
		ipc.off(CHANNELS.windowBackground, onWindowBackground);
		for (const channel of [
			CHANNELS.clearTrailerData,
			CHANNELS.backups,
			CHANNELS.chooseDownloadTarget,
			CHANNELS.openDownloadFile,
			CHANNELS.writeDownloadFile,
			CHANNELS.finishDownloadFile,
			CHANNELS.discardDownloadFile,
			CHANNELS.checkDownloadFile,
			CHANNELS.checkForUpdate,
			CHANNELS.downloadUpdate
		]) {
			ipc.removeHandler(channel);
		}
	};
}
