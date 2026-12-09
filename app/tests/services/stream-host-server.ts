/**
 * The fake stream host as a real HTTPS server on the loopback interface, for the desktop suite,
 * whose shell fetches stream hosts itself (its stream proxy). Its certificate, made for the test
 * by `openssl`, names every host name of `stream-host.ts`; the test maps those names to this
 * machine (Chromium's `--host-resolver-rules`) and trusts the certificate for them only.
 * @module
 */

import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:https';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { createStreamHost, type StreamHostName } from './stream-host.ts';

/** The fake host's names. */
export const STREAM_HOST_NAMES: readonly StreamHostName[] = [
	'media.stream.test',
	'failing.stream.test'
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
	/** Stops it. */
	readonly close: () => Promise<void>;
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
		`subjectAltName=${STREAM_HOST_NAMES.map((name) => `DNS:${name}`).join(',')}`,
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
	const address = server.address();
	if (address === null || typeof address === 'string') throw new Error('the host is not listening');
	const port = address.port;
	return {
		port,
		requests,
		origin: (name) => `https://${name}:${String(port)}`,
		close: () =>
			new Promise<void>((resolve) => {
				server.closeAllConnections();
				server.close(() => {
					resolve();
				});
			})
	};
}
