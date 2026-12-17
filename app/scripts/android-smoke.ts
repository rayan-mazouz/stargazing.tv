/**
 * Smoke test of an APK on an emulated phone and an emulated Android TV, scripted with the Android
 * SDK's own tools (no third-party action): for each device, the system image (and the emulator)
 * installed if missing, an AVD made in a temporary folder of its own (the machine's AVDs are
 * never touched), the emulator booted headless with hardware acceleration (KVM on Linux), one
 * device at a time, on a console port of its own; once the boot's broadcasts are delivered, its
 * network turned off (airplane mode: nothing reaches a live
 * service), the APK installed, then the app started from the device's launcher entry (`LAUNCHER`
 * on the phone, `LEANBACK_LAUNCHER` on the TV). It passes when the WebView shows the app's frame
 * around the home page (read through the accessibility tree, as `uiautomator` sees it) and the app
 * is still running with no crash reported. Each emulator's
 * output, and when the app fails, the device's log, screenshot and accessibility tree, are kept in
 * `android/build/smoke-logs/` (CI keeps them when the run fails), and the end of the emulator's
 * output is printed when it fails.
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
import {
	closeSync,
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	openSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The Android SDK: `$ANDROID_HOME`, or Android Studio's default folder on Linux. */
const SDK = process.env['ANDROID_HOME'] ?? join(homedir(), 'Android', 'Sdk');

/** The unsigned release APK `just android-apk` builds. */
const APK = fileURLToPath(
	new URL('../android/app/build/outputs/apk/release/app-release-unsigned.apk', import.meta.url)
);

/** Where each emulator's output, and each device's log when the app fails, are kept. */
const LOG_FOLDER = fileURLToPath(new URL('../android/build/smoke-logs/', import.meta.url));

/** How many of the emulator's last output lines a failure prints. */
const LOG_TAIL_LINES = 80;

const PACKAGE = 'tv.stargazing.app';

/** The API level of both system images: the newest Android, with a WebView far past Chromium 111. */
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
	/**
	 * The emulator's console port; adb names it `emulator-<port>`. Within the range adb scans
	 * (5554 to 5584), away from the first emulators started by hand.
	 */
	readonly port: number;
}

const DEVICES: readonly Device[] = [
	{
		name: 'phone',
		// AOSP's image, without Google's services: on CI's two processors, the Google APIs image's
		// services keep the system busy for minutes after it boots (ANRs, even a system restart).
		image: `system-images;android-${String(API_LEVEL)};default;x86_64`,
		profile: 'pixel_7',
		launcher: 'android.intent.category.LAUNCHER',
		port: 5580
	},
	{
		name: 'tv',
		image: `system-images;android-${String(API_LEVEL)};android-tv;x86_64`,
		profile: 'tv_1080p',
		launcher: 'android.intent.category.LEANBACK_LAUNCHER',
		port: 5582
	}
];

/**
 * How long a step may take before the run fails, in milliseconds: a cold boot takes minutes (more
 * than five on a busy machine, with two devices one after the other within the job's hour), and
 * the WebView's first start up to a minute.
 */
const BOOT_TIMEOUT = 900_000;
const HOME_TIMEOUT = 300_000;

/**
 * How long the system may take to deliver the broadcasts of its boot, in milliseconds: until then,
 * every app the boot woke competes with the one under test.
 */
const SETTLE_TIMEOUT = 300_000;

/**
 * How many times an adb command (installing included) is tried when adb loses the device, and how
 * long the device may stay offline in between, in milliseconds.
 */
const ADB_ATTEMPTS = 3;
const RECONNECT_TIMEOUT = 120_000;

/** What adb says when it lost the device for a moment. */
const DEVICE_LOST = /device offline|device '[^']*' not found|no devices\/emulators found/;

/**
 * The emulated device's memory, in MiB (the least the API 36 images take: the emulator raises
 * less to it), and its data partition's size, in MiB: room for the system and the app, within
 * CI's runner (7.6 GB of memory, 14 GB of free disk). The device profiles' 6 GiB partition would
 * need 7.4 GB free, which the emulator checks before it starts (1.2 times the size).
 */
const DEVICE_MEMORY = 2560;
const DATA_PARTITION = 3072;

/**
 * The emulated device's processors: CI's runner has two, and more virtual processors than real
 * ones make the guest's spinning on its locks waste the time it has.
 */
const DEVICE_CORES = 2;

/** Runs `command` and returns its output; throws with its output when it fails. */
function run(
	command: string,
	arguments_: readonly string[],
	options: {
		readonly input?: string;
		readonly environment?: NodeJS.ProcessEnv;
		/** In milliseconds; the command is killed past it. */
		readonly timeout?: number;
	} = {}
): string {
	return execFileSync(command, arguments_, {
		encoding: 'utf8',
		input: options.input,
		env: options.environment ?? process.env,
		timeout: options.timeout,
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

/** What a failed command wrote, from the error `run` threw. */
function outputOf(error: unknown): string {
	if (typeof error !== 'object' || error === null) return String(error);
	const stdout = 'stdout' in error ? String(error.stdout) : '';
	const stderr = 'stderr' in error ? String(error.stderr) : '';
	const output = `${stdout}${stderr}`.trim();
	if (output !== '') return output;
	return error instanceof Error ? error.message : 'no output';
}

/** Runs `adb` against the device on `port`, once. */
function adbOnce(port: number, ...arguments_: string[]): string {
	return run(tool('platform-tools/adb'), ['-s', `emulator-${String(port)}`, ...arguments_]);
}

/**
 * Makes adb reconnect to the device on `port`, and waits until it answers again, for at most
 * {@link RECONNECT_TIMEOUT}.
 */
function reconnect(port: number): void {
	try {
		run(tool('platform-tools/adb'), ['reconnect', 'offline']);
	} catch {
		// Nothing was offline, or adb's server restarts: waiting for the device covers both.
	}
	run(tool('platform-tools/adb'), ['-s', `emulator-${String(port)}`, 'wait-for-device'], {
		timeout: RECONNECT_TIMEOUT
	});
}

/**
 * Runs `adb` against the device on `port`. On a busy machine, adb can lose a device that just
 * booted for a moment (`device offline`): the command then runs again once the device is back, at
 * most {@link ADB_ATTEMPTS} times.
 */
function adb(port: number, ...arguments_: string[]): string {
	for (let attempt = 1; ; attempt++) {
		try {
			return adbOnce(port, ...arguments_);
		} catch (error) {
			if (attempt >= ADB_ATTEMPTS || !DEVICE_LOST.test(outputOf(error))) throw error;
		}
		process.stdout.write(`adb lost emulator-${String(port)}: waiting for it\n`);
		reconnect(port);
	}
}

/** `adb` against the device on `port`, or `undefined` while the device can't answer. */
function adbIfReady(port: number, ...arguments_: string[]): string | undefined {
	try {
		return adbOnce(port, ...arguments_);
	} catch {
		return undefined;
	}
}

/** The file the emulator of `device` writes its output to. */
function emulatorLog(device: Device): string {
	return join(LOG_FOLDER, `${device.name}-emulator.log`);
}

/** The last lines of `device`'s emulator output, for a failure's message. */
function emulatorLogTail(device: Device): string {
	try {
		return readFileSync(emulatorLog(device), 'utf8').split('\n').slice(-LOG_TAIL_LINES).join('\n');
	} catch {
		return '(no emulator output)';
	}
}

/**
 * Checks the emulator can use hardware acceleration (on Linux, KVM), without which it refuses
 * to start an x86_64 system, and prints what it found.
 */
function checkAcceleration(): void {
	try {
		process.stdout.write(run(tool('emulator/emulator'), ['-accel-check']));
	} catch (error) {
		throw new Error(`the emulator can't use hardware acceleration:\n${outputOf(error)}`, {
			cause: error
		});
	}
}

/**
 * The folders some version of the SDK's tools keeps AVDs' `.ini` files in, besides
 * `ANDROID_AVD_HOME`: the user folder (`ANDROID_USER_HOME`, or `ANDROID_SDK_HOME`'s `.android`,
 * or `~/.android`).
 */
function avdHomes(userFolder: string): string[] {
	const sdkHome = process.env['ANDROID_SDK_HOME'];
	const userHome = process.env['ANDROID_USER_HOME'];
	return [
		join(userFolder, 'avd'),
		...(userHome === undefined ? [] : [join(userHome, 'avd')]),
		...(sdkHome === undefined ? [] : [join(sdkHome, '.android', 'avd')]),
		join(homedir(), '.android', 'avd')
	];
}

/**
 * Makes the AVD of `device` in `avdFolder`, and returns its name. The AVD's files go to
 * `avdFolder` (`--path`), and its `.ini`, which the emulator looks for in `ANDROID_AVD_HOME`, is
 * moved there from wherever this version of avdmanager wrote it (some ignore `ANDROID_AVD_HOME`),
 * so no folder outside the run's is left with it.
 */
function createAvd(device: Device, avdFolder: string): string {
	const avd = `stargazing-smoke-${device.name}`;
	const userFolder = join(avdFolder, 'user');
	mkdirSync(userFolder, { recursive: true });
	const output = run(
		tool('cmdline-tools/latest/bin/avdmanager'),
		[
			...['create', 'avd', '--force', '--name', avd, '--path', join(avdFolder, `${avd}.avd`)],
			...['--package', device.image, '--device', device.profile]
		],
		// avdmanager asks whether to make a custom hardware profile.
		{
			input: 'no\n',
			environment: { ...process.env, ANDROID_AVD_HOME: avdFolder, ANDROID_USER_HOME: userFolder }
		}
	);
	const ini = join(avdFolder, `${avd}.ini`);
	if (existsSync(ini)) return avd;
	const written = avdHomes(userFolder)
		.map((folder) => join(folder, `${avd}.ini`))
		.find((path) => existsSync(path));
	if (written === undefined) {
		throw new Error(`avdmanager made no ${avd}.ini:\n${output}`);
	}
	process.stdout.write(`avdmanager wrote ${written}: moved to ${ini}\n`);
	copyFileSync(written, ini);
	rmSync(written);
	return avd;
}

/**
 * Sets the data partition of the AVD in `avdFolder` to {@link DATA_PARTITION} (the emulator's
 * `-partition-size` doesn't change the free disk it asks for, the AVD's own setting does) and its
 * processors to {@link DEVICE_CORES}.
 */
function configureAvd(avdFolder: string, avd: string): void {
	const config = join(avdFolder, `${avd}.avd`, 'config.ini');
	const settings = [
		`disk.dataPartition.size = ${String(DATA_PARTITION)}M`,
		`hw.cpu.ncore = ${String(DEVICE_CORES)}`
	];
	const keys = settings.map((setting) => setting.split(' ')[0] ?? setting);
	const lines = readFileSync(config, 'utf8')
		.split('\n')
		.filter((line) => line !== '' && !keys.some((key) => line.startsWith(`${key} `)));
	writeFileSync(config, [...lines, ...settings, ''].join('\n'));
}

/**
 * Boots `device` from a new AVD in `avdFolder`; returns the emulator's process. When it doesn't
 * boot, it is stopped, and the end of its output printed.
 */
async function boot(device: Device, avdFolder: string): Promise<ChildProcess> {
	const avd = createAvd(device, avdFolder);
	configureAvd(avdFolder, avd);
	const environment = { ...process.env, ANDROID_AVD_HOME: avdFolder };
	// The emulator registers with the running adb server, which must be up first.
	run(tool('platform-tools/adb'), ['start-server']);
	const log = openSync(emulatorLog(device), 'w');
	const emulator = spawn(
		tool('emulator/emulator'),
		[
			...['-avd', avd, '-port', String(device.port), '-no-window', '-no-audio'],
			...['-no-boot-anim', '-no-snapshot', '-no-metrics', '-gpu', 'swiftshader_indirect'],
			...['-accel', 'on', '-memory', String(DEVICE_MEMORY)]
		],
		{ env: environment, stdio: ['ignore', log, log] }
	);
	// The child has its own copy of the file descriptor.
	closeSync(log);
	const exited = new Promise<never>((_, reject) => {
		emulator.once('exit', (code) => {
			reject(new Error(`the ${device.name} emulator exited (${String(code)})`));
		});
	});
	const booted = waitFor(`the ${device.name} emulator to boot`, BOOT_TIMEOUT, () => {
		return adbIfReady(device.port, 'shell', 'getprop', 'sys.boot_completed')?.trim() === '1';
	});
	try {
		await Promise.race([booted, exited]);
	} catch (error) {
		await shutDown(device, emulator);
		process.stderr.write(
			`The ${device.name} emulator's last output:\n${emulatorLogTail(device)}\n`
		);
		throw error;
	}
	return emulator;
}

/** Stops the emulator on `port` and waits for its process to end. */
async function shutDown(device: Device, emulator: ChildProcess): Promise<void> {
	if (emulator.exitCode !== null || emulator.signalCode !== null) return;
	const exited = new Promise((resolve) => emulator.once('exit', resolve));
	if (adbIfReady(device.port, 'emu', 'kill') === undefined) emulator.kill();
	await exited;
}

/** A node of the app's own window showing the text "Home", in `uiautomator`'s dump. */
const HOME_ENTRY = new RegExp(
	`<node [^>]*text="Home"[^>]*package="${PACKAGE.replaceAll('.', '\\.')}"`
);

/** The screen's width and height: the bounds of `uiautomator`'s first node, the whole screen. */
const SCREEN_BOUNDS = /<node [^>]*bounds="\[0,0\]\[(\d+),(\d+)\]"/;

/** The "Wait" button of a "… isn't responding" dialog, with its bounds, in `uiautomator`'s dump. */
const NOT_RESPONDING_WAIT =
	/<node [^>]*resource-id="android:id\/aerr_wait"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/;

/**
 * Taps the centre of `tree`'s node whose text is `text`, a button of the app's own: the welcome
 * screen's "Next" and "Start watching", which a fresh installation shows over every page, and
 * which only presses end (see `WelcomeScreen.svelte`), and the screen-border setup's "Done". A button below the screen's lower edge (the bounds of
 * the tree's first node, the screen), which the tree gives no height or places past that edge, is
 * scrolled into view first (a swipe up over the screen), and tapped the next time.
 */
function tapButton(device: Device, tree: string, text: string): boolean {
	const pattern = new RegExp(
		`<node [^>]*text="${text.replaceAll(' ', ' ')}"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`
	);
	const bounds = pattern.exec(tree)?.slice(1).map(Number);
	if (bounds === undefined) return false;
	const [left = 0, top = 0, right = 0, bottom = 0] = bounds;
	const screen = SCREEN_BOUNDS.exec(tree)?.slice(1).map(Number);
	const [screenWidth = 0, screenHeight = 0] = screen ?? [];
	if (bottom <= top || top >= screenHeight) {
		const x = String(Math.round(screenWidth / 2));
		const from = String(Math.round(screenHeight * 0.8));
		const to = String(Math.round(screenHeight * 0.3));
		adbIfReady(device.port, 'shell', 'input', 'swipe', x, from, x, to);
		return true;
	}
	const x = String(Math.round((left + right) / 2));
	adbIfReady(device.port, 'shell', 'input', 'tap', x, String(Math.round((top + bottom) / 2)));
	return true;
}

/**
 * Presses "Wait" when `tree` is a "… isn't responding" dialog. On a busy machine, System UI
 * answers late and Android puts this dialog in front of the app (even with `hide_error_dialogs`
 * set), where `uiautomator`, which reads only the window in front, sees it instead of the app.
 */
function dismissNotResponding(device: Device, tree: string): void {
	const bounds = NOT_RESPONDING_WAIT.exec(tree)?.slice(1).map(Number);
	if (bounds === undefined) return;
	const [left = 0, top = 0, right = 0, bottom = 0] = bounds;
	const x = String(Math.round((left + right) / 2));
	const y = String(Math.round((top + bottom) / 2));
	process.stdout.write(`the ${device.name} showed a "not responding" dialog: waiting\n`);
	adbIfReady(device.port, 'shell', 'input', 'tap', x, y);
}

/** The accessibility tree of the screen, as `uiautomator` dumps it. */
function screenTree(port: number): string {
	return adbIfReady(port, 'exec-out', 'uiautomator', 'dump', '/dev/tty') ?? '';
}

/**
 * Installs `apk` on `device`. A device lost during the transfer can fail it with any message, so
 * installing is tried again after any failure, once the device answers, at most
 * {@link ADB_ATTEMPTS} times (`-r`: over a copy an attempt may have installed).
 */
function install(device: Device, apk: string): void {
	for (let attempt = 1; ; attempt++) {
		try {
			adbOnce(device.port, 'install', '-r', apk);
			return;
		} catch (error) {
			if (attempt >= ADB_ATTEMPTS) throw error;
		}
		process.stdout.write(`installing on the ${device.name} failed: trying again\n`);
		reconnect(device.port);
	}
}

/**
 * Waits until `device` has delivered the broadcasts of its boot, which wake most of its apps:
 * `sys.boot_completed` is set before they go out. Only a wait: Android gives up on it when one
 * of its queues stays stuck behind a busy app, and then the test goes on.
 */
function settle(device: Device): void {
	const started = Date.now();
	let outcome = 'settled';
	try {
		run(
			tool('platform-tools/adb'),
			['-s', `emulator-${String(device.port)}`, 'shell', 'am', 'wait-for-broadcast-idle'],
			{ timeout: SETTLE_TIMEOUT }
		);
	} catch (error) {
		outcome = `didn't settle (${outputOf(error)})`;
	}
	const seconds = Math.round((Date.now() - started) / 1000);
	process.stdout.write(`the ${device.name} ${outcome} ${String(seconds)} s after booting\n`);
}

/** The WebView `device` runs, as Android's WebView service reports it. */
function webViewVersion(device: Device): string {
	const report = adbIfReady(device.port, 'shell', 'dumpsys', 'webviewupdate') ?? '';
	return /Current WebView package \(name, version\): \(([^)]*)\)/.exec(report)?.[1] ?? 'unknown';
}

/** Installs and starts the app on `device`, and checks it shows the home page. */
async function tryApp(device: Device, apk: string): Promise<void> {
	settle(device);
	process.stdout.write(`the ${device.name}'s WebView: ${webViewVersion(device)}\n`);
	adb(device.port, 'shell', 'cmd', 'connectivity', 'airplane-mode', 'enable');
	install(device, apk);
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
	// Without `-W`: waiting for the launch breaks the shell's pipe when the system is slow to answer.
	adb(
		device.port,
		...['shell', 'am', 'start', '-a', 'android.intent.action.MAIN'],
		...['-c', device.launcher, '-n', activity]
	);
	// The app's frame around the home page, read from the WebView's accessibility tree: its
	// navigation's Home entry (offline, the page itself says the catalog can't be reached).
	await waitFor(`the home page on the ${device.name}`, HOME_TIMEOUT, () => {
		const tree = screenTree(device.port);
		if (HOME_ENTRY.test(tree)) return true;
		// The welcome screen of a fresh installation (this release's data reset included) covers
		// everything and leaves the navigation inert, so the Home entry waits behind it: its first
		// steps end on Next, its last on Start watching. After a swipe, the WebView's accessibility
		// tree can still place Next where it was, over the first step's "Set up screen border",
		// whose setup a tap there opens: Done closes it, and the welcome screen goes on.
		if (
			tapButton(device, tree, 'Done') ||
			tapButton(device, tree, 'Next') ||
			tapButton(device, tree, 'Start watching')
		) {
			return false;
		}
		dismissNotResponding(device, tree);
		return false;
	});
	const processId = adbIfReady(device.port, 'shell', 'pidof', PACKAGE)?.trim() ?? '';
	if (processId === '') {
		throw new Error(`the app is not running on the ${device.name}`);
	}
	const crashes = adb(device.port, 'logcat', '-d', '-b', 'crash');
	if (crashes.includes(PACKAGE))
		throw new Error(`the app crashed on the ${device.name}:\n${crashes}`);
}

/**
 * Keeps what `device` shows and logged for a failure: a screenshot, the accessibility tree and
 * logcat's main, system and crash buffers.
 */
function keepDeviceState(device: Device): void {
	const log = adbIfReady(device.port, 'logcat', '-d', '-b', 'main,system,crash');
	if (log !== undefined) writeFileSync(join(LOG_FOLDER, `${device.name}-logcat.log`), log);
	writeFileSync(join(LOG_FOLDER, `${device.name}-screen.xml`), screenTree(device.port));
	try {
		const screenshot = execFileSync(
			tool('platform-tools/adb'),
			['-s', `emulator-${String(device.port)}`, 'exec-out', 'screencap', '-p'],
			{ stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 }
		);
		writeFileSync(join(LOG_FOLDER, `${device.name}-screen.png`), screenshot);
	} catch {
		// A device that can't answer keeps its log and tree only.
	}
}

/** Boots `device`, tries the app on it, and shuts it down. */
async function tryDevice(device: Device, apk: string, work: string): Promise<void> {
	const emulator = await boot(device, join(work, `avd-${device.name}`));
	try {
		await tryApp(device, apk);
		process.stdout.write(`the app shows its home page on the ${device.name}\n`);
	} catch (error) {
		keepDeviceState(device);
		throw error;
	} finally {
		await shutDown(device, emulator);
	}
}

rmSync(LOG_FOLDER, { recursive: true, force: true });
mkdirSync(LOG_FOLDER, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'stargazing-android-smoke-'));
try {
	const [givenApk] = process.argv.slice(2);
	if (givenApk !== undefined) run(join(buildTools(), 'apksigner'), ['verify', givenApk]);
	const apk = givenApk ?? signedApk(work);
	for (const device of DEVICES) {
		installPackages(device.image);
		checkAcceleration();
		await tryDevice(device, apk, work);
	}
} finally {
	rmSync(work, { recursive: true, force: true });
}
