/**
 * The update test (`AGENTS.md`, Daily maintenance), on a CI runner of its own, x64 Linux or Windows:
 * the published build updates itself to the release being made, unchanged, from this runner.
 *
 *   node scripts/release/update-test.ts <version> <packages folder>
 *
 * 1. Lays out the new release as the bucket will hold it (`release.ts stage`), and serves it over
 *    HTTPS at `https://download.stargazing.tv/{app path}/`, the name pointed at this runner by its
 *    hosts file, with a certificate from a throwaway authority the system trusts for the test.
 * 2. Downloads the published build of this platform from the real bucket (first) and installs it.
 * 3. Starts it: it checks at start, finds the new release and downloads it (updates install
 *    automatically by default). Once electron-updater has verified the download, quits it the
 *    way a user does, which installs the update.
 * 4. Waits until the installed version is the new one.
 *
 * Needs `DOWNLOAD_APP_PATH`, administrator rights (the runner's), `openssl`, and on Linux `Xvfb`
 * and NSS's `certutil`. Changes the runner's system: never run it anywhere else. Prints neither
 * the app path nor a URL holding it, even when it fails (`masked-errors.ts`).
 * @module
 */

import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import {
	appendFileSync,
	createReadStream,
	existsSync,
	mkdtempSync,
	readFileSync,
	statSync,
	writeFileSync
} from 'node:fs';
import { createServer } from 'node:https';
import { homedir, tmpdir, userInfo } from 'node:os';
import { join, normalize, sep } from 'node:path';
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

/** The package of `release` this platform installs. */
function packageName(release: Version): string {
	const names = releaseFileNames(release);
	return windows ? names.windowsInstaller : names.linuxDebX64;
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
step(`Downloading ${previous} from the bucket`);
const installer = join(work, packageName(previous));
const download = await fetch(
	`${releaseBaseUrl(origin, appPath)}/${previous}/${packageName(previous)}`,
	{
		signal: AbortSignal.timeout(10 * 60_000)
	}
);
if (!download.ok)
	throw new Error(`could not download ${previous}: HTTP ${String(download.status)}`);
writeFileSync(installer, Buffer.from(await download.arrayBuffer()));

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

let app: ChildProcess | undefined;
try {
	step(`Installing ${previous}`);
	let executable: string;
	let pending: string;
	if (windows) {
		run(installer, ['/S']);
		const localAppData = process.env['LOCALAPPDATA'] ?? join(homedir(), 'AppData', 'Local');
		executable = join(localAppData, 'Programs', 'stargazing.tv', 'stargazing.exe');
		pending = join(localAppData, UPDATER_CACHE_FOLDER, 'pending', 'update-info.json');
	} else {
		run('sudo', ['apt-get', 'install', '--yes', installer]);
		executable = '/opt/stargazing.tv/stargazing';
		pending = join(homedir(), '.cache', UPDATER_CACHE_FOLDER, 'pending', 'update-info.json');
	}

	step('Starting it: it finds, downloads and verifies the update');
	const environment = { ...process.env };
	if (!windows) {
		spawn('Xvfb', [':99', '-screen', '0', '1280x800x24'], {
			stdio: 'ignore',
			detached: true
		}).unref();
		environment['DISPLAY'] = ':99';
	}
	app = spawn(executable, [], { stdio: 'ignore', env: environment });
	await waitFor('the update to download', DOWNLOAD_TIMEOUT_MS, () => existsSync(pending));

	step('Quitting it as a user does, which installs the update');
	if (windows) run('taskkill', ['/PID', String(app.pid)]);
	else app.kill('SIGTERM');
	const installedVersion = (): string => {
		try {
			return windows
				? run('powershell', [
						'-NoProfile',
						'-Command',
						`(Get-Item '${executable}').VersionInfo.ProductVersion`
					]).trim()
				: run('dpkg-query', ['--show', '--showformat=${Version}', 'stargazing']).trim();
		} catch {
			return '';
		}
	};
	await waitFor(
		`${version} to be installed`,
		INSTALL_TIMEOUT_MS,
		() => installedVersion() === version
	);
	step(`${previous} updated itself to ${version}`);
} finally {
	if (app?.exitCode === null) app.kill();
	server.close();
}
