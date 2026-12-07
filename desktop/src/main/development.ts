/**
 * The development mode of `just dev`: the window loads the app from Vite's dev server, whose
 * URL the dev script passes in `STARGAZING_DEVELOPMENT_SERVER`. Packaged builds ignore the
 * variable entirely, so nobody can point an installed app at another page.
 * @module
 */

/** The environment variable holding the dev server's URL. */
export const DEVELOPMENT_SERVER_VARIABLE = 'STARGAZING_DEVELOPMENT_SERVER';

/** Hosts a dev server may run on: the loopback interface only. */
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1']);

/**
 * The dev server's origin, when the app runs unpackaged with a valid
 * {@link DEVELOPMENT_SERVER_VARIABLE}: a bare `http:` origin on loopback. `undefined` otherwise
 * (a packaged app, no variable, or an invalid one, which `just dev` never passes).
 *
 * @example
 * developmentServerOrigin(false, { STARGAZING_DEVELOPMENT_SERVER: 'http://localhost:5173' });
 * // 'http://localhost:5173'
 */
export function developmentServerOrigin(
	isPackaged: boolean,
	environment: Readonly<Record<string, string | undefined>>
): string | undefined {
	if (isPackaged) return undefined;
	const value = environment[DEVELOPMENT_SERVER_VARIABLE];
	if (value === undefined || !URL.canParse(value)) return undefined;
	const url = new URL(value);
	if (url.protocol !== 'http:' || !LOOPBACK_HOSTS.has(url.hostname)) return undefined;
	return url.origin === value ? url.origin : undefined;
}
