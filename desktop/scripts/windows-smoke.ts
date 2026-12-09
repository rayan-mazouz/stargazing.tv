/**
 * Smoke test of the Windows installer, on a Windows machine (CI's Windows runner): installs the
 * one installer in `release/` silently, as the current user (`/S`), checks the app and its Start
 * menu shortcut are there, runs the packaged app's smoke test (`tests/packaged/`) on the
 * installed app, then uninstalls it silently and checks the app and the shortcut are gone.
 *
 * Run by `just windows-smoke`, after the installer was made (in CI, by the Linux job, on Wine).
 * @module
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const desktopFolder = fileURLToPath(new URL('..', import.meta.url));
const releaseFolder = join(desktopFolder, 'release');

/** The installed executable's name (`executableName` in `electron-builder.config.ts`). */
const EXECUTABLE = 'stargazing.exe';

/** The Start menu shortcut's name (`nsis.shortcutName`). */
const SHORTCUT = 'stargazing.tv.lnk';

/** How long the uninstaller may take to remove the app, in milliseconds. */
const UNINSTALL_TIMEOUT_MS = 120_000;

/** A folder of the user's profile, from its environment variable. */
function profileFolder(variable: 'LOCALAPPDATA' | 'APPDATA'): string {
	const folder = process.env[variable];
	if (folder === undefined) throw new Error(`${variable} is not set: run this on Windows`);
	return folder;
}

/** The one Windows installer in `release/`. */
function installer(): string {
	const installers = readdirSync(releaseFolder).filter((name) =>
		name.endsWith('-windows-setup.exe')
	);
	const [only, ...others] = installers;
	if (only === undefined || others.length > 0) {
		throw new Error(
			`expected one Windows installer in release/, found ${String(installers.length)}`
		);
	}
	return join(releaseFolder, only);
}

/** The installed executable: the per-user install folder holding it, under `Programs`. */
function installedExecutable(): string | undefined {
	const programs = join(profileFolder('LOCALAPPDATA'), 'Programs');
	if (!existsSync(programs)) return undefined;
	const found = readdirSync(programs)
		.map((folder) => join(programs, folder, EXECUTABLE))
		.filter((path) => existsSync(path));
	if (found.length > 1)
		throw new Error(`more than one installed ${EXECUTABLE}: ${found.join(', ')}`);
	return found[0];
}

const shortcut = join(
	profileFolder('APPDATA'),
	'Microsoft',
	'Windows',
	'Start Menu',
	'Programs',
	SHORTCUT
);

if (installedExecutable() !== undefined) throw new Error('the app is installed already');
// The installer waits for the installation to end before it exits.
execFileSync(installer(), ['/S'], { stdio: 'inherit' });
const executable = installedExecutable();
if (executable === undefined) throw new Error(`the installer left no ${EXECUTABLE}`);
if (!existsSync(shortcut)) throw new Error('the installer made no Start menu shortcut');
process.stdout.write(`installed: ${executable}\n`);

execFileSync('pnpm', ['exec', 'playwright', 'test', '--config', 'playwright.packaged.config.ts'], {
	cwd: desktopFolder,
	stdio: 'inherit',
	env: { ...process.env, STARGAZING_EXECUTABLE: executable },
	// pnpm is a command script on Windows, which only a shell runs.
	shell: true
});

const uninstaller = join(executable, '..', 'Uninstall stargazing.tv.exe');
if (!existsSync(uninstaller)) throw new Error('the installer left no uninstaller');
// NSIS's uninstaller copies itself elsewhere and returns at once: wait for its work.
execFileSync(uninstaller, ['/S'], { stdio: 'inherit' });
const deadline = Date.now() + UNINSTALL_TIMEOUT_MS;
while (existsSync(executable) || existsSync(shortcut)) {
	if (Date.now() > deadline) throw new Error('the uninstaller left the app or its shortcut');
	await sleep(1000);
}
process.stdout.write('uninstalled\n');
