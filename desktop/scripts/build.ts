/**
 * Builds the desktop app into `dist/`, the folder electron-builder packages: the shell's bundles
 * (`bundle.ts`) and a copy of the app's production build (`app/build`, which `just build` makes
 * first) in `dist/app/`. With `--end-to-end`, builds the end-to-end suite's app into `dist-e2e/`
 * instead, from the app's end-to-end build (`app/build-e2e`, which `just build-e2e` makes).
 *
 * Run through `just build-desktop` and `just build-desktop-e2e`.
 * @module
 */

import { cpSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { bundleShell, distFolder, endToEndDistFolder } from './bundle.ts';

const endToEnd = process.argv.includes('--end-to-end');
const appBuild = endToEnd ? 'build-e2e' : 'build';
const target = endToEnd ? endToEndDistFolder : distFolder;
const appBuildFolder = fileURLToPath(new URL(`../../app/${appBuild}/`, import.meta.url));

if (!existsSync(`${appBuildFolder}index.html`)) {
	throw new Error(`app/${appBuild} has no index.html: build the app first`);
}
await bundleShell(target);
cpSync(appBuildFolder, `${target}app`, { recursive: true });
