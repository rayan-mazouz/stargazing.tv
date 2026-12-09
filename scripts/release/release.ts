/**
 * The release recipe's steps (`AGENTS.md`, Distribution and updates; run by
 * `.github/workflows/release.yml` through `just`):
 *
 *   node scripts/release/release.ts check <version>                    refuse a version not greater than the published one
 *   node scripts/release/release.ts set-version <version>              make it every build's version (app/package.json)
 *   node scripts/release/release.ts stage <version> <folder> <target>  lay out the release in <target> as the bucket will hold it
 *   node scripts/release/release.ts publish <version> <folder>         upload the release whose packages are in <folder>
 *   node scripts/release/release.ts delete-older <version> <kept>      delete every release's files but <version>'s and <kept>'s
 *
 * Every release file lives under the app path (`DOWNLOAD_APP_PATH`, a secret: never printed,
 * `packages/releases/src/app-path.ts`, and masked in any error, `masked-errors.ts`). A version
 * must be greater than every version the bucket names, in `release.json` or in a feed: a
 * release that failed after its feeds reached the apps has used its version. `stage` measures
 * every package (size, SHA-256, SHA-512) and writes the release manifest and the feeds next to
 * them (the update test serves that folder). `publish` checks the version again, stages the
 * release, and uploads in the order that keeps the bucket consistent: the new version's files,
 * then the feeds and `release.json` (so no document names a file that isn't there yet), then
 * purges those documents and the version's files from the edge cache (a failed release may have
 * left other files under the same keys). Before uploading, it notes the versions whose files must
 * outlive the release (`kept-releases.ts`: the release it replaces, and every version a feed
 * names). Once `release.json` is uploaded, the release is published: `publish` says so in the
 * step's output (`kept=<versions>` and `published=<version>`, read by the cleanup step and the
 * jobs that tag it) even if the purge then fails. `delete-older <version> <kept>` runs right
 * after, with the `kept` that `publish` gave, and deletes nothing unless the bucket still
 * publishes `<version>`. Every step but `set-version` needs
 * `DOWNLOAD_APP_PATH`; `publish` and `delete-older` also need `CLOUDFLARE_API_TOKEN` and
 * `CLOUDFLARE_ACCOUNT_ID`.
 * @module
 */

import { createHash } from 'node:crypto';
import {
	appendFileSync,
	copyFileSync,
	createReadStream,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	statSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ANDROID_FEED_FILE_NAME, androidFeedText } from '@stargazing/releases/android-feed';
import { DESKTOP_FEED_FILE_NAMES, desktopFeedText } from '@stargazing/releases/desktop-feeds';
import { publishedVersions, type Published } from '@stargazing/releases/published-release';
import { RELEASE_MANIFEST_FILE_NAME } from '@stargazing/releases/release-manifest';
import { parseAppPath, releaseBaseUrl, type AppPath } from '@stargazing/releases/app-path';
import { parseVersion, type Version } from '@stargazing/releases/version';
import { requiredEnvironment } from '../cloudflare-api.ts';
import { productionVariable } from '../production-configuration.ts';
import {
	deleteObject,
	listKeys,
	MAX_UPLOAD_BYTES,
	purgeFromEdgeCache,
	putObject
} from './bucket.ts';
import {
	keptVersionsText,
	keysToDelete,
	parseKeptVersions,
	replacedVersions
} from './kept-releases.ts';
import { maskAppPathInErrors } from './masked-errors.ts';
import {
	byRole,
	RELEASE_FILE_ROLES,
	releaseDocuments,
	releaseFileNames,
	type MeasuredFile,
	type ReleaseFileRole
} from './release-files.ts';
import { checkReleaseVersion } from './release-version.ts';

maskAppPathInErrors();

const origin = productionVariable('app', 'PUBLIC_DOWNLOAD_ORIGIN');

/** The app path, from the environment: the folder of the bucket every release file is in. */
function appPath(): AppPath {
	const path = parseAppPath(requiredEnvironment('DOWNLOAD_APP_PATH'));
	if (path === undefined) {
		throw new Error('DOWNLOAD_APP_PATH is not an app path (32 to 128 letters, digits, - or _)');
	}
	return path;
}

function step(message: string): void {
	process.stdout.write(`${message}\n`);
}

/** What the bucket publishes: `release.json`, and the versions it and the feeds name. */
async function publishedRelease(): Promise<Published> {
	const published = await publishedVersions(releaseBaseUrl(origin, appPath()));
	if (!published.ok) throw new Error(`could not read the published release: ${published.error}`);
	return published.value;
}

/**
 * `candidate` as the next release's version, after every version the bucket names, and the
 * versions whose files must outlive it.
 */
async function newVersion(candidate: string): Promise<{
	version: Version;
	previous: Version | undefined;
	kept: readonly Version[];
}> {
	const published = await publishedRelease();
	const checked = checkReleaseVersion(candidate, published.highest);
	if (!checked.ok) throw new Error(checked.error);
	return {
		version: checked.value,
		previous: published.highest,
		kept: replacedVersions(checked.value, published)
	};
}

function setVersion(candidate: string): void {
	const version = parseVersion(candidate);
	if (version === undefined) throw new Error(`${JSON.stringify(candidate)} is not a version`);
	const path = new URL('../../app/package.json', import.meta.url);
	const text = readFileSync(path, 'utf8');
	const replaced = text.replace(/^\t"version": "[^"]*",$/m, `\t"version": "${version}",`);
	if (replaced === text && !text.includes(`"version": "${version}"`)) {
		throw new Error('app/package.json has no "version" line to replace');
	}
	writeFileSync(path, replaced);
	step(`app/package.json: version ${version}`);
}

/** The size and digests of the file at `path`, read once. */
async function measure(file: string, path: string): Promise<MeasuredFile> {
	const sha256 = createHash('sha256');
	const sha512 = createHash('sha512');
	for await (const chunk of createReadStream(path)) {
		if (!(chunk instanceof Buffer)) throw new Error(`unexpected chunk reading ${path}`);
		sha256.update(chunk);
		sha512.update(chunk);
	}
	return {
		file,
		size: statSync(path).size,
		sha256: sha256.digest('hex'),
		sha512: sha512.digest('base64')
	};
}

/** Every package of release `version` in `folder`, measured. */
async function measureRelease(
	version: Version,
	folder: string
): Promise<Readonly<Record<ReleaseFileRole, MeasuredFile>>> {
	const names = releaseFileNames(version);
	const missing = RELEASE_FILE_ROLES.filter((role) => {
		try {
			return !statSync(join(folder, names[role])).isFile();
		} catch {
			return true;
		}
	});
	if (missing.length > 0) {
		throw new Error(`missing from ${folder}: ${missing.map((role) => names[role]).join(', ')}`);
	}
	const tooLarge = RELEASE_FILE_ROLES.filter(
		(role) => statSync(join(folder, names[role])).size > MAX_UPLOAD_BYTES
	);
	if (tooLarge.length > 0) {
		throw new Error(
			`larger than one upload allows (${String(MAX_UPLOAD_BYTES)} bytes): ${tooLarge.map((role) => names[role]).join(', ')}`
		);
	}
	const measured = new Map(
		await Promise.all(
			RELEASE_FILE_ROLES.map(
				async (role) => [role, await measure(names[role], join(folder, names[role]))] as const
			)
		)
	);
	return byRole((role) => {
		const file = measured.get(role);
		if (file === undefined) throw new Error(`${names[role]} was not measured`);
		return file;
	});
}

/** A release laid out as the app path's folder holds it, in a local folder. */
interface StagedRelease {
	readonly version: Version;
	readonly folder: string;
	/** The files of the version's folder, as `{version}/{file}`. */
	readonly files: readonly string[];
	/** The documents at the root, in the order they are uploaded: the manifest last. */
	readonly documents: readonly string[];
}

/**
 * Lays out release `version`, whose packages are in `packagesFolder`, in `folder` as the app
 * path's folder of the bucket will hold it: the packages under `{version}/`, the feeds and the
 * manifest beside it.
 */
async function stage(
	version: Version,
	packagesFolder: string,
	folder: string
): Promise<StagedRelease> {
	const files = await measureRelease(version, packagesFolder);
	const base = releaseBaseUrl(origin, appPath());
	const documents = releaseDocuments(version, base, files, new Date().toISOString());
	const rootDocuments: readonly (readonly [string, string])[] = [
		...DESKTOP_FEED_FILE_NAMES.map(
			(name) => [name, desktopFeedText(documents.desktopFeeds[name])] as const
		),
		[ANDROID_FEED_FILE_NAME, androidFeedText(documents.androidFeed)],
		// Last: the manifest is what the website, the next release and maintenance read.
		[RELEASE_MANIFEST_FILE_NAME, `${JSON.stringify(documents.manifest, null, '\t')}\n`]
	];
	mkdirSync(join(folder, version), { recursive: true });
	for (const role of RELEASE_FILE_ROLES) {
		copyFileSync(join(packagesFolder, files[role].file), join(folder, version, files[role].file));
	}
	for (const [name, text] of rootDocuments) writeFileSync(join(folder, name), text);
	return {
		version,
		folder,
		files: RELEASE_FILE_ROLES.map((role) => `${version}/${files[role].file}`),
		documents: rootDocuments.map(([name]) => name)
	};
}

async function publish(candidate: string, packagesFolder: string): Promise<void> {
	const { version, previous, kept } = await newVersion(candidate);
	step(
		`Releasing ${version}${previous === undefined ? ' (the first release)' : ` after ${previous}`}`
	);
	if (kept.length > 0) step(`Its cleanup keeps ${kept.join(', ')}`);
	const path = appPath();
	const staged = await stage(
		version,
		packagesFolder,
		mkdtempSync(join(tmpdir(), 'stargazing-release-'))
	);
	for (const file of staged.files) {
		step(`Uploading ${file}`);
		await putObject(`${path}/${file}`, join(staged.folder, file), 'immutable');
	}
	for (const name of staged.documents) {
		step(`Uploading ${name}`);
		await putObject(`${path}/${name}`, join(staged.folder, name), 'revalidate');
	}
	// From here on the release is published, whatever happens next: the jobs that tag it and the
	// cleanup step read this.
	const output = process.env['GITHUB_OUTPUT'];
	if (output !== undefined && output !== '') {
		appendFileSync(output, `kept=${keptVersionsText(kept)}\npublished=${version}\n`);
	}
	step(`Published ${version}; purging its files and documents from the edge cache`);
	const base = releaseBaseUrl(origin, path);
	await purgeFromEdgeCache(
		new URL(origin).hostname,
		[...staged.documents, ...staged.files].map((name) => `${base}/${name}`)
	);
	step(`Released ${version}`);
}

/**
 * Deletes the files of every release in the app path's folder but `released` (the version this
 * run published) and `keptText`'s (the versions `publish` noted: the release it replaced, and
 * every version a feed named before it), which stay until the next release, for a download page
 * opened before this release and an update already under way: the releases before those, and
 * any a failed release left. The feeds and the manifest stay. Deletes nothing when the bucket no
 * longer publishes `released` (a later release has replaced it, and its own run cleans up).
 */
async function deleteOlderReleases(candidate: string, keptText: string): Promise<void> {
	const released = parseVersion(candidate);
	if (released === undefined) throw new Error(`${JSON.stringify(candidate)} is not a version`);
	const kept = parseKeptVersions(keptText);
	if (!kept.ok) throw new Error(`the versions to keep: ${kept.error}`);
	const release = (await publishedRelease()).manifest?.release;
	if (release !== released) {
		step(`The bucket publishes ${release ?? 'no release'}, not ${released}: nothing is deleted`);
		return;
	}
	const path = appPath();
	const older = keysToDelete(await listKeys(`${path}/`), path, released, kept.value);
	for (const key of older) {
		step(`Deleting ${key.slice(path.length + 1)}`);
		await deleteObject(key);
	}
	step(`Deleted ${String(older.length)} files; ${[released, ...kept.value].join(', ')} stay`);
}

const [command, version, ...rest] = process.argv.slice(2);
const [folder, target] = rest;
if (command === 'delete-older' && version !== undefined && rest.length === 1) {
	await deleteOlderReleases(version, rest[0] ?? '');
} else if (command === 'check' && version !== undefined) {
	const { previous } = await newVersion(version);
	step(`${version} may be released (the highest published: ${previous ?? 'none'})`);
} else if (command === 'set-version' && version !== undefined) {
	setVersion(version);
} else if (command === 'publish' && version !== undefined && folder !== undefined) {
	await publish(version, folder);
} else if (
	command === 'stage' &&
	version !== undefined &&
	folder !== undefined &&
	target !== undefined
) {
	const parsed = parseVersion(version);
	if (parsed === undefined) throw new Error(`${JSON.stringify(version)} is not a version`);
	const staged = await stage(parsed, folder, target);
	step(`Staged ${staged.version} in ${staged.folder}`);
} else {
	throw new Error(
		'usage: release.ts check|set-version <version> | delete-older <version> <kept> | stage <version> <folder> <target> | publish <version> <folder>'
	);
}
