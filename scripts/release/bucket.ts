/**
 * The release recipe's operations on the download bucket, with the Cloudflare token from the
 * environment: putting, listing and deleting objects, and purging the edge cache of the feeds,
 * which a Cache Rule keeps for a few minutes (the token needs Account › Workers R2 Storage › Edit
 * and Zone › Cache Purge). Cloudflare's API does all of it but uploading a file larger than one
 * part (`multipart-upload.ts`), which goes through R2's S3-compatible API, with credentials
 * derived from the same token as Cloudflare documents: the access key id is the token's id, the
 * secret the SHA-256 of its value (hex). Neither the token, the credentials nor a key is ever
 * printed: keys hold the app path, a secret.
 * @module
 */

import { createHash } from 'node:crypto';
import { createReadStream, statSync } from 'node:fs';
import { extname } from 'node:path';
import { Readable } from 'node:stream';
import { AwsClient } from 'aws4fetch';
import * as v from 'valibot';
import { cloudflare, CloudflareApiError, requiredEnvironment, zoneId } from '../cloudflare-api.ts';
import { BUCKET_NAME } from '../download-bucket.ts';
import { PART_SIZE, uploadInParts, type SignedFetch } from './multipart-upload.ts';

/** The media type of each kind of file a release publishes. */
const CONTENT_TYPES: Readonly<Record<string, string>> = {
	'.exe': 'application/vnd.microsoft.portable-executable',
	'.dmg': 'application/x-apple-diskimage',
	'.zip': 'application/zip',
	'.deb': 'application/vnd.debian.binary-package',
	'.rpm': 'application/x-rpm',
	'.AppImage': 'application/vnd.appimage',
	'.apk': 'application/vnd.android.package-archive',
	'.json': 'application/json',
	'.yml': 'text/yaml; charset=utf-8'
};

/** How a stored object may be cached. */
export type Caching =
	/** A file of a version's folder: never changes once uploaded. */
	| 'immutable'
	/** A feed, the manifest or an invite pointer: replaced over time, so clients always ask again. */
	| 'revalidate';

const CACHE_CONTROL: Readonly<Record<Caching, string>> = {
	immutable: 'public, max-age=31536000, immutable',
	revalidate: 'no-cache'
};

/** The API address of the bucket's object `key`. */
function objectUrl(key: string): string {
	const accountId = requiredEnvironment('CLOUDFLARE_ACCOUNT_ID');
	const path = key.split('/').map(encodeURIComponent).join('/');
	return `https://api.cloudflare.com/client/v4/accounts/${accountId}/r2/buckets/${BUCKET_NAME}/objects/${path}`;
}

function authorization(): Record<string, string> {
	return { Authorization: `Bearer ${requiredEnvironment('CLOUDFLARE_API_TOKEN')}` };
}

/** How long one upload through Cloudflare's API may take: a file of at most one part. */
const UPLOAD_TIMEOUT_MS = 10 * 60_000;

const tokenSchema = v.object({ id: v.string() });

/**
 * The token's id, from the verify endpoint of a user's token, or else of an account's (a token is
 * one or the other).
 */
async function tokenId(): Promise<string> {
	try {
		return (await cloudflare('/user/tokens/verify', tokenSchema)).id;
	} catch (error) {
		if (!(error instanceof CloudflareApiError)) throw error;
		const accountId = requiredEnvironment('CLOUDFLARE_ACCOUNT_ID');
		return (await cloudflare(`/accounts/${accountId}/tokens/verify`, tokenSchema)).id;
	}
}

let s3Fetch: Promise<SignedFetch> | undefined;

/** A `fetch` signing its requests for R2's S3-compatible API, with the token's credentials. */
function signedS3Fetch(): Promise<SignedFetch> {
	s3Fetch ??= tokenId().then((accessKeyId) => {
		const secretAccessKey = createHash('sha256')
			.update(requiredEnvironment('CLOUDFLARE_API_TOKEN'))
			.digest('hex');
		const client = new AwsClient({ accessKeyId, secretAccessKey, service: 's3', region: 'auto' });
		return (url, init) => client.fetch(url, init);
	});
	return s3Fetch;
}

/** The S3-compatible address of the bucket's object `key`. */
function s3ObjectUrl(key: string): string {
	const accountId = requiredEnvironment('CLOUDFLARE_ACCOUNT_ID');
	const path = key.split('/').map(encodeURIComponent).join('/');
	return `https://${accountId}.r2.cloudflarestorage.com/${BUCKET_NAME}/${path}`;
}

/**
 * Uploads the file at `path` to `key` in the bucket: a file larger than one part in parts, through
 * R2's S3-compatible API (`multipart-upload.ts`); any other through Cloudflare's API (as
 * `wrangler r2 object put` does, without its log, which would print the key). Packages are sent
 * as attachments, so a browser saves them rather than trying to open them.
 *
 * @throws {Error} When the upload fails; the message never holds the key.
 */
export async function putObject(key: string, path: string, caching: Caching): Promise<void> {
	const extension = extname(key);
	const contentType = CONTENT_TYPES[extension];
	if (contentType === undefined) throw new Error(`no media type for a ${extension} file`);
	const document = extension === '.json' || extension === '.yml';
	const contentDisposition = document ? undefined : 'attachment';
	const size = statSync(path).size;
	if (size > PART_SIZE) {
		await uploadInParts(await signedS3Fetch(), s3ObjectUrl(key), path, size, {
			contentType,
			cacheControl: CACHE_CONTROL[caching],
			contentDisposition
		});
		return;
	}
	const response = await fetch(objectUrl(key), {
		method: 'PUT',
		headers: {
			...authorization(),
			'Content-Type': contentType,
			'Content-Length': String(size),
			'Cache-Control': CACHE_CONTROL[caching],
			...(contentDisposition === undefined ? {} : { 'Content-Disposition': contentDisposition })
		},
		body: Readable.toWeb(createReadStream(path)),
		duplex: 'half',
		signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS)
	});
	if (!response.ok) throw new Error(`upload refused: HTTP ${String(response.status)}`);
	await response.body?.cancel();
}

/**
 * Deletes `key` from the bucket. Deleting a key that doesn't exist succeeds, so a deletion that
 * stopped halfway is simply run again.
 *
 * @throws {Error} When the deletion fails; the message never holds the key.
 */
export async function deleteObject(key: string): Promise<void> {
	const response = await fetch(objectUrl(key), {
		method: 'DELETE',
		headers: authorization(),
		signal: AbortSignal.timeout(60_000)
	});
	if (!response.ok && response.status !== 404) {
		throw new Error(`deletion refused: HTTP ${String(response.status)}`);
	}
	await response.body?.cancel();
}

/**
 * Purges `urls` (on the bucket's custom domain, `host`) from Cloudflare's edge cache, so the next
 * request reads the bucket.
 *
 * @throws {Error} When the purge fails: the token may lack Zone › Cache Purge.
 */
export async function purgeFromEdgeCache(host: string, urls: readonly string[]): Promise<void> {
	const zone = await zoneId(host);
	await cloudflare(`/zones/${zone}/purge_cache`, v.object({ id: v.string() }), {
		method: 'POST',
		body: { files: urls }
	});
}

/** How many keys one page of a listing holds (the API's maximum). */
const LIST_PAGE_SIZE = 1000;

const listPageSchema = v.object({
	success: v.boolean(),
	errors: v.array(v.object({ code: v.number(), message: v.string() })),
	result: v.array(v.object({ key: v.string() })),
	result_info: v.optional(
		v.object({ cursor: v.optional(v.string()), is_truncated: v.optional(v.boolean()) })
	)
});

/**
 * Every key in the bucket that starts with `prefix`, through Cloudflare's API (List Objects).
 *
 * @throws {Error} When a page can't be read.
 */
export async function listKeys(prefix: string): Promise<readonly string[]> {
	const accountId = requiredEnvironment('CLOUDFLARE_ACCOUNT_ID');
	const keys: string[] = [];
	let cursor: string | undefined;
	do {
		const query = new URLSearchParams({ prefix, per_page: String(LIST_PAGE_SIZE) });
		if (cursor !== undefined) query.set('cursor', cursor);
		const response = await fetch(
			`https://api.cloudflare.com/client/v4/accounts/${accountId}/r2/buckets/${BUCKET_NAME}/objects?${query.toString()}`,
			{ headers: authorization(), signal: AbortSignal.timeout(30_000) }
		);
		const page = v.parse(listPageSchema, await response.json());
		if (!response.ok || !page.success) {
			const reasons = page.errors.map((error) => `${String(error.code)} ${error.message}`);
			throw new Error(`listing failed (${String(response.status)}): ${reasons.join('; ')}`);
		}
		keys.push(...page.result.map((object) => object.key));
		cursor = page.result_info?.is_truncated === true ? page.result_info.cursor : undefined;
	} while (cursor !== undefined);
	return keys;
}
