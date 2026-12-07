/**
 * A Vite plugin that gives the website the latest release, read and validated when the website
 * is built: the virtual module `virtual:latest-release` exports `latestRelease`, the release
 * manifest (see `release-manifest.ts`), or `undefined` before the first release. The pages
 * import it like any module, so the release is part of the built pages and scripts: nothing is
 * fetched when someone visits. The client build also gets `_redirects`, the short links and
 * invite rules generated from the same release (see `redirects.ts`).
 *
 * The manifest comes from the releases repository's latest release on GitHub
 * (`github-release.ts`), or, for tests and the development server, from a file
 * (`RELEASE_MANIFEST`; see `vite.config.ts`). A manifest that can't be read or isn't valid stops
 * the build: a download page must never list a build that isn't there.
 * @module
 */

import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import type { ReleasesRepository } from '#lib/configuration/website-configuration.ts';
import { latestReleaseFromGitHub } from './github-release.ts';
import { redirectsFile } from './redirects.ts';
import { parseReleaseManifest, type ReleaseManifest } from './release-manifest.ts';

/** The virtual module's name, as the pages import it. */
const MODULE_ID = 'virtual:latest-release';

/** Its resolved id: the `\0` prefix keeps other plugins from treating it as a file. */
const RESOLVED_ID = `\0${MODULE_ID}`;

/** Where the plugin reads the latest release from. */
export type LatestReleaseSource =
	/** The releases repository's latest release, with CI's token when there is one. */
	| {
			readonly from: 'github';
			readonly repository: ReleasesRepository;
			readonly token: string | undefined;
	  }
	/** A manifest file: a test fixture, or a release being previewed. */
	| { readonly from: 'file'; readonly path: string };

/**
 * Reads and validates the manifest at `path`.
 *
 * @throws {Error} When the file can't be read or parsed, or isn't a valid manifest. This only
 * runs at build time, where a bad manifest must stop the build.
 */
function readReleaseManifest(path: string): ReleaseManifest {
	const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
	const result = parseReleaseManifest(parsed);
	if (!result.ok) throw new Error(`${path}: ${result.error}`);
	return result.value;
}

/**
 * The latest release from `source`, or `undefined` before the first.
 *
 * @throws {Error} When it can't be read or validated (see `github-release.ts`).
 */
async function latestRelease(source: LatestReleaseSource): Promise<ReleaseManifest | undefined> {
	switch (source.from) {
		case 'file':
			return readReleaseManifest(source.path);
		case 'github': {
			const result = await latestReleaseFromGitHub(source.repository, source.token);
			if (!result.ok) throw new Error(`The latest release can't be read: ${result.error}`);
			return result.value;
		}
		default: {
			const unknown: never = source;
			return unknown;
		}
	}
}

/**
 * The plugin, serving the latest release from `source`; the short links point into `repository`.
 */
export function latestReleasePlugin(
	source: LatestReleaseSource,
	repository: ReleasesRepository
): Plugin {
	let release: Promise<ReleaseManifest | undefined> | undefined;
	return {
		name: 'stargazing-latest-release',
		async generateBundle() {
			// The client build's output is what the adapter copies to the site's root.
			if (this.environment.name !== 'client') return;
			const value =
				source.from === 'file'
					? await latestRelease(source)
					: await (release ??= latestRelease(source));
			this.emitFile({
				type: 'asset',
				fileName: '_redirects',
				source: redirectsFile(value, repository)
			});
		},
		resolveId(id) {
			return id === MODULE_ID ? RESOLVED_ID : undefined;
		},
		async load(id) {
			if (id !== RESOLVED_ID) return undefined;
			if (source.from === 'file') this.addWatchFile(source.path);
			// GitHub is asked once per build (its server and client parts both load the module); a
			// file is read again each time, so the development server follows its changes.
			const value =
				source.from === 'file'
					? await latestRelease(source)
					: await (release ??= latestRelease(source));
			return `export const latestRelease = ${value === undefined ? 'undefined' : JSON.stringify(value)};`;
		}
	};
}
