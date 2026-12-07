/**
 * The IPC messages the page sends the main process, received and checked here: each must come
 * from the main frame of our window, showing our page, and match its schema. Anything else is
 * dropped and logged. The page sends two messages: it is ready for deep links, and, waiting for
 * the answer, clear the trailer player's data.
 * @module
 */

import { CHANNELS } from '@stargazing/bridge/contract';
import { deepLinksReadyMessageSchema } from '@stargazing/bridge/deep-link';
import { clearTrailerDataMessageSchema } from '@stargazing/bridge/trailers';
import type { IpcMain, IpcMainEvent, IpcMainInvokeEvent, WebContents } from 'electron';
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
}

/** Where a message must come from: the main frame of the web contents `contentsId`, showing `pageOrigin`. */
interface ExpectedSender {
	readonly contentsId: number;
	readonly pageOrigin: string;
}

/**
 * Whether the message `event` brought on `channel` comes from `expected` and `schema` accepts it.
 * Logs why when it doesn't.
 */
function isAccepted(
	channel: string,
	schema: v.GenericSchema,
	expected: ExpectedSender,
	event: IpcMainEvent | IpcMainInvokeEvent,
	message: unknown
): boolean {
	if (!isTrustedSender(senderOf(event), expected.contentsId, expected.pageOrigin)) {
		logWarning(`dropped a message on ${channel} from an unknown sender`);
		return false;
	}
	const result = v.safeParse(schema, message);
	if (!result.success) {
		logWarning(`dropped an invalid message on ${channel}: ${result.issues[0].message}`);
		return false;
	}
	return true;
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
		if (isAccepted(CHANNELS.deepLinksReady, deepLinksReadyMessageSchema, expected, event, message))
			handlers.deepLinksReady();
	};
	ipc.on(CHANNELS.deepLinksReady, onDeepLinksReady);
	// A refused message is answered too (with nothing), so the page never waits forever.
	ipc.handle(CHANNELS.clearTrailerData, async (event, message: unknown) => {
		if (
			isAccepted(CHANNELS.clearTrailerData, clearTrailerDataMessageSchema, expected, event, message)
		)
			await handlers.clearTrailerData();
	});
	return () => {
		ipc.off(CHANNELS.deepLinksReady, onDeepLinksReady);
		ipc.removeHandler(CHANNELS.clearTrailerData);
	};
}
