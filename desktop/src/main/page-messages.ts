/**
 * The IPC messages the page sends the main process, received and checked here: each must come
 * from the main frame of our window, showing our page, and match its schema. Anything else is
 * dropped and logged. For now the page sends one message: it is ready for deep links.
 * @module
 */

import { CHANNELS } from '@stargazing/bridge/contract';
import { deepLinksReadyMessageSchema } from '@stargazing/bridge/deep-link';
import type { IpcMain, IpcMainEvent, WebContents } from 'electron';
import * as v from 'valibot';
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
function senderOf(event: IpcMainEvent): MessageSender {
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
	const onDeepLinksReady = (event: IpcMainEvent, message: unknown): void => {
		if (!isTrustedSender(senderOf(event), contents.id, pageOrigin)) {
			logWarning(`dropped a message on ${CHANNELS.deepLinksReady} from an unknown sender`);
			return;
		}
		const result = v.safeParse(deepLinksReadyMessageSchema, message);
		if (!result.success) {
			logWarning(
				`dropped an invalid message on ${CHANNELS.deepLinksReady}: ${result.issues[0].message}`
			);
			return;
		}
		handlers.deepLinksReady();
	};
	ipc.on(CHANNELS.deepLinksReady, onDeepLinksReady);
	return () => ipc.off(CHANNELS.deepLinksReady, onDeepLinksReady);
}
