/**
 * The main process's logging: warnings and errors written to standard error, for whoever runs
 * the app from a terminal. Nothing is ever sent anywhere (`AGENTS.md`, Privacy), and nothing
 * from outside (a URL, a message) is logged beyond what explains the problem.
 * @module
 */

/** A short description of `error`, without its stack. */
function describe(error: unknown): string {
	if (error instanceof Error) return `${error.name}: ${error.message}`;
	return String(error);
}

/** Writes a warning: something was refused or skipped, and the app goes on. */
export function logWarning(message: string): void {
	process.stderr.write(`[stargazing] warning: ${message}\n`);
}

/** Writes an error: something failed that should have worked. */
export function logError(message: string, error?: unknown): void {
	const cause = error === undefined ? '' : ` (${describe(error)})`;
	process.stderr.write(`[stargazing] error: ${message}${cause}\n`);
}
