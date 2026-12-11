/**
 * A proxy on the loopback interface that refuses everything and remembers what it was asked:
 * the packaged app's smoke test sends all the app's traffic through it (`--proxy-server`), so
 * nothing reaches a live service, and the hosts the app tried to reach tell what it did (the
 * home page asks TMDB for its rows).
 * @module
 */

import { createServer, type Server } from 'node:http';

/** A running proxy. */
export interface RefusingProxy {
	/** Its address, as `--proxy-server` takes it. */
	readonly address: string;
	/** Each host the app asked for, with its port (`api.themoviedb.org:443`), in order. */
	readonly requestedHosts: readonly string[];
	/** Stops it. */
	readonly close: () => Promise<void>;
}

/** Starts a proxy that refuses every tunnel (`CONNECT`, for HTTPS) and every request. */
export async function startRefusingProxy(): Promise<RefusingProxy> {
	const requestedHosts: string[] = [];
	const server: Server = createServer((request, response) => {
		requestedHosts.push(request.headers.host ?? '');
		response.writeHead(403).end();
	});
	server.on('connect', (request, socket) => {
		requestedHosts.push(request.url ?? '');
		// Chromium drops refused tunnels as it likes, which resets the socket under it; the reset
		// is the refusal working, not a failure of the test.
		socket.on('error', () => undefined);
		socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n');
	});
	// A connection that breaks before a request arrives reaches the server itself the same way.
	server.on('clientError', (_error, socket) => {
		socket.destroy();
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const address = server.address();
	if (address === null || typeof address === 'string')
		throw new Error('the proxy is not listening');
	return {
		address: `http://127.0.0.1:${String(address.port)}`,
		requestedHosts,
		close: () =>
			new Promise<void>((resolve) => {
				server.closeAllConnections();
				server.close(() => {
					resolve();
				});
			})
	};
}
