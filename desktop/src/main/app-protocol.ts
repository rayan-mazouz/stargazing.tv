/**
 * The handler of the `app` scheme: serves the bundled app's files at `app://stargazing/`, with
 * `index.html` for every route of the single-page app, and routes `/stream` to the stream proxy.
 * Every response carries the app's content security policy and `nosniff`. Files are read with
 * `fs`, which reads inside the packaged ASAR archive as Electron provides it.
 * @module
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { APP_HOST } from './page-origin.ts';
import { appFilePath, contentTypeOf, isAppRoute } from './static-files.ts';
import { STREAM_PROXY_PATH, proxyStream, type StreamFetch } from './stream-proxy.ts';

/** What the handler needs: the app's folder, the policy header, and the proxy's fetch. */
export interface AppProtocolOptions {
	/** The folder holding the app's build (`index.html` at its root). */
	readonly root: string;
	/** The `Content-Security-Policy` header sent with every response. */
	readonly policy: string;
	/** Fetches files from stream hosts, for the proxy. */
	readonly fetchStream: StreamFetch;
}

/** The handler `protocol.handle` takes. */
export type AppProtocolHandler = (request: Request) => Promise<Response>;

/** Whether `error` is a file system error meaning "no such file here". */
function isMissingFile(error: unknown): boolean {
	if (!(error instanceof Error) || !('code' in error)) return false;
	return error.code === 'ENOENT' || error.code === 'ENOTDIR' || error.code === 'EISDIR';
}

/** The content of `file`, or `undefined` when there is no such file. */
async function readAppFile(file: string): Promise<Uint8Array<ArrayBuffer> | undefined> {
	try {
		return await readFile(file);
	} catch (error) {
		if (isMissingFile(error)) return undefined;
		throw error;
	}
}

/** Creates the handler of the `app` scheme. */
export function createAppProtocolHandler(options: AppProtocolOptions): AppProtocolHandler {
	const securityHeaders = {
		'content-security-policy': options.policy,
		'x-content-type-options': 'nosniff'
	};

	/** A response with the security headers, plus `headers`. */
	function respond(
		body: Uint8Array<ArrayBuffer> | null,
		status: number,
		headers: Record<string, string> = {}
	): Response {
		return new Response(body, { status, headers: { ...securityHeaders, ...headers } });
	}

	/** Serves the file `pathname` names, or `index.html` for a route of the app. */
	async function serveFile(request: Request, pathname: string): Promise<Response> {
		if (request.method !== 'GET' && request.method !== 'HEAD') return respond(null, 405);
		const path = appFilePath(options.root, pathname);
		if (path === undefined) return respond(null, 404);
		let file = path;
		let content = await readAppFile(file);
		if (content === undefined && isAppRoute(pathname)) {
			file = join(options.root, 'index.html');
			content = await readAppFile(file);
		}
		if (content === undefined) return respond(null, 404);
		const headers = { 'content-type': contentTypeOf(file) };
		return respond(request.method === 'HEAD' ? null : content, 200, headers);
	}

	return async (request) => {
		const url = new URL(request.url);
		if (url.host !== APP_HOST) return respond(null, 404);
		if (url.pathname === STREAM_PROXY_PATH) {
			const response = await proxyStream(request, options.fetchStream);
			for (const [name, value] of Object.entries(securityHeaders))
				response.headers.set(name, value);
			return response;
		}
		try {
			return await serveFile(request, url.pathname);
		} catch {
			return respond(null, 500);
		}
	};
}
