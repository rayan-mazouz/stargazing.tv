/**
 * electron-builder's configuration: what the desktop packages hold, how each platform's are
 * made, and the Electron fuses flipped in every one (`AGENTS.md`, Distribution): the Windows
 * installer (NSIS, per user, x64 and arm64 in one file), the macOS `.dmg` (and the `.zip` only
 * the updater downloads), and the Linux `.deb` and `.rpm`, one file per architecture.
 * `scripts/package.ts` builds with it.
 *
 * Updates: the packages read their feeds from the app path's folder of the download bucket through
 * electron-updater's generic provider, whose URL the app sets at run time
 * (`src/main/download-origin.ts`). The publish configuration below only makes electron-builder
 * write `app-update.yml` and, on Linux, `package-type`, from which the updater knows to install a
 * `.deb` or an `.rpm`; it names the origin alone, never the app path. Differential downloads are off: the
 * bucket keeps only the latest release, so the previous version's block maps are never there.
 *
 * Signing: unsigned here; `scripts/package.ts --signed` (the release recipe) adds the self-signed
 * certificates (`signedConfiguration`). Windows updates are checked by their SHA-512 only, never by
 * publisher, since Windows doesn't trust a self-signed certificate.
 * @module
 */

import type { Configuration } from 'electron-builder';
import { DOWNLOAD_ORIGIN } from './src/main/download-origin.ts';

/** The name every package file starts with. */
const ARTIFACT = '${name}-${version}';

export const configuration: Configuration = {
	appId: 'tv.stargazing.app',
	productName: 'stargazing.tv',
	executableName: 'stargazing',
	directories: { app: 'dist', output: 'release', buildResources: 'build-resources' },
	asar: true,
	protocols: [{ name: 'stargazing.tv invite', schemes: ['stargazing'] }],
	publish: [{ provider: 'generic', url: DOWNLOAD_ORIGIN }],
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
		signAndEditExecutable: true,
		verifyUpdateCodeSignature: false
	},
	nsis: {
		artifactName: `${ARTIFACT}-windows-setup.\${ext}`,
		oneClick: true,
		perMachine: false,
		deleteAppDataOnUninstall: false,
		differentialPackage: false,
		shortcutName: 'stargazing.tv'
	},
	mac: {
		target: ['dmg', 'zip'],
		artifactName: `${ARTIFACT}-macos-\${arch}.\${ext}`,
		icon: 'icon-mac.png',
		category: 'public.app-category.entertainment',
		identity: null,
		// Hardened runtime only matters for Apple's notarization, which a self-signed certificate
		// can't get; without a team, it would also refuse to load Electron's own frameworks.
		hardenedRuntime: false,
		notarize: false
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

/**
 * The common name of the self-signed certificate macOS packages are signed with (its keychain is
 * set up by the release workflow; see `docs/architecture/releases.md`).
 */
const MAC_IDENTITY = 'stargazing.tv';

/**
 * The configuration of signed packages: every package signed, or the build fails. Windows takes
 * its certificate from `WIN_CSC_LINK` and `WIN_CSC_KEY_PASSWORD`, macOS from the keychain in
 * `CSC_KEYCHAIN`, as electron-builder reads them.
 */
export const signedConfiguration: Configuration = {
	...configuration,
	forceCodeSigning: true,
	mac: { ...configuration.mac, identity: MAC_IDENTITY }
};
