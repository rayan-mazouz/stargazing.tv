/**
 * The preload script: exposes the typed bridge (`@stargazing/bridge/contract`) to the app as
 * `window.stargazingDesktop`, through `contextBridge`, and nothing else. It runs sandboxed, so it
 * can only use Electron's `contextBridge` and `ipcRenderer`.
 *
 * It tells the main process the page is ready for deep links as soon as it loads, validates each
 * link that arrives, and keeps the newest one until the app listens (the app subscribes after it
 * starts, which may be after the link that launched it arrived). It tells the main process when
 * the trailer dialog closes.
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
import type { TrailerClosedMessage } from '@stargazing/bridge/trailers';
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
	trailerClosed() {
		const message: TrailerClosedMessage = { type: 'trailerClosed', version: BRIDGE_VERSION };
		ipcRenderer.send(CHANNELS.trailerClosed, message);
	}
};

contextBridge.exposeInMainWorld(BRIDGE_GLOBAL_NAME, bridge);

const ready: DeepLinksReadyMessage = { type: 'deepLinksReady', version: BRIDGE_VERSION };
ipcRenderer.send(CHANNELS.deepLinksReady, ready);
