/**
 * Smoke test of an APK on an emulated phone and an emulated Android TV, scripted with the Android
 * SDK's own tools (no third-party action): for each device, the system image (and the emulator)
 * installed if missing, an AVD made in a temporary folder of its own (the machine's AVDs are
 * never touched), the emulator booted headless on a console port of its own, its network turned
 * off (airplane mode: nothing reaches a live service), the APK installed, then the app started
 * from the device's launcher entry (`LAUNCHER` on the phone, `LEANBACK_LAUNCHER` on the TV). It
 * passes when the WebView shows the home page (read through the accessibility tree, as
 * `uiautomator` sees it) and the app is still running with no crash reported.
 *
 *   node app/scripts/android-smoke.ts [signed APK]
 *
 * A release's signed APK is installed as it is. Without one, the unsigned release APK of
 * `just android-apk` is signed with a key made for the run: Android installs any validly signed
 * APK. Run by `just android-smoke`, in CI on pushes to `main` and by every release.
 * @module
 */

import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The Android SDK: `$ANDROID_HOME`, or Android Studio's default folder on Linux. */
const SDK = process.env['ANDROID_HOME'] ?? join(homedir(), 'Android', 'Sdk');

/** The unsigned release APK `just android-apk` builds. */
const APK = fileURLToPath(
	new URL('../android/app/build/outputs/apk/release/app-release-unsigned.apk', import.meta.url)
);

const PACKAGE = 'tv.stargazing.app';

/** The API level of both system images: the newest Android, with a current WebView. */
const API_LEVEL = 36;

/** An emulated device the APK is tried on. */
interface Device {
	readonly name: string;
	/** The system image's SDK package. */
	readonly image: string;
	/** The hardware profile (`avdmanager list device`). */
	readonly profile: string;
	/** The launcher category its home screen starts apps from. */
	readonly launcher: string;
	/** The emulator's console port; adb names it `emulator-<port>`. */
	readonly port: number;
}

const DEVICES: readonly Device[] = [
	{
		name: 'phone',
		image: `system-images;android-${String(API_LEVEL)};google_apis;x86_64`,
		profile: 'pixel_7',
		launcher: 'android.intent.category.LAUNCHER',
		port: 5620
	},
	{
		name: 'tv',
		image: `system-images;android-${String(API_LEVEL)};android-tv;x86_64`,
		profile: 'tv_1080p',
		launcher: 'android.intent.category.LEANBACK_LAUNCHER',
		port: 5622
	}
];

/** How long a step may take before the run fails, in milliseconds. */
const BOOT_TIMEOUT = 300_000;
const HOME_TIMEOUT = 120_000;

/** Runs `command` and returns its output; throws with its output when it fails. */
function run(
	command: string,
	arguments_: readonly string[],
	options: { readonly input?: string; readonly environment?: NodeJS.ProcessEnv } = {}
): string {
	return execFileSync(command, arguments_, {
		encoding: 'utf8',
		input: options.input,
		env: options.environment ?? process.env,
		stdio: ['pipe', 'pipe', 'pipe'],
		maxBuffer: 64 * 1024 * 1024
	});
}

/** A tool of the SDK, at its path in the SDK. */
function tool(path: string): string {
	return join(SDK, ...path.split('/'));
}

/** The newest build tools installed, where `zipalign` and `apksigner` are. */
function buildTools(): string {
	const versions = readdirSync(tool('build-tools')).sort((first, second) =>
		second.localeCompare(first, 'en', { numeric: true })
	);
	const newest = versions[0];
	if (newest === undefined) throw new Error('no Android build tools installed');
	return tool(`build-tools/${newest}`);
}

/** Waits `milliseconds`. */
function wait(milliseconds: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/** Calls `check` until it returns true, every second, for at most `timeout` milliseconds. */
async function waitFor(what: string, timeout: number, check: () => boolean): Promise<void> {
	const deadline = Date.now() + timeout;
	while (!check()) {
		if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
		await wait(1000);
	}
}

/** The unsigned release APK signed with a key made for this run, in `folder`. */
function signedApk(folder: string): string {
	if (!existsSync(APK)) throw new Error(`no release APK at ${APK}: run just android-apk`);
	const keystore = join(folder, 'smoke.keystore');
	const aligned = join(folder, 'aligned.apk');
	const signed = join(folder, 'signed.apk');
	// The throwaway key's password, passed through the environment, never on a command line.
	const environment = { ...process.env, SMOKE_KEY_PASSWORD: randomBytes(24).toString('hex') };
	run(
		'keytool',
		[
			...['-genkeypair', '-keystore', keystore, '-storetype', 'PKCS12', '-alias', 'smoke'],
			...['-keyalg', 'EC', '-groupname', 'secp256r1', '-validity', '1'],
			...['-dname', 'CN=stargazing.tv smoke test'],
			...['-storepass:env', 'SMOKE_KEY_PASSWORD', '-keypass:env', 'SMOKE_KEY_PASSWORD']
		],
		{ environment }
	);
	run(join(buildTools(), 'zipalign'), ['-P', '16', '-f', '4', APK, aligned]);
	run(
		join(buildTools(), 'apksigner'),
		[
			...['sign', '--ks', keystore, '--ks-pass', 'env:SMOKE_KEY_PASSWORD'],
			...['--out', signed, aligned]
		],
		{ environment }
	);
	return signed;
}

/** Installs what the run needs of the SDK (`image`, the emulator, adb) when it lacks it. */
function installPackages(image: string): void {
	const missing = [image, 'emulator', 'platform-tools'].filter(
		(name) => !existsSync(tool(name.replaceAll(';', '/')))
	);
	if (missing.length === 0) return;
	const sdkManager = tool('cmdline-tools/latest/bin/sdkmanager');
	run(sdkManager, ['--licenses'], { input: 'y\n'.repeat(20) });
	run(sdkManager, ['--install', ...missing]);
}

/** Runs `adb` against the device on `port`. */
function adb(port: number, ...arguments_: string[]): string {
	return run(tool('platform-tools/adb'), ['-s', `emulator-${String(port)}`, ...arguments_]);
}

/** `adb` against the device on `port`, or `undefined` while the device can't answer. */
function adbIfReady(port: number, ...arguments_: string[]): string | undefined {
	try {
		return adb(port, ...arguments_);
	} catch {
		return undefined;
	}
}

/** Boots `device` from a new AVD in `avdFolder`; returns the emulator's process. */
async function boot(device: Device, avdFolder: string): Promise<ChildProcess> {
	const environment = { ...process.env, ANDROID_AVD_HOME: avdFolder };
	const avd = `stargazing-smoke-${device.name}`;
	run(
		tool('cmdline-tools/latest/bin/avdmanager'),
		[
			'create',
			'avd',
			'--force',
			'--name',
			avd,
			'--package',
			device.image,
			'--device',
			device.profile
		],
		// avdmanager asks whether to make a custom hardware profile.
		{ input: 'no\n', environment }
	);
	const emulator = spawn(
		tool('emulator/emulator'),
		[
			...['-avd', avd, '-port', String(device.port), '-no-window', '-no-audio'],
			...['-no-boot-anim', '-no-snapshot', '-no-metrics', '-gpu', 'swiftshader_indirect']
		],
		{ env: environment, stdio: 'ignore' }
	);
	const exited = new Promise<never>((_, reject) => {
		emulator.once('exit', (code) => {
			reject(new Error(`the ${device.name} emulator exited (${String(code)})`));
		});
	});
	const booted = waitFor(`the ${device.name} emulator to boot`, BOOT_TIMEOUT, () => {
		return adbIfReady(device.port, 'shell', 'getprop', 'sys.boot_completed')?.trim() === '1';
	});
	await Promise.race([booted, exited]);
	return emulator;
}

/** Stops the emulator on `port` and waits for its process to end. */
async function shutDown(device: Device, emulator: ChildProcess): Promise<void> {
	if (emulator.exitCode !== null || emulator.signalCode !== null) return;
	const exited = new Promise((resolve) => emulator.once('exit', resolve));
	if (adbIfReady(device.port, 'emu', 'kill') === undefined) emulator.kill();
	await exited;
}

/** The accessibility tree of the screen, as `uiautomator` dumps it. */
function screenTree(port: number): string {
	return adbIfReady(port, 'exec-out', 'uiautomator', 'dump', '/dev/tty') ?? '';
}

/** Installs and starts the app on `device`, and checks it shows the home page. */
async function tryApp(device: Device, apk: string): Promise<void> {
	adb(device.port, 'shell', 'cmd', 'connectivity', 'airplane-mode', 'enable');
	adb(device.port, 'install', apk);
	const resolved = adb(
		device.port,
		...['shell', 'cmd', 'package', 'resolve-activity', '--brief'],
		...['-a', 'android.intent.action.MAIN', '-c', device.launcher, PACKAGE]
	);
	const activity = resolved.trim().split('\n').at(-1)?.trim() ?? '';
	if (!activity.startsWith(`${PACKAGE}/`)) {
		throw new Error(`no ${device.launcher} entry on the ${device.name}: ${resolved}`);
	}
	adb(device.port, 'logcat', '-c');
	adb(
		device.port,
		...['shell', 'am', 'start', '-W', '-a', 'android.intent.action.MAIN'],
		...['-c', device.launcher, '-n', activity]
	);
	// The home page's heading, read from the WebView's accessibility tree.
	await waitFor(`the home page on the ${device.name}`, HOME_TIMEOUT, () =>
		screenTree(device.port).includes('text="Home"')
	);
	const processId = adbIfReady(device.port, 'shell', 'pidof', PACKAGE)?.trim() ?? '';
	if (processId === '') {
		throw new Error(`the app is not running on the ${device.name}`);
	}
	const crashes = adb(device.port, 'logcat', '-d', '-b', 'crash');
	if (crashes.includes(PACKAGE))
		throw new Error(`the app crashed on the ${device.name}:\n${crashes}`);
}

const work = mkdtempSync(join(tmpdir(), 'stargazing-android-smoke-'));
try {
	const [givenApk] = process.argv.slice(2);
	if (givenApk !== undefined) run(join(buildTools(), 'apksigner'), ['verify', givenApk]);
	const apk = givenApk ?? signedApk(work);
	for (const device of DEVICES) {
		installPackages(device.image);
		const emulator = await boot(device, join(work, `avd-${device.name}`));
		try {
			await tryApp(device, apk);
			process.stdout.write(`the app shows its home page on the ${device.name}\n`);
		} finally {
			await shutDown(device, emulator);
		}
	}
} finally {
	rmSync(work, { recursive: true, force: true });
}
