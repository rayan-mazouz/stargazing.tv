/**
 * The release manifest, `release.json`: what a release of the app holds (its version, and every
 * build with its platform, architecture, kind, file, size and SHA-256), as the release recipe
 * uploads it with the builds and the website's build reads it. This module owns its format
 * (name, version 0, schema) and its validation; `docs/architecture/website.md` documents it.
 *
 * Every build file is a release asset of the releases repository, under the release's tag
 * (`v{release}`): the website builds each download link from the repository, the tag and the
 * validated file name (see `download-url.ts`), never from a URL found in the manifest.
 * @module
 */

import * as v from 'valibot';

/** The manifest's format name. */
export const RELEASE_MANIFEST_FORMAT = 'stargazing-release';

/** The one version of the format this website reads (and the release recipe writes). */
export const RELEASE_MANIFEST_VERSION = 0;

/** The manifest's file name: a release asset of every release, next to the builds. */
export const RELEASE_MANIFEST_FILE_NAME = 'release.json';

/** GitHub's limit on one release asset, 2 GiB: a larger size can't be true. */
const MAX_BUILD_SIZE = 2 * 1024 ** 3;

/** The most builds a release holds: every platform, architecture and kind, with room. */
const MAX_BUILDS = 32;

/**
 * Each kind of build of each platform: its file's extension, and the architectures it comes in.
 * The Windows installer holds both architectures (it installs the right one), and the APK serves
 * every processor (the app has no native code of its own): their architecture is `universal`.
 */
export const BUILD_KINDS = {
	windows: {
		installer: { extension: '.exe', architectures: ['universal'] },
		portable: { extension: '.exe', architectures: ['x64', 'arm64'] }
	},
	macos: {
		installer: { extension: '.dmg', architectures: ['x64', 'arm64'] },
		portable: { extension: '.zip', architectures: ['x64', 'arm64'] }
	},
	linux: {
		deb: { extension: '.deb', architectures: ['x64', 'arm64'] },
		rpm: { extension: '.rpm', architectures: ['x64', 'arm64'] },
		appimage: { extension: '.AppImage', architectures: ['x64', 'arm64'] }
	},
	android: {
		apk: { extension: '.apk', architectures: ['universal'] }
	}
} as const;

type BuildKinds = typeof BUILD_KINDS;

/** A platform the app is built for. */
export type Platform = keyof BuildKinds;

/** A platform and one of its kinds of build. */
type PlatformKind = {
	[P in Platform]: { readonly platform: P; readonly kind: keyof BuildKinds[P] };
}[Platform];

/** What a kind of build of a platform is: its extension and its architectures. */
function kindOf(build: PlatformKind): {
	readonly extension: string;
	readonly architectures: readonly string[];
} {
	switch (build.platform) {
		case 'windows':
			return BUILD_KINDS.windows[build.kind];
		case 'macos':
			return BUILD_KINDS.macos[build.kind];
		case 'linux':
			return BUILD_KINDS.linux[build.kind];
		case 'android':
			return BUILD_KINDS.android[build.kind];
		default: {
			const unknown: never = build;
			return unknown;
		}
	}
}

/** A version number: `major.minor.patch`, without leading zeros. */
const releaseVersionSchema = v.pipe(
	v.string(),
	v.regex(
		/^(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})$/,
		'expected major.minor.patch'
	)
);

/**
 * A build's file name: letters, digits, dots, dashes and underscores, so it is safe in a URL
 * path and on every file system as it is.
 */
const fileNameSchema = v.pipe(
	v.string(),
	v.regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/, 'expected a plain file name')
);

const fileFields = {
	architecture: v.picklist(['x64', 'arm64', 'universal']),
	file: fileNameSchema,
	size: v.pipe(v.number(), v.safeInteger(), v.minValue(1), v.maxValue(MAX_BUILD_SIZE)),
	sha256: v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/, 'expected 64 lower-case hex digits'))
};

const buildSchema = v.pipe(
	v.variant('platform', [
		v.strictObject({
			platform: v.literal('windows'),
			kind: v.picklist(['installer', 'portable']),
			...fileFields
		}),
		v.strictObject({
			platform: v.literal('macos'),
			kind: v.picklist(['installer', 'portable']),
			...fileFields
		}),
		v.strictObject({
			platform: v.literal('linux'),
			kind: v.picklist(['deb', 'rpm', 'appimage']),
			...fileFields
		}),
		v.strictObject({ platform: v.literal('android'), kind: v.literal('apk'), ...fileFields })
	]),
	v.check(
		(build) => kindOf(build).architectures.includes(build.architecture),
		'expected an architecture this kind of build comes in'
	),
	v.check(
		(build) => build.file.endsWith(kindOf(build).extension),
		"expected the file's extension to match its kind"
	)
);

/** One build of a release: a file to download for one platform, architecture and kind. */
export type ReleaseBuild = v.InferOutput<typeof buildSchema>;

/** The architecture of a build. */
export type Architecture = ReleaseBuild['architecture'];

/** What identifies a build in a release: two builds may not share it. */
function buildKey(build: ReleaseBuild): string {
	return `${build.platform}/${build.architecture}/${build.kind}`;
}

const manifestSchema = v.strictObject({
	format: v.literal(RELEASE_MANIFEST_FORMAT),
	version: v.literal(RELEASE_MANIFEST_VERSION),
	release: releaseVersionSchema,
	builds: v.pipe(
		v.array(buildSchema),
		v.minLength(1, 'expected at least one build'),
		v.maxLength(MAX_BUILDS, `expected at most ${String(MAX_BUILDS)} builds`),
		v.check(
			(builds) => new Set(builds.map(buildKey)).size === builds.length,
			'expected one build per platform, architecture and kind'
		),
		v.check(
			(builds) => new Set(builds.map((build) => build.file)).size === builds.length,
			'expected a different file for every build'
		)
	)
});

/** A validated release manifest. */
export type ReleaseManifest = v.InferOutput<typeof manifestSchema>;

/** The result of {@link parseReleaseManifest}: the manifest, or why it was refused. */
export type ReleaseManifestResult =
	| { readonly ok: true; readonly value: ReleaseManifest }
	| { readonly ok: false; readonly error: string };

const headerSchema = v.object({ format: v.unknown(), version: v.unknown() });

/**
 * Validates a parsed manifest file in full. Another format, or another version of this one, is
 * refused with a message naming both versions; any other problem names the field at fault.
 */
export function parseReleaseManifest(value: unknown): ReleaseManifestResult {
	const header = v.safeParse(headerSchema, value);
	if (!header.success) return { ok: false, error: 'the release manifest is not an object' };
	if (header.output.format !== RELEASE_MANIFEST_FORMAT) {
		return { ok: false, error: `the file is not a ${RELEASE_MANIFEST_FORMAT} manifest` };
	}
	if (header.output.version !== RELEASE_MANIFEST_VERSION) {
		return {
			ok: false,
			error: `release manifest version ${JSON.stringify(header.output.version)} is not supported: this website reads version ${String(RELEASE_MANIFEST_VERSION)}`
		};
	}
	const result = v.safeParse(manifestSchema, value);
	if (!result.success) {
		const problems = result.issues.map(
			(issue) => `${v.getDotPath(issue) ?? 'manifest'}: ${issue.message}`
		);
		return { ok: false, error: `invalid release manifest:\n${problems.join('\n')}` };
	}
	return { ok: true, value: result.output };
}
