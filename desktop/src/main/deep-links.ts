/**
 * Deep links: `stargazing://together/{code}`, the link the website's invite page opens to join a
 * room. A link reaches the main process in the launch arguments (Windows and Linux, including a
 * second launch, which the running instance receives) or through `open-url` (macOS). Each is
 * parsed and validated here, then handed to the page through {@link DeepLinkDelivery}, which
 * holds it until the page is ready to receive it.
 * @module
 */

import type { DeepLink } from '@stargazing/bridge/deep-link';
import { parseRoomCode } from '@stargazing/room-protocol';

/** The scheme of deep links, registered with the operating system. */
export const DEEP_LINK_SCHEME = 'stargazing';

/** The longest deep link considered: a real one is about 40 characters. */
const MAX_DEEP_LINK_LENGTH = 256;

/**
 * The deep link `text` holds, or `undefined` unless it is exactly
 * `stargazing://together/{code}` (an optional trailing slash, the code read by `parseRoomCode`,
 * so in any case, with or without dashes), with no user, port, query or fragment.
 *
 * @example
 * parseDeepLink('stargazing://together/7KQ2-M9XD');
 * // { destination: 'together', code: '7KQ2M9XD' }
 */
export function parseDeepLink(text: string): DeepLink | undefined {
	if (text.length > MAX_DEEP_LINK_LENGTH || !URL.canParse(text)) return undefined;
	const url = new URL(text);
	if (url.protocol !== `${DEEP_LINK_SCHEME}:` || url.host !== 'together') return undefined;
	if (url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '') {
		return undefined;
	}
	const match = /^\/([^/]+)\/?$/.exec(url.pathname);
	if (match?.[1] === undefined) return undefined;
	const code = parseRoomCode(match[1]);
	return code.ok ? { destination: 'together', code: code.value } : undefined;
}

/**
 * The deep link among a launch's arguments: the last argument that is a valid deep link, if any.
 * Every other argument (Chromium's switches, the app's path) is ignored.
 */
export function deepLinkInArguments(launchArguments: readonly string[]): DeepLink | undefined {
	for (const argument of launchArguments.toReversed()) {
		const link = parseDeepLink(argument);
		if (link !== undefined) return link;
	}
	return undefined;
}

/**
 * Hands deep links to the page, holding the newest one until the page says it is ready (a
 * newer invite supersedes an older one). The page is not ready while it loads, or reloads.
 */
export class DeepLinkDelivery {
	#pending: DeepLink | undefined;
	#ready = false;
	readonly #send: (link: DeepLink) => void;

	/** @param send Sends a link to the page; called only while the page is ready. */
	constructor(send: (link: DeepLink) => void) {
		this.#send = send;
	}

	/** Delivers `link` now if the page is ready, or keeps it for when it is. */
	receive(link: DeepLink): void {
		if (this.#ready) this.#send(link);
		else this.#pending = link;
	}

	/** The page is ready: delivers the link kept for it, if any. */
	pageReady(): void {
		this.#ready = true;
		const link = this.#pending;
		this.#pending = undefined;
		if (link !== undefined) this.#send(link);
	}

	/** The page is going away (a reload): links wait for the next one. */
	pageGone(): void {
		this.#ready = false;
	}
}
