/**
 * Keeps the app path (`DOWNLOAD_APP_PATH`, a secret) out of what the release scripts print when
 * they fail: an error a script doesn't catch (a network failure, a refusal of Cloudflare's API) may
 * quote an address in the app path's folder, and CI logs are kept. GitHub also masks the secret's
 * exact value in the logs of the jobs it is given to; this covers every other place the scripts
 * run, and every message that quotes it.
 * @module
 */

/** `text` with every occurrence of `secret` replaced; `text` itself when there is no secret. */
export function maskSecret(text: string, secret: string | undefined): string {
	return secret === undefined || secret === '' ? text : text.replaceAll(secret, '{app path}');
}

/** `error`'s message and those of its causes, one per line. */
export function errorText(error: unknown): string {
	const lines: string[] = [];
	let current: unknown = error;
	for (let depth = 0; current !== undefined && depth < 5; depth += 1) {
		if (current instanceof Error) {
			lines.push(`${current.name}: ${current.message}`);
			current = current.cause;
		} else {
			lines.push(typeof current === 'string' ? current : `a thrown ${typeof current}`);
			current = undefined;
		}
	}
	return lines.join('\ncaused by ');
}

/**
 * From now on, reports an error the script doesn't catch as its messages with the app path
 * masked (never its stack, whose frames may quote arguments), and fails the script.
 */
export function maskAppPathInErrors(): void {
	const report = (error: unknown): void => {
		const text = maskSecret(errorText(error), process.env['DOWNLOAD_APP_PATH']);
		process.stderr.write(`error: ${text}\n`);
		process.exitCode = 1;
	};
	process.on('uncaughtException', report);
	process.on('unhandledRejection', report);
}
