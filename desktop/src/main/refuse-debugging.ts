/**
 * Ends a packaged app started with a debugging switch (`debugging-switches.ts`) before it does
 * anything else: the main script imports this module first, so it runs before any other module
 * of the shell, any scheme, window or session exists. Electron runs the main script's first pass
 * (an ES module's whole evaluation included) before Chromium reads the debugging switches and
 * starts their server, so exiting here means the port or pipe is never opened. `process.exit`
 * ends the process at once: nothing after this check runs.
 * @module
 */

import { app } from 'electron';
import { refusedDebuggingSwitches } from './debugging-switches.ts';
import { logError } from './log.ts';

/** The exit code of a refused start. */
const REFUSED_EXIT_CODE = 2;

const refused = refusedDebuggingSwitches(app.isPackaged, (name) => app.commandLine.hasSwitch(name));
if (refused.length > 0) {
	logError(`refusing to start with --${refused.join(' and --')}`);
	process.exit(REFUSED_EXIT_CODE);
}
