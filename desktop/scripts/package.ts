/**
 * Packages the desktop app built in `dist/` (`scripts/build.ts`) with electron-builder, for the
 * platforms named on the command line (`linux`, `windows`, `mac`), into `release/`, for x64 and
 * arm64: in one installer on Windows (NSIS installs the right one), as separate files elsewhere.
 *
 * Run by `just package-desktop`, which picks the platforms the machine can build (on Linux, in
 * electron-builder's Docker image, which has Wine for the Windows packages and rpm). With
 * `--signed` (the release recipe), every package is signed with the project's self-signed
 * certificates, and a missing certificate stops the build before anything is packaged.
 * @module
 */

import { existsSync } from 'node:fs';
import { Arch, Platform, build } from 'electron-builder';
import { configuration, signedConfiguration } from '../electron-builder.config.ts';

/** electron-builder's platform for each name the command line takes. */
const PLATFORMS = { linux: Platform.LINUX, windows: Platform.WINDOWS, mac: Platform.MAC } as const;

/** The architectures every platform is packaged for. */
const ARCHITECTURES = [Arch.x64, Arch.arm64] as const;

/** Whether `name` is a platform this script packages. */
function isPlatformName(name: string): name is keyof typeof PLATFORMS {
	return Object.hasOwn(PLATFORMS, name);
}

/** The variables each platform's signing needs (see `docs/architecture/releases.md`). */
const SIGNING_VARIABLES: Readonly<Record<keyof typeof PLATFORMS, readonly string[]>> = {
	linux: [],
	windows: ['WIN_CSC_LINK', 'WIN_CSC_KEY_PASSWORD'],
	mac: ['CSC_KEYCHAIN']
};

const commandLine = process.argv.slice(2);
const signed = commandLine.includes('--signed');
const names = commandLine.filter((argument) => argument !== '--signed');
if (names.length === 0 || !names.every(isPlatformName)) {
	throw new Error(`usage: package.ts [--signed] <${Object.keys(PLATFORMS).join('|')}>...`);
}
if (signed) {
	const missing = names.flatMap((name) =>
		SIGNING_VARIABLES[name].filter((variable) => (process.env[variable] ?? '') === '')
	);
	if (missing.length > 0) {
		throw new Error(
			`Signed packages need ${missing.join(', ')} (see docs/architecture/releases.md)`
		);
	}
	// A release's packages update themselves: the bundle must hold the app path.
	if (!existsSync(new URL('../dist/download.json', import.meta.url))) {
		throw new Error(
			'Signed packages need DOWNLOAD_APP_PATH when the app is built (see docs/architecture/releases.md)'
		);
	}
}

const projectDir = new URL('..', import.meta.url).pathname;
for (const name of names) {
	// Windows takes every architecture in one build, which makes one installer holding them all.
	const builds =
		name === 'windows' ? [ARCHITECTURES] : ARCHITECTURES.map((architecture) => [architecture]);
	for (const buildArchitectures of builds) {
		await build({
			projectDir,
			config: signed ? signedConfiguration : configuration,
			targets: PLATFORMS[name].createTarget(undefined, ...buildArchitectures),
			publish: 'never'
		});
	}
}
