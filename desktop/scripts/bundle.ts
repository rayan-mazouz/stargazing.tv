/**
 * Bundles the shell's own code into `dist/`: the main process (an ES module) and the preload
 * (CommonJS, the only format a sandboxed preload can be), each by Vite with its dependencies,
 * and the `package.json` Electron reads. `build.ts` adds the app's files for a build; `dev.ts`
 * runs the shell against Vite's dev server without them.
 * @module
 */

import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as v from 'valibot';
import { build, type InlineConfig } from 'vite';

/** The desktop package's folder. */
const desktopFolder = fileURLToPath(new URL('..', import.meta.url));

/** The folder the shell is bundled into. */
export const distFolder = fileURLToPath(new URL('../dist/', import.meta.url));

/** The fields of `desktop/package.json` the built app's `package.json` carries. */
const manifestSchema = v.object({
	productName: v.string(),
	version: v.string(),
	description: v.string(),
	homepage: v.string(),
	author: v.string()
});

/**
 * Electron's Node version is far newer; this target only keeps the output plain modern
 * JavaScript, without transforms.
 */
const NODE_TARGET = 'node22';

/** The Vite configuration bundling the script `entry` into `dist/{folder}/{file}`. */
function bundle(entry: string, folder: string, file: string, format: 'es' | 'cjs'): InlineConfig {
	return {
		configFile: false,
		root: desktopFolder,
		logLevel: 'warn',
		ssr: { noExternal: true, target: 'node' },
		build: {
			ssr: entry,
			outDir: `dist/${folder}`,
			emptyOutDir: true,
			target: NODE_TARGET,
			minify: false,
			rolldownOptions: { external: ['electron'], output: { format, entryFileNames: file } }
		}
	};
}

/** Empties `dist/` and bundles the main process, the preload and the `package.json` into it. */
export async function bundleShell(): Promise<void> {
	rmSync(distFolder, { recursive: true, force: true });
	await build(bundle('src/main/index.ts', 'main', 'index.js', 'es'));
	await build(bundle('src/preload/index.ts', 'preload', 'index.cjs', 'cjs'));
	const manifest = v.parse(
		manifestSchema,
		JSON.parse(readFileSync(`${desktopFolder}package.json`, 'utf8'))
	);
	const packageJson = {
		name: 'stargazing',
		...manifest,
		// Linux matches the running window to the app's launcher by this name (its WM_CLASS).
		desktopName: 'stargazing.desktop',
		type: 'module',
		main: 'main/index.js'
	};
	mkdirSync(distFolder, { recursive: true });
	writeFileSync(`${distFolder}package.json`, `${JSON.stringify(packageJson, null, '\t')}\n`);
}
