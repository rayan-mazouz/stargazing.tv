/**
 * The backend's one logging function: its own errors only, never request data (no tokens, IP
 * addresses, display names or room codes; AGENTS.md, Privacy). With Workers Logs off, they reach
 * only `wrangler tail`.
 * @module
 */

/** Logs that `what` failed, with the error's name and message only. */
export function logError(what: string, error: unknown): void {
	const detail = error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error';
	// eslint-disable-next-line no-console -- the backend's one logging module (AGENTS.md, TypeScript)
	console.error(`${what} failed: ${detail}`);
}
