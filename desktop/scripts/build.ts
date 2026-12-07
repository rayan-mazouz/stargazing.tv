/**
 * Builds the desktop app into `dist/`, the folder electron-builder packages and the end-to-end
 * suite launches: the shell's bundles (`bundle.ts`) and a copy of the app's production build
 * (`app/build`, which `just build` makes first) in `dist/app/`.
 *
 * Run through `just build-desktop`.
 * @module
 */

import { cpSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { bundleShell, distFolder } from './bundle.ts';

const appBuildFolder = fileURLToPath(new URL('../../app/build/', import.meta.url));

if (!existsSync(`${appBuildFolder}index.html`)) {
	throw new Error('app/build has no index.html: build the app first (just build)');
}
await bundleShell();
cpSync(appBuildFolder, `${distFolder}app`, { recursive: true });
