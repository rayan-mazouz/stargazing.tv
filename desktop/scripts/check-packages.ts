/**
 * Checks the desktop packages `scripts/package.ts` made in `release/`, without running them (CI
 * runs no arm64 machine): each platform packaged here has its package files, named exactly as the
 * release recipe publishes them and its update feeds list them (`releaseFileNames`, for the app's
 * version), and the executable of each architecture's build is one for that processor, read from
 * its header (ELF on Linux, PE on Windows, Mach-O on macOS). A renamed package would fail the
 * release instead of the pull request that renamed it, and a cross-compiled build that silently
 * held the wrong binary would install and never start.
 *
 * Run by `just package-desktop`, after packaging, with the platforms it packaged.
 * @module
 */

import {
	closeSync,
	existsSync,
	openSync,
	readFileSync,
	readSync,
	readdirSync,
	statSync
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { versionSchema } from '@stargazing/releases/version';
import * as v from 'valibot';
import { releaseFileNames, type ReleaseFileRole } from '../../scripts/release/release-files.ts';

/** The architectures every platform is packaged for. */
type Architecture = 'x64' | 'arm64';

/** What a platform's packaging leaves in `release/`. */
interface PlatformPackages {
	/** The package files, by their role in a release. */
	readonly files: readonly ReleaseFileRole[];
	/**
	 * Each architecture's executable, in the folder electron-builder unpacked its build into; or
	 * the folder holding it alone (macOS's `Contents/MacOS`).
	 */
	readonly executables: Readonly<Record<Architecture, string>>;
	/** The processor an executable is for, from its first bytes. */
	readonly architectureOf: (header: Buffer) => Architecture | undefined;
}

const releaseFolder = fileURLToPath(new URL('../release/', import.meta.url));

/** An ELF executable's processor (`e_machine`, at byte 18, little-endian on both). */
function elfArchitecture(header: Buffer): Architecture | undefined {
	if (header.readUInt32BE(0) !== 0x7f454c46) return undefined;
	const machine = header.readUInt16LE(18);
	if (machine === 0x3e) return 'x64';
	if (machine === 0xb7) return 'arm64';
	return undefined;
}

/** A PE executable's processor (the COFF header's `Machine`, after the `PE\0\0` signature). */
function peArchitecture(header: Buffer): Architecture | undefined {
	if (header.toString('latin1', 0, 2) !== 'MZ') return undefined;
	const signatureAt = header.readUInt32LE(0x3c);
	if (signatureAt + 6 > header.length || header.readUInt32BE(signatureAt) !== 0x50450000) {
		return undefined;
	}
	const machine = header.readUInt16LE(signatureAt + 4);
	if (machine === 0x8664) return 'x64';
	if (machine === 0xaa64) return 'arm64';
	return undefined;
}

/** A thin Mach-O executable's processor (`cputype`, after the 64-bit magic). */
function machOArchitecture(header: Buffer): Architecture | undefined {
	if (header.readUInt32LE(0) !== 0xfeedfacf) return undefined;
	const cpu = header.readUInt32LE(4);
	if (cpu === 0x01000007) return 'x64';
	if (cpu === 0x0100000c) return 'arm64';
	return undefined;
}

/** The folder of the macOS app's executable, in the folder electron-builder unpacked it into. */
function macExecutables(folder: string): string {
	return join(folder, 'stargazing.tv.app', 'Contents', 'MacOS');
}

const PLATFORMS: Readonly<Record<string, PlatformPackages>> = {
	linux: {
		files: [
			'linuxDebX64',
			'linuxDebArm64',
			'linuxRpmX64',
			'linuxRpmArm64',
			'linuxAppImageX64',
			'linuxAppImageArm64'
		],
		executables: {
			x64: join('linux-unpacked', 'stargazing'),
			arm64: join('linux-arm64-unpacked', 'stargazing')
		},
		architectureOf: elfArchitecture
	},
	windows: {
		files: ['windowsInstaller'],
		executables: {
			x64: join('win-unpacked', 'stargazing.exe'),
			arm64: join('win-arm64-unpacked', 'stargazing.exe')
		},
		architectureOf: peArchitecture
	},
	mac: {
		files: ['macosDiskImageX64', 'macosDiskImageArm64', 'macosZipX64', 'macosZipArm64'],
		executables: { x64: macExecutables('mac'), arm64: macExecutables('mac-arm64') },
		architectureOf: machOArchitecture
	}
};

/** The first 4 KiB of `path`, which hold every header read here. */
function headerOf(path: string): Buffer {
	const header = Buffer.alloc(4096);
	const file = openSync(path, 'r');
	try {
		return header.subarray(0, readSync(file, header, 0, header.length, 0));
	} finally {
		closeSync(file);
	}
}

/** The one file in `folder`, or `undefined` when it holds none or several. */
function onlyFileIn(folder: string): string | undefined {
	const [only, ...others] = readdirSync(folder);
	return only === undefined || others.length > 0 ? undefined : join(folder, only);
}

/** What is wrong with the packages of `name`, as messages. */
function problemsOf(name: string, packages: PlatformPackages): string[] {
	const problems: string[] = [];
	for (const role of packages.files) {
		const file = fileNames[role];
		if (!existsSync(join(releaseFolder, file))) problems.push(`${name}: no ${file}`);
	}
	for (const [expected, executable] of Object.entries(packages.executables)) {
		const found = join(releaseFolder, executable);
		const path = existsSync(found) && statSync(found).isDirectory() ? onlyFileIn(found) : found;
		if (path === undefined || !existsSync(path)) {
			problems.push(`${name} ${expected}: no ${executable}`);
			continue;
		}
		const actual = packages.architectureOf(headerOf(path));
		if (actual !== expected) {
			problems.push(
				`${name} ${expected}: ${executable} is for ${actual ?? 'an unknown processor'}`
			);
		}
	}
	return problems;
}

/** The app's version, every build's (`app/package.json`). */
const { version } = v.parse(
	v.object({ version: versionSchema }),
	JSON.parse(readFileSync(new URL('../../app/package.json', import.meta.url), 'utf8'))
);
const fileNames = releaseFileNames(version);

const names = process.argv.slice(2);
const unknown = names.filter((name) => !Object.hasOwn(PLATFORMS, name));
if (names.length === 0 || unknown.length > 0) {
	throw new Error(`usage: check-packages.ts <${Object.keys(PLATFORMS).join('|')}>...`);
}
const problems = names.flatMap((name) => {
	const packages = PLATFORMS[name];
	return packages === undefined ? [] : problemsOf(name, packages);
});
if (problems.length > 0) {
	process.stderr.write(`${problems.join('\n')}\n`);
	process.exit(1);
}
process.stdout.write(`desktop packages checked: ${names.join(', ')}\n`);
