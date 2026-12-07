/**
 * electron-builder's configuration: what the desktop packages hold, how each platform's are
 * made, and the Electron fuses flipped in every one (`AGENTS.md`, Distribution): the Windows
 * installer (NSIS, per user, x64 and arm64 in one file), the macOS `.dmg` (and the `.zip` only
 * the updater downloads), and the Linux `.deb` and `.rpm`, one file per architecture.
 * `scripts/package.ts` builds with it.
 *
 * Packages are unsigned for now; signing (and updates) come with milestone M9.
 * @module
 */

import type { Configuration } from 'electron-builder';

/** The name every package file starts with. */
const ARTIFACT = '${name}-${version}';

export const configuration: Configuration = {
	appId: 'tv.stargazing.app',
	productName: 'stargazing.tv',
	executableName: 'stargazing',
	directories: { app: 'dist', output: 'release', buildResources: 'build-resources' },
	asar: true,
	protocols: [{ name: 'stargazing.tv invite', schemes: ['stargazing'] }],
	electronFuses: {
		runAsNode: false,
		enableNodeOptionsEnvironmentVariable: false,
		enableNodeCliInspectArguments: false,
		enableEmbeddedAsarIntegrityValidation: true,
		onlyLoadAppFromAsar: true,
		enableCookieEncryption: true,
		grantFileProtocolExtraPrivileges: false,
		// Flipping fuses breaks the ad hoc signature Apple silicon requires; this restores it.
		resetAdHocDarwinSignature: true
	},
	win: {
		target: ['nsis'],
		icon: 'icon.png',
		signAndEditExecutable: true
	},
	nsis: {
		artifactName: `${ARTIFACT}-windows-setup.\${ext}`,
		oneClick: true,
		perMachine: false,
		deleteAppDataOnUninstall: false,
		shortcutName: 'stargazing.tv'
	},
	mac: {
		target: ['dmg', 'zip'],
		artifactName: `${ARTIFACT}-macos-\${arch}.\${ext}`,
		icon: 'icon-mac.png',
		category: 'public.app-category.entertainment',
		identity: null
	},
	linux: {
		target: ['deb', 'rpm'],
		artifactName: `${ARTIFACT}-linux-\${arch}.\${ext}`,
		icon: 'icon.png',
		category: 'AudioVideo',
		synopsis: 'Movies, series and anime, free, with no account.',
		maintainer: 'stargazing.tv',
		syncDesktopName: true
	}
};
