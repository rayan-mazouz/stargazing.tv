/**
 * Smoke test of the Windows installer, on a Windows machine (CI's Windows runner): installs the
 * one installer in `release/` silently, as the current user (`/S`), checks the app and its Start
 * menu shortcut are there, runs the packaged app's smoke test (`tests/packaged/`) on the
 * installed app, then uninstalls it silently, with the command its entry in the registry's list of
 * installed programs gives, and checks the app, the shortcut and that entry are gone.
 *
 * Run by `just windows-smoke`, after the installer was made (in CI, by the Linux job, on Wine).
 * @module
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const desktopFolder = fileURLToPath(new URL('..', import.meta.url));
const releaseFolder = join(desktopFolder, 'release');

/** The installed executable's name (`executableName` in `electron-builder.config.ts`). */
const EXECUTABLE = 'stargazing.exe';

/** The Start menu shortcut's name (`nsis.shortcutName`). */
const SHORTCUT = 'stargazing.tv.lnk';

/** The current user's list of installed programs, where a per-user install adds its entry. */
const UNINSTALL_KEY = String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall`;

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

/** One value of a key in `reg query`'s output: `    <name>    <type>    <data>`. */
const REGISTRY_VALUE = /^\s+(.+?)\s{4}REG_[A-Z_]+\s{4}(.*)$/;

/**
 * The silent uninstall command (NSIS's `QuietUninstallString`, `"<uninstaller>" <arguments>`) of
 * the installed program whose uninstaller lies in `folder`, if one is listed.
 */
function quietUninstallCommand(folder: string): string | undefined {
	let listing: string;
	try {
		listing = execFileSync('reg', ['query', UNINSTALL_KEY, '/s'], { encoding: 'utf8' });
	} catch {
		// `reg` fails when the key doesn't exist: no program installed for this user lists any.
		return undefined;
	}
	const commands: string[] = [];
	for (const line of listing.split(/\r?\n/)) {
		const value = REGISTRY_VALUE.exec(line);
		if (value?.[1] === 'QuietUninstallString' && value[2] !== undefined) commands.push(value[2]);
	}
	const prefix = `"${folder.toLowerCase()}\\`;
	const found = commands.filter((command) => command.toLowerCase().startsWith(prefix));
	if (found.length > 1) throw new Error(`more than one uninstall entry in ${folder}`);
	return found[0];
}

/** The program and the arguments of a command of the form `"<program>" <arguments>`. */
function parseCommand(command: string): { program: string; arguments: string[] } {
	const parsed = /^"([^"]+)"\s*(.*)$/.exec(command);
	if (parsed?.[1] === undefined || parsed[2] === undefined) {
		throw new Error(`unexpected uninstall command: ${command}`);
	}
	return { program: parsed[1], arguments: parsed[2].split(/\s+/).filter((part) => part !== '') };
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

const installFolder = dirname(executable);
const uninstallCommand = quietUninstallCommand(installFolder);
if (uninstallCommand === undefined) {
	throw new Error(`the installer listed no uninstaller in ${installFolder}`);
}
const uninstaller = parseCommand(uninstallCommand);
if (!existsSync(uninstaller.program)) {
	throw new Error(`the uninstaller listed is missing: ${uninstaller.program}`);
}
process.stdout.write(`uninstalling: ${uninstallCommand}\n`);
// NSIS's uninstaller copies itself elsewhere and returns at once: wait for its work.
execFileSync(uninstaller.program, uninstaller.arguments, { stdio: 'inherit' });
const deadline = Date.now() + UNINSTALL_TIMEOUT_MS;
while (
	existsSync(executable) ||
	existsSync(shortcut) ||
	quietUninstallCommand(installFolder) !== undefined
) {
	if (Date.now() > deadline) {
		throw new Error('the uninstaller left the app, its shortcut or its uninstall entry');
	}
	await sleep(1000);
}
process.stdout.write('uninstalled\n');
