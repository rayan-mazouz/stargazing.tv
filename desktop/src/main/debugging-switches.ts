/**
 * The command-line switches that open a debugging channel into the app, which a packaged app
 * refuses (`refuse-debugging.ts`): Chromium's DevTools protocol over a local port
 * (`--remote-debugging-port`) or over inherited pipes (`--remote-debugging-pipe`). Through
 * either, another program could read and drive the page and its library. Node's inspector
 * (`--inspect` and its kin, and `NODE_OPTIONS`) is turned off by Electron's fuses instead.
 * @module
 */

/** The switches, as Chromium names them (without their dashes). */
export const DEBUGGING_SWITCHES = ['remote-debugging-port', 'remote-debugging-pipe'] as const;

/** A debugging switch. */
export type DebuggingSwitch = (typeof DEBUGGING_SWITCHES)[number];

/**
 * The debugging switches a packaged app was started with, read through `hasSwitch` (Electron's
 * `app.commandLine.hasSwitch`, which sees every spelling Chromium accepts); none for an
 * unpackaged app, which the development tools and the end-to-end suites drive through them.
 */
export function refusedDebuggingSwitches(
	isPackaged: boolean,
	hasSwitch: (name: string) => boolean
): readonly DebuggingSwitch[] {
	if (!isPackaged) return [];
	return DEBUGGING_SWITCHES.filter((name) => hasSwitch(name));
}
