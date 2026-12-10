/**
 * Packages the desktop app built in `dist/` (`scripts/build.ts`) with electron-builder, for the
 * platforms named on the command line (`linux`, `windows`, `mac`), into `release/`, for x64 and
 * arm64: in one installer on Windows (NSIS installs the right one), as separate files elsewhere.
 * Each Linux package is made in a build of its own (`LINUX_TARGETS`), so each holds the
 * `package-type` of its own kind, and the AppImage none.
 *
 * Run by `just package-desktop`, which picks the platforms the machine can build (on Linux, in
 * electron-builder's Docker image, which has Wine for the Windows packages and rpm). With
 * `--signed` (the release recipe), every package is signed with the project's self-signed
 * certificates: Windows's read from the repository's `signing/` folder
 * (`@stargazing/releases/signing`), macOS's from the keychain the release sets up
 * (`CSC_KEYCHAIN`); a missing one stops the build before anything is packaged.
 * @module
 */

import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
	maskInGitHubActions,
	readSigning,
	signingPasswords,
	signingVariables
} from '@stargazing/releases/signing';
import { Arch, Platform, build } from 'electron-builder';
import { configuration, LINUX_TARGETS, signedConfiguration } from '../electron-builder.config.ts';

/** electron-builder's platform for each name the command line takes. */
const PLATFORMS = { linux: Platform.LINUX, windows: Platform.WINDOWS, mac: Platform.MAC } as const;

/** The architectures every platform is packaged for. */
const ARCHITECTURES = [Arch.x64, Arch.arm64] as const;

/** Whether `name` is a platform this script packages. */
function isPlatformName(name: string): name is keyof typeof PLATFORMS {
	return Object.hasOwn(PLATFORMS, name);
}

/** The repository's signing folder (`signing/README.md`). */
const SIGNING_FOLDER = fileURLToPath(new URL('../../signing', import.meta.url));

const commandLine = process.argv.slice(2);
const signed = commandLine.includes('--signed');
const names = commandLine.filter((argument) => argument !== '--signed');
if (names.length === 0 || !names.every(isPlatformName)) {
	throw new Error(`usage: package.ts [--signed] <${Object.keys(PLATFORMS).join('|')}>...`);
}
if (signed) {
	if (names.includes('windows')) {
		const signing = readSigning(SIGNING_FOLDER);
		if (!signing.ok) throw new Error(`Signed Windows packages need signing/: ${signing.error}`);
		maskInGitHubActions(signingPasswords(signing.value, 'windows'));
		// electron-builder reads its Windows certificate from these.
		Object.assign(process.env, signingVariables(signing.value, 'windows', SIGNING_FOLDER));
	}
	if (names.includes('mac') && (process.env['CSC_KEYCHAIN'] ?? '') === '') {
		throw new Error(
			'Signed macOS packages need CSC_KEYCHAIN, the keychain holding the certificate (see docs/architecture/releases.md)'
		);
	}
	// A release's packages update themselves: the bundle must hold the app path.
	if (!existsSync(new URL('../dist/download.json', import.meta.url))) {
		throw new Error(
			'Signed packages need DOWNLOAD_APP_PATH when the app is built (see docs/architecture/releases.md)'
		);
	}
}

/**
 * One electron-builder build: the target it makes (the configuration's when unnamed), and for
 * which architectures.
 */
interface PackageBuild {
	readonly target: string | undefined;
	readonly architectures: readonly Arch[];
}

/** The builds that package platform `name`. */
function buildsOf(name: keyof typeof PLATFORMS): readonly PackageBuild[] {
	switch (name) {
		case 'windows':
			// Every architecture in one build, which makes one installer holding them all.
			return [{ target: undefined, architectures: ARCHITECTURES }];
		case 'linux':
			return ARCHITECTURES.flatMap((architecture) =>
				LINUX_TARGETS.map((target) => ({ target, architectures: [architecture] }))
			);
		case 'mac':
			return ARCHITECTURES.map((architecture) => ({
				target: undefined,
				architectures: [architecture]
			}));
		default: {
			const unknown: never = name;
			return unknown;
		}
	}
}

const projectDir = new URL('..', import.meta.url).pathname;
for (const name of names) {
	for (const { target, architectures } of buildsOf(name)) {
		await build({
			projectDir,
			config: signed ? signedConfiguration : configuration,
			targets: PLATFORMS[name].createTarget(target, ...architectures),
			publish: 'never'
		});
	}
}
