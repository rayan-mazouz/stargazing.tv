/**
 * `just dev`: the app in Electron against Vite's dev server, in the local environment, with the
 * backend in `wrangler dev` (local Durable Objects, at the local `PUBLIC_BACKEND_ORIGIN`). Bundles
 * the shell, starts the backend and the app's dev server, waits for the dev server to answer, then
 * opens Electron on it (`STARGAZING_DEVELOPMENT_SERVER`). Closing any one stops the others.
 * Svelte changes reload in place; a change to the shell itself needs `just dev` again.
 * @module
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { bundleShell, distFolder } from './bundle.ts';

/** The local backend's port (the local `PUBLIC_BACKEND_ORIGIN`, `app/.env`). */
const BACKEND_PORT = 8787;

/** The dev server's port (the website's, `just website`, is 5174). */
const DEVELOPMENT_PORT = 5173;

/** The dev server's origin. */
const DEVELOPMENT_SERVER = `http://localhost:${String(DEVELOPMENT_PORT)}`;

/** How long to wait for the dev server's first answer (a cold start optimizes dependencies). */
const SERVER_START_TIMEOUT_MS = 180_000;

const appFolder = fileURLToPath(new URL('../../app/', import.meta.url));
const backendFolder = fileURLToPath(new URL('../../backend/', import.meta.url));

/** Resolves once `url` answers, or rejects after `timeoutMs`. */
async function waitForServer(url: string, timeoutMs: number): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		try {
			const response = await fetch(url, { signal: AbortSignal.timeout(5_000) });
			await response.body?.cancel();
			return;
		} catch {
			await wait(250);
		}
	}
	throw new Error(`the dev server didn't answer at ${url}`);
}

/** The Electron binary of the `electron` package. */
async function electronBinary(): Promise<string> {
	const electron: unknown = (await import('electron')).default;
	if (typeof electron !== 'string') throw new Error('the electron package gave no binary path');
	return electron;
}

/** Stops `child` if it still runs. */
function stop(child: ChildProcess): void {
	if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
}

await bundleShell();
const backend = spawn('pnpm', ['exec', 'wrangler', 'dev', '--port', String(BACKEND_PORT)], {
	cwd: backendFolder,
	stdio: 'inherit',
	// wrangler's usage metrics stay off.
	env: { ...process.env, WRANGLER_SEND_METRICS: 'false' }
});
const server = spawn(
	'pnpm',
	['exec', 'vite', 'dev', '--port', String(DEVELOPMENT_PORT), '--strictPort'],
	{
		cwd: appFolder,
		stdio: 'inherit'
	}
);
server.once('exit', (code) => {
	process.exitCode = code ?? 1;
});
await waitForServer(`${DEVELOPMENT_SERVER}/`, SERVER_START_TIMEOUT_MS);
const shell = spawn(await electronBinary(), [distFolder], {
	stdio: 'inherit',
	env: { ...process.env, STARGAZING_DEVELOPMENT_SERVER: DEVELOPMENT_SERVER }
});
const children = [backend, server, shell];
for (const child of children) {
	child.once('exit', () => {
		for (const other of children) stop(other);
	});
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
	process.once(signal, () => {
		for (const child of children) stop(child);
	});
}
