/**
 * The stream proxy in `just dev`. The page then comes from Vite's dev server (its hot reload needs
 * its own origin), where the `app` scheme and its `/stream` don't exist, so the player couldn't
 * reach any stream host. In development only, the shell intercepts the window's `http:` requests:
 * `/stream` on the dev server's origin goes to the very proxy the `app` scheme serves
 * (`proxyStream`, the same rules and the same session), and every other request goes on to the
 * network untouched. The page asks the same same-origin `/stream?url=…` as in a build, so the
 * content security policy and the app's code don't change. A packaged app never has a dev server
 * origin (`development.ts`), so none of this exists in a release.
 * @module
 */

import { originOf } from './page-origin.ts';
import { STREAM_PROXY_PATH } from './stream-proxy.ts';

/** Answers a request: the stream proxy's handler, or the network's. */
type RequestHandler = (request: Request) => Promise<Response>;

/** What the development handler routes between. */
export interface DevelopmentRoutes {
	/** The dev server's origin, the page's in `just dev`. */
	readonly developmentOrigin: string;
	/** The stream proxy: `proxyStream` with the shell's stream fetch. */
	readonly proxy: RequestHandler;
	/** Sends a request on to the network, unintercepted (`net.fetch`). */
	readonly passThrough: RequestHandler;
}

/** Whether `request` is for the stream proxy on the dev server's origin. */
export function isDevelopmentProxyRequest(request: Request, developmentOrigin: string): boolean {
	if (!URL.canParse(request.url)) return false;
	const url = new URL(request.url);
	return originOf(url) === developmentOrigin && url.pathname === STREAM_PROXY_PATH;
}

/** The handler of the window's `http:` requests in `just dev`. */
export function createDevelopmentRequestHandler(routes: DevelopmentRoutes): RequestHandler {
	return async (request) => {
		if (!isDevelopmentProxyRequest(request, routes.developmentOrigin)) {
			return routes.passThrough(request);
		}
		const response = await routes.proxy(request);
		response.headers.set('x-content-type-options', 'nosniff');
		return response;
	};
}
