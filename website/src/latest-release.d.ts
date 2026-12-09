/**
 * The type of the virtual module the latest-release plugin serves
 * (`#lib/releases/latest-release-plugin.ts`).
 * @module
 */

declare module 'virtual:latest-release' {
	import type { ReleaseManifest } from '@stargazing/releases/release-manifest';

	/** The latest release, validated when the website was built; `undefined` before the first. */
	export const latestRelease: ReleaseManifest | undefined;
}
