/**
 * Bundles the shell's own code into `dist/`: the main process (an ES module) and the preload
 * (CommonJS, the only format a sandboxed preload can be), each by Vite with its dependencies,
 * the `package.json` Electron and electron-builder read, with the app's version, and the window's
 * icon (`icon.png`, which Linux shows where no installed launcher names the window). With
 * `DOWNLOAD_APP_PATH` set (the release's build), it also writes the app path, validated, into
 * `download.json`, where the updater finds its feeds (`src/main/download-origin.ts`); a build
 * without it has no updates. `build.ts` adds the app's files for a build; `dev.ts`
 * runs the shell against Vite's dev server without them.
 * @module
 */

import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { WINDOW_ICON_FILE } from '../src/main/window-icon.ts';
import { appPathSchema } from '@stargazing/releases/app-path';
import { versionSchema } from '@stargazing/releases/version';
import * as v from 'valibot';
import { build, type InlineConfig } from 'vite';

/** The desktop package's folder. */
const desktopFolder = fileURLToPath(new URL('..', import.meta.url));

/** The folder the shell is bundled into. */
export const distFolder = fileURLToPath(new URL('../dist/', import.meta.url));

/** The folder of the end-to-end suite's build: the shell, with the app's end-to-end build. */
export const endToEndDistFolder = fileURLToPath(new URL('../dist-e2e/', import.meta.url));

/** The fields of `desktop/package.json` the built app's `package.json` carries. */
const manifestSchema = v.object({
	productName: v.string(),
	description: v.string(),
	homepage: v.string(),
	author: v.string()
});

/**
 * The app's version, from `app/package.json`: the one source of every build's version, which the
 * release recipe sets (`scripts/release/release.ts set-version`).
 */
const appManifestSchema = v.object({ version: versionSchema });

/**
 * Electron's Node version is far newer; this target only keeps the output plain modern
 * JavaScript, without transforms.
 */
const NODE_TARGET = 'node22';

/** The Vite configuration bundling the script `entry` into `{target}{folder}/{file}`. */
function bundle(
	target: string,
	entry: string,
	folder: string,
	file: string,
	format: 'es' | 'cjs'
): InlineConfig {
	return {
		configFile: false,
		root: desktopFolder,
		logLevel: 'warn',
		ssr: { noExternal: true, target: 'node' },
		build: {
			ssr: entry,
			outDir: `${target}${folder}`,
			emptyOutDir: true,
			target: NODE_TARGET,
			minify: false,
			rolldownOptions: { external: ['electron'], output: { format, entryFileNames: file } }
		}
	};
}

/**
 * Empties `target` (`dist/` by default) and bundles the main process, the preload, the
 * `package.json` and the window's icon into it.
 */
export async function bundleShell(target = distFolder): Promise<void> {
	rmSync(target, { recursive: true, force: true });
	await build(bundle(target, 'src/main/index.ts', 'main', 'index.js', 'es'));
	await build(bundle(target, 'src/preload/index.ts', 'preload', 'index.cjs', 'cjs'));
	const manifest = v.parse(
		manifestSchema,
		JSON.parse(readFileSync(`${desktopFolder}package.json`, 'utf8'))
	);
	const { version } = v.parse(
		appManifestSchema,
		JSON.parse(readFileSync(`${desktopFolder}../app/package.json`, 'utf8'))
	);
	const packageJson = {
		name: 'stargazing',
		...manifest,
		version,
		// Linux matches the running window to the app's launcher by this name (its WM_CLASS).
		desktopName: 'stargazing.desktop',
		type: 'module',
		main: 'main/index.js'
	};
	mkdirSync(target, { recursive: true });
	writeFileSync(`${target}package.json`, `${JSON.stringify(packageJson, null, '\t')}\n`);
	copyFileSync(`${desktopFolder}build-resources/icon.png`, `${target}${WINDOW_ICON_FILE}`);
	const appPath = process.env['DOWNLOAD_APP_PATH'];
	if (appPath !== undefined && appPath !== '') {
		// Never v.parse: its error would print the secret it refused.
		if (!v.is(appPathSchema, appPath)) {
			throw new Error('DOWNLOAD_APP_PATH is not an app path (32 to 128 letters, digits, - or _)');
		}
		const download = { appPath };
		writeFileSync(`${target}download.json`, `${JSON.stringify(download)}\n`);
	}
}
