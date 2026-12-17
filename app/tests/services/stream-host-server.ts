/**
 * The fake stream host as a real HTTPS server on the loopback interface, for the desktop suite,
 * whose shell fetches stream hosts itself (its stream proxy). Its certificate, made for the test
 * by `openssl`, names every host name of `stream-host.ts`; the test maps those names to this
 * machine (Chromium's `--host-resolver-rules`) and trusts the certificate for them only.
 * MegaPlay's pages, KissKH's API and Moviez's are asked on the default port, which the server
 * can't listen on: a tunnel beside it (an HTTP `CONNECT` proxy) leads there, and the test makes it
 * the stream proxy's session's proxy for every host but the stream hosts (`serviceProxyRules`). Chromium's
 * `--host-rules`, which would map the port, isn't applied to Electron's requests.
 * @module
 */

import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import {
	createServer as createHttpServer,
	type IncomingMessage,
	type Server as HttpServer
} from 'node:http';
import { createServer, type Server } from 'node:https';
import { connect } from 'node:net';
import type { Duplex } from 'node:stream';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { createStreamHost, type StreamHostName } from './stream-host.ts';

/** The fake host's names. */
export const STREAM_HOST_NAMES: readonly StreamHostName[] = [
	'media.stream.test',
	'failing.stream.test'
];

/**
 * The services the stream proxy asks, which the server answers too: MegaPlay's, KissKH's, Moviez's,
 * miaw.tv's.
 */
export const SERVICE_HOST_NAMES: readonly string[] = [
	'megaplay.buzz',
	'kisskh.co',
	'api.moviez.ac',
	'miaw.tv'
];

/** What the server received: the host it was asked as, the path and the headers that matter. */
export interface ReceivedRequest {
	readonly host: string | undefined;
	readonly path: string | undefined;
	readonly origin: string | undefined;
	readonly referer: string | undefined;
	readonly cookie: string | undefined;
}

/** A running fake stream host. */
export interface StreamHostServer {
	/** The port it listens on, on 127.0.0.1. */
	readonly port: number;
	/** Every request it received, in order. */
	readonly requests: readonly ReceivedRequest[];
	/** The origin of each of its names. */
	readonly origin: (host: StreamHostName) => string;
	/**
	 * The proxy rules (Electron's `setProxy`) sending HTTPS through the tunnel to the server: with
	 * the stream hosts bypassing it, the services' requests alone (`SERVICE_HOST_NAMES`).
	 */
	readonly serviceProxyRules: string;
	/** Stops it. */
	readonly close: () => Promise<void>;
}

/** The port `server` listens on. */
function portOf(server: Server | HttpServer): number {
	const address = server.address();
	if (address === null || typeof address === 'string') throw new Error('not listening');
	return address.port;
}

/**
 * An HTTP `CONNECT` proxy that tunnels every connection to the server on `port`, whichever host
 * it was asked for: the TLS session inside, under MegaPlay's name, ends at the server.
 */
function startTunnel(port: number): HttpServer {
	const tunnel = createHttpServer();
	tunnel.on('connect', (_request: IncomingMessage, client: Duplex, head: Buffer) => {
		const upstream = connect(port, '127.0.0.1', () => {
			client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
			upstream.write(head);
			upstream.pipe(client);
			client.pipe(upstream);
		});
		upstream.on('error', () => client.destroy());
		client.on('error', () => upstream.destroy());
	});
	return tunnel;
}

/** Makes a certificate for every name of the host in `folder`; returns its key and certificate. */
async function makeCertificate(folder: string): Promise<{ key: Buffer; cert: Buffer }> {
	const key = join(folder, 'stream-host-key.pem');
	const certificate = join(folder, 'stream-host-certificate.pem');
	await promisify(execFile)('openssl', [
		'req',
		'-x509',
		'-newkey',
		'ec',
		'-pkeyopt',
		'ec_paramgen_curve:prime256v1',
		'-nodes',
		'-days',
		'1',
		'-subj',
		'/CN=stream.test',
		'-addext',
		`subjectAltName=${[...STREAM_HOST_NAMES, ...SERVICE_HOST_NAMES].map((name) => `DNS:${name}`).join(',')}`,
		'-keyout',
		key,
		'-out',
		certificate
	]);
	return { key: readFileSync(key), cert: readFileSync(certificate) };
}

/** Starts the fake stream host, its certificate kept in `folder`. */
export async function startStreamHostServer(folder: string): Promise<StreamHostServer> {
	const host = createStreamHost();
	const requests: ReceivedRequest[] = [];
	const server: Server = createServer(await makeCertificate(folder), (request, response) => {
		requests.push({
			host: request.headers.host,
			path: request.url,
			origin: request.headers.origin,
			referer: request.headers.referer,
			cookie: request.headers.cookie
		});
		const url = new URL(request.url ?? '/', `https://${request.headers.host ?? 'invalid'}`);
		const answer = host(url, {
			origin: request.headers.origin,
			referer: request.headers.referer,
			range: request.headers.range
		});
		response.writeHead(answer.status, answer.headers);
		response.end(answer.body);
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const port = portOf(server);
	const tunnel = startTunnel(port);
	await new Promise<void>((resolve) => tunnel.listen(0, '127.0.0.1', resolve));
	return {
		port,
		requests,
		origin: (name) => `https://${name}:${String(port)}`,
		serviceProxyRules: `https=127.0.0.1:${String(portOf(tunnel))}`,
		close: async () => {
			await new Promise<void>((resolve) => {
				tunnel.closeAllConnections();
				tunnel.close(() => {
					resolve();
				});
			});
			await new Promise<void>((resolve) => {
				server.closeAllConnections();
				server.close(() => {
					resolve();
				});
			});
		}
	};
}
