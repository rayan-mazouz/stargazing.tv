/**
 * The IPC messages the page sends the main process, received and checked here: each must come
 * from the main frame of our window, showing our page, and match its schema. Anything else is
 * dropped and logged. The page sends two messages: it is ready for deep links, and the trailer
 * dialog closed.
 * @module
 */

import { CHANNELS } from '@stargazing/bridge/contract';
import { deepLinksReadyMessageSchema } from '@stargazing/bridge/deep-link';
import { trailerClosedMessageSchema } from '@stargazing/bridge/trailers';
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
	/** The trailer dialog closed. */
	readonly trailerClosed: () => void;
}

/** A listener of one channel. */
type ChannelListener = (event: IpcMainEvent, message: unknown) => void;

/**
 * The listener of `channel`: calls `handle` for a message from the main frame of the web
 * contents `contentsId`, showing `pageOrigin`, that `schema` accepts, and drops anything else.
 */
function checkedListener(
	channel: string,
	schema: v.GenericSchema,
	contentsId: number,
	pageOrigin: string,
	handle: () => void
): ChannelListener {
	return (event, message) => {
		if (!isTrustedSender(senderOf(event), contentsId, pageOrigin)) {
			logWarning(`dropped a message on ${channel} from an unknown sender`);
			return;
		}
		const result = v.safeParse(schema, message);
		if (!result.success) {
			logWarning(`dropped an invalid message on ${channel}: ${result.issues[0].message}`);
			return;
		}
		handle();
	};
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
	const listeners: readonly (readonly [string, ChannelListener])[] = [
		[
			CHANNELS.deepLinksReady,
			checkedListener(
				CHANNELS.deepLinksReady,
				deepLinksReadyMessageSchema,
				contents.id,
				pageOrigin,
				handlers.deepLinksReady
			)
		],
		[
			CHANNELS.trailerClosed,
			checkedListener(
				CHANNELS.trailerClosed,
				trailerClosedMessageSchema,
				contents.id,
				pageOrigin,
				handlers.trailerClosed
			)
		]
	];
	for (const [channel, listener] of listeners) ipc.on(channel, listener);
	return () => {
		for (const [channel, listener] of listeners) ipc.off(channel, listener);
	};
}
