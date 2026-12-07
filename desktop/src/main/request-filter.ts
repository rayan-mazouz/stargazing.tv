/**
 * Cancels the requests to the page's origin (the `app` scheme, or Vite's dev server during
 * `just dev`) that must never reach the app's files or the stream proxy:
 *
 * - **Other sites' frames.** A frame inside the page (the trailer player, on YouTube's origin)
 *   may otherwise request `app://stargazing/…` URLs, the stream proxy included, even though it
 *   can't read the answers. Requests the network stack attributes to a frame of another origin
 *   are cancelled. Requests from workers carry no frame and pass: the app's own workers need the
 *   proxy, and a worker another site's frame started would still get only opaque answers.
 * - **The stream proxy as a document.** A proxied file shown as a page or a frame would run on
 *   the app's origin, so the proxy serves only subresources: a navigation to it is cancelled.
 * @module
 */

import type { Session } from 'electron';
import { STREAM_PROXY_PATH } from './stream-proxy.ts';

/** What the filter needs to know about a request. */
export interface AppRequest {
	/** The request's URL, on the page's origin. */
	readonly url: string;
	/** The kind of resource (`mainFrame` and `subFrame` for documents). */
	readonly resourceType: string;
	/** The origin of the frame that made the request, when the network stack knows it. */
	readonly frameOrigin: string | undefined;
}

/** The resource types of documents, as Electron names them. */
const DOCUMENT_TYPES: ReadonlySet<string> = new Set(['mainFrame', 'subFrame']);

/** Whether `request`, to the page's origin `pageOrigin`, is cancelled. */
export function isRefusedAppRequest(request: AppRequest, pageOrigin: string): boolean {
	if (DOCUMENT_TYPES.has(request.resourceType) && URL.canParse(request.url)) {
		if (new URL(request.url).pathname === STREAM_PROXY_PATH) return true;
	}
	if (request.resourceType === 'mainFrame') return false;
	return request.frameOrigin !== undefined && request.frameOrigin !== pageOrigin;
}

/** Applies the filter to every request of `session` to the page's origin `pageOrigin`. */
export function filterAppRequests(session: Session, pageOrigin: string): void {
	session.webRequest.onBeforeRequest({ urls: [`${pageOrigin}/*`] }, (details, callback) => {
		const request = {
			url: details.url,
			resourceType: details.resourceType,
			frameOrigin: details.frame?.origin
		};
		callback({ cancel: isRefusedAppRequest(request, pageOrigin) });
	});
}
