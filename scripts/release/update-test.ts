/**
 * The update test (`AGENTS.md`, Daily maintenance), on a CI runner of its own, x64 Linux or Windows:
 * the published build updates itself to the release being made, unchanged, from this runner.
 *
 *   node scripts/release/update-test.ts <version> <packages folder>
 *
 * 1. Lays out the new release as the bucket will hold it (`release.ts stage`), and serves it over
 *    HTTPS at `https://download.stargazing.tv/{app path}/`, the name pointed at this runner by its
 *    hosts file, with a certificate from a throwaway authority the system trusts for the test.
 * 2. Downloads the published builds of this platform from the real bucket (first): the Windows
 *    installer, or on Linux the `.deb` and the AppImage. Then, for each, one after the other:
 * 3. Installs it (the AppImage: made executable in a folder of its own) and starts it: it checks at
 *    start, finds the new release and downloads it (updates install automatically by default).
 *    Once electron-updater has verified the download, quits it the way a user does, which
 *    installs the update.
 * 4. Waits until the installed version is the new one (the AppImage, whose name has no version:
 *    the new release's file, byte for byte, in place of the old one, under the same name).
 *
 * Needs `DOWNLOAD_APP_PATH`, administrator rights (the runner's), `openssl`, and on Linux `Xvfb`,
 * NSS's `certutil` and FUSE's `fusermount3` (the AppImage mounts itself with it). Changes the runner's system: never run it anywhere else. Prints neither
 * the app path nor a URL holding it, even when it fails (`masked-errors.ts`).
 * @module
 */

import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
	appendFileSync,
	chmodSync,
	copyFileSync,
	createReadStream,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync
} from 'node:fs';
import { createServer } from 'node:https';
import { homedir, tmpdir, userInfo } from 'node:os';
import { dirname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseAppPath, releaseBaseUrl } from '@stargazing/releases/app-path';
import { latestPublishedRelease } from '@stargazing/releases/published-release';
import { parseVersion, type Version } from '@stargazing/releases/version';
import { productionVariable } from '../production-configuration.ts';
import { maskAppPathInErrors } from './masked-errors.ts';
import { releaseFileNames } from './release-files.ts';

maskAppPathInErrors();

/** How long the app may take to find and download the update, then to install it. */
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;
const INSTALL_TIMEOUT_MS = 5 * 60_000;
const POLL_MS = 2_000;

/** The folder electron-updater keeps a verified download in (its `updaterCacheDirName`). */
const UPDATER_CACHE_FOLDER = 'stargazing-updater';

function step(message: string): void {
	process.stdout.write(`${message}\n`);
}

function run(
	command: string,
	argumentsList: readonly string[],
	environment: NodeJS.ProcessEnv = process.env
): string {
	return execFileSync(command, argumentsList, { encoding: 'utf8', env: environment });
}

/** Waits until `done` holds, or fails after `timeout` milliseconds saying `what`. */
async function waitFor(what: string, timeout: number, done: () => boolean): Promise<void> {
	const deadline = Date.now() + timeout;
	while (!done()) {
		if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
		await sleep(POLL_MS);
	}
}

const [versionArgument, packagesFolder] = process.argv.slice(2);
const version = parseVersion(versionArgument ?? '');
if (version === undefined || packagesFolder === undefined) {
	throw new Error('usage: update-test.ts <version> <packages folder>');
}
const appPath = parseAppPath(process.env['DOWNLOAD_APP_PATH'] ?? '');
if (appPath === undefined) throw new Error('DOWNLOAD_APP_PATH is not set to an app path');
const origin = productionVariable('app', 'PUBLIC_DOWNLOAD_ORIGIN');
const host = new URL(origin).hostname;
const windows = process.platform === 'win32';
if (!windows && process.platform !== 'linux')
	throw new Error('the update test runs on Linux and Windows');
const work = mkdtempSync(join(tmpdir(), 'stargazing-update-test-'));

const published = await latestPublishedRelease(releaseBaseUrl(origin, appPath));
if (!published.ok) throw new Error(`could not read the published release: ${published.error}`);
const previous = published.value?.release;
if (previous === undefined)
	throw new Error('no release is published: there is nothing to update from');
step(`Updating ${previous} to ${version} on ${process.platform}`);

/** One way the app is installed on this platform, as the test installs and checks it. */
interface Installation {
	/** What it is, for the log. */
	readonly name: string;
	/** Its package file of `release`. */
	readonly packageName: (release: Version) => string;
	/** Installs the package at `path`; returns the executable to start. */
	readonly install: (path: string) => string;
	/** The installed version, `undefined` when it can't be read. */
	readonly installedVersion: () => string | undefined;
}

/** The SHA-256 of the file at `path`, in hex. */
function sha256Of(path: string): string {
	return createHash('sha256').update(readFileSync(path)).digest('hex');
}

/**
 * Each installation tested here, updating from release `from` to release `to`, whose packages are
 * in `newPackages`: the Windows installer, or on Linux the `.deb` and the AppImage.
 */
function installations(from: Version, to: Version, newPackages: string): readonly Installation[] {
	if (windows) {
		const localAppData = process.env['LOCALAPPDATA'] ?? join(homedir(), 'AppData', 'Local');
		const executable = join(localAppData, 'Programs', 'stargazing.tv', 'stargazing.exe');
		return [
			{
				name: 'the Windows installer',
				packageName: (release) => releaseFileNames(release).windowsInstaller,
				install: (path) => {
					run(path, ['/S']);
					return executable;
				},
				installedVersion: () =>
					run('powershell', [
						'-NoProfile',
						'-Command',
						`(Get-Item '${executable}').VersionInfo.ProductVersion`
					]).trim()
			}
		];
	}
	// The AppImage updater replaces the file in its folder, under the same name.
	const appImage = join(work, 'appimage', releaseFileNames(from).linuxAppImageX64);
	let appImageHashes: ReadonlyMap<string, Version> | undefined;
	return [
		{
			name: 'the .deb',
			packageName: (release) => releaseFileNames(release).linuxDebX64,
			install: (path) => {
				run('sudo', ['apt-get', 'install', '--yes', path]);
				return '/opt/stargazing.tv/stargazing';
			},
			installedVersion: () =>
				run('dpkg-query', ['--show', '--showformat=${Version}', 'stargazing']).trim()
		},
		{
			name: 'the AppImage',
			packageName: (release) => releaseFileNames(release).linuxAppImageX64,
			install: (path) => {
				mkdirSync(dirname(appImage));
				copyFileSync(path, appImage);
				chmodSync(appImage, 0o755);
				appImageHashes = new Map([
					[sha256Of(path), from],
					[sha256Of(join(newPackages, releaseFileNames(to).linuxAppImageX64)), to]
				]);
				return appImage;
			},
			installedVersion: () => appImageHashes?.get(sha256Of(appImage))
		}
	];
}

step('Laying out the new release');
const staged = join(work, 'bucket');
run(process.execPath, [
	fileURLToPath(new URL('release.ts', import.meta.url)),
	'stage',
	version,
	packagesFolder,
	staged
]);

// Before the hosts file points the bucket's name at this runner.
const tested = installations(previous, version, packagesFolder);
const downloaded: string[] = [];
for (const installation of tested) {
	const name = installation.packageName(previous);
	step(`Downloading ${name} from the bucket`);
	const download = await fetch(`${releaseBaseUrl(origin, appPath)}/${previous}/${name}`, {
		signal: AbortSignal.timeout(10 * 60_000)
	});
	if (!download.ok) throw new Error(`could not download ${name}: HTTP ${String(download.status)}`);
	const path = join(work, name);
	writeFileSync(path, Buffer.from(await download.arrayBuffer()));
	downloaded.push(path);
}

step('Making a throwaway authority and certificate');
const msys = { ...process.env, MSYS_NO_PATHCONV: '1' };
run(
	'openssl',
	[
		'req',
		'-x509',
		'-newkey',
		'rsa:2048',
		'-nodes',
		'-days',
		'1',
		'-subj',
		'/CN=stargazing update test',
		'-addext',
		'basicConstraints=critical,CA:TRUE',
		'-addext',
		'keyUsage=critical,keyCertSign',
		'-keyout',
		join(work, 'authority.key'),
		'-out',
		join(work, 'authority.pem')
	],
	msys
);
writeFileSync(
	join(work, 'server.ext'),
	`subjectAltName=DNS:${host}\nextendedKeyUsage=serverAuth\n`
);
run(
	'openssl',
	[
		'req',
		'-newkey',
		'rsa:2048',
		'-nodes',
		'-subj',
		`/CN=${host}`,
		'-keyout',
		join(work, 'server.key'),
		'-out',
		join(work, 'server.csr')
	],
	msys
);
run(
	'openssl',
	[
		'x509',
		'-req',
		'-days',
		'1',
		'-in',
		join(work, 'server.csr'),
		'-CA',
		join(work, 'authority.pem'),
		'-CAkey',
		join(work, 'authority.key'),
		'-CAcreateserial',
		'-extfile',
		join(work, 'server.ext'),
		'-out',
		join(work, 'server.pem')
	],
	msys
);

step(`Pointing ${host} at this runner, and trusting the authority`);
if (windows) {
	appendFileSync('C:\\Windows\\System32\\drivers\\etc\\hosts', `\r\n127.0.0.1 ${host}\r\n`);
	run('certutil', ['-addstore', '-f', 'Root', join(work, 'authority.pem')]);
} else {
	run('sudo', ['sh', '-c', `echo "127.0.0.1 ${host}" >> /etc/hosts`]);
	// Chromium (and so electron-updater, which downloads through it) trusts NSS's database.
	const nss = join(homedir(), '.pki', 'nssdb');
	if (!existsSync(join(nss, 'cert9.db'))) {
		run('mkdir', ['-p', nss]);
		run('certutil', ['-d', `sql:${nss}`, '-N', '--empty-password']);
	}
	run('certutil', [
		'-d',
		`sql:${nss}`,
		'-A',
		'-t',
		'C,,',
		'-n',
		'stargazing update test',
		'-i',
		join(work, 'authority.pem')
	]);
	run('sudo', ['sysctl', '-w', 'net.ipv4.ip_unprivileged_port_start=443']);
	// The .deb updater installs through pkexec when it exists: let this user through without an agent.
	run('sudo', [
		'sh',
		'-c',
		`mkdir -p /etc/polkit-1/rules.d && echo 'polkit.addRule(function (action, subject) { if (subject.user == "${userInfo().username}") return polkit.Result.YES; });' > /etc/polkit-1/rules.d/49-stargazing-update-test.rules`
	]);
}

step('Serving the new release');
const prefix = `/${appPath}/`;
const server = createServer(
	{ key: readFileSync(join(work, 'server.key')), cert: readFileSync(join(work, 'server.pem')) },
	(request, response) => {
		const path = new URL(request.url ?? '/', origin).pathname;
		const file = normalize(join(staged, decodeURIComponent(path.slice(prefix.length))));
		if (
			!path.startsWith(prefix) ||
			!file.startsWith(staged + sep) ||
			!existsSync(file) ||
			!statSync(file).isFile()
		) {
			response.writeHead(404).end();
			return;
		}
		response.writeHead(200, { 'Content-Length': String(statSync(file).size) });
		createReadStream(file).pipe(response);
	}
);
await new Promise<void>((resolve) => server.listen(443, '127.0.0.1', resolve));

/** Where electron-updater keeps a download it verified, until it installs it. */
const updaterCache = windows
	? join(process.env['LOCALAPPDATA'] ?? join(homedir(), 'AppData', 'Local'), UPDATER_CACHE_FOLDER)
	: join(homedir(), '.cache', UPDATER_CACHE_FOLDER);
const pending = join(updaterCache, 'pending', 'update-info.json');

const environment = { ...process.env };
if (!windows) {
	spawn('Xvfb', [':99', '-screen', '0', '1280x800x24'], {
		stdio: 'ignore',
		detached: true
	}).unref();
	environment['DISPLAY'] = ':99';
}

let app: ChildProcess | undefined;
try {
	for (const [index, installation] of tested.entries()) {
		const installer = downloaded[index];
		if (installer === undefined) throw new Error(`${installation.name} was not downloaded`);
		step(`Installing ${previous} from ${installation.name}`);
		const executable = installation.install(installer);
		// So the download waited for below is this installation's, not the one before's.
		rmSync(updaterCache, { recursive: true, force: true });

		step('Starting it: it finds, downloads and verifies the update');
		app = spawn(executable, [], { stdio: 'ignore', env: environment });
		await waitFor('the update to download', DOWNLOAD_TIMEOUT_MS, () => existsSync(pending));

		step('Quitting it as a user does, which installs the update');
		const running = app;
		if (windows) run('taskkill', ['/PID', String(running.pid)]);
		else running.kill('SIGTERM');
		const installedVersion = (): string | undefined => {
			try {
				return installation.installedVersion();
			} catch {
				return undefined;
			}
		};
		await waitFor(
			`${version} to be installed`,
			INSTALL_TIMEOUT_MS,
			() => installedVersion() === version
		);
		// The next installation's app would otherwise hand itself to this one (one instance at a time).
		await waitFor(
			'it to exit',
			INSTALL_TIMEOUT_MS,
			() => running.exitCode !== null || running.signalCode !== null
		);
		step(`${installation.name}: ${previous} updated itself to ${version}`);
	}
} finally {
	if (app?.exitCode === null) app.kill();
	server.close();
}
