/**
 * Uploads a large file to the download bucket in parts, through R2's S3-compatible multipart
 * upload (Cloudflare's own API takes at most 300 MB in one request, and has no multipart upload).
 * The file is cut into parts of one size (R2 wants every part but the last the same size, at
 * least 5 MiB), sent one after the other, each read from the file when it is sent, so memory
 * holds one part at a time. Any failure aborts the upload, so R2 keeps no parts behind; the
 * error never quotes an address, which holds the app path, a secret.
 *
 * Every request goes through `signedFetch` (aws4fetch's, signing with AWS Signature Version 4;
 * `bucket.ts` makes it), so the tests hand it a fake API.
 * @module
 */

import { open } from 'node:fs/promises';

/** A `fetch` whose requests reach R2's S3-compatible API signed. */
export type SignedFetch = (url: string, init: RequestInit) => Promise<Response>;

/** The size of every part but the last, 64 MiB: a 1.5 GB package is a couple of dozen parts. */
export const PART_SIZE = 64 * 1024 * 1024;

/** S3's limit on the number of parts of one upload. */
const MAX_PARTS = 10_000;

/** How long one request may take: a part of 64 MiB, on a runner's connection. */
const REQUEST_TIMEOUT_MS = 10 * 60_000;

/** One part of a file: its number (from 1) and the byte range it covers. */
export interface Part {
	readonly number: number;
	readonly start: number;
	/** One past its last byte. */
	readonly end: number;
}

/**
 * The parts a file of `size` bytes is cut into, every one `partSize` bytes long but the last.
 *
 * @throws {Error} When the file is empty, or needs more parts than one upload allows.
 */
export function partsOf(size: number, partSize: number = PART_SIZE): readonly Part[] {
	if (size <= 0) throw new Error('an empty file has no parts');
	const count = Math.ceil(size / partSize);
	if (count > MAX_PARTS) throw new Error(`a file of ${String(size)} bytes needs too many parts`);
	return Array.from({ length: count }, (_, index) => ({
		number: index + 1,
		start: index * partSize,
		end: Math.min(size, (index + 1) * partSize)
	}));
}

/** What the uploaded object is served with. */
export interface ObjectHeaders {
	readonly contentType: string;
	readonly cacheControl: string;
	readonly contentDisposition: string | undefined;
}

/** `text` with the five characters XML escapes, escaped. */
function escapeXml(text: string): string {
	return text
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&apos;');
}

/** The text of the XML element `name` in `xml`, unescaped, or `undefined` when there is none. */
function xmlElement(xml: string, name: string): string | undefined {
	const match = new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml);
	const text = match?.[1];
	if (text === undefined) return undefined;
	return text
		.replaceAll('&lt;', '<')
		.replaceAll('&gt;', '>')
		.replaceAll('&quot;', '"')
		.replaceAll('&apos;', "'")
		.replaceAll('&amp;', '&');
}

/**
 * Sends one request, and refuses any answer but a success. A request that fails is reported by
 * its error's name alone: its message may quote the address.
 */
async function send(
	signedFetch: SignedFetch,
	step: string,
	url: string,
	init: RequestInit
): Promise<Response> {
	let response: Response;
	try {
		response = await signedFetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
	} catch (error) {
		// eslint-disable-next-line preserve-caught-error -- the cause may quote the address, which holds the app path
		throw new Error(`${step} failed (${error instanceof Error ? error.name : 'unknown error'})`);
	}
	if (!response.ok) {
		await response.body?.cancel();
		throw new Error(`${step} refused: HTTP ${String(response.status)}`);
	}
	return response;
}

/** Reads `part` of the open file `file`. */
async function readPart(
	file: Awaited<ReturnType<typeof open>>,
	part: Part
): Promise<Uint8Array<ArrayBuffer>> {
	const bytes = new Uint8Array(part.end - part.start);
	let offset = 0;
	while (offset < bytes.length) {
		const { bytesRead } = await file.read(
			bytes,
			offset,
			bytes.length - offset,
			part.start + offset
		);
		if (bytesRead === 0) throw new Error('the file got shorter while it was uploaded');
		offset += bytesRead;
	}
	return bytes;
}

/**
 * Uploads the file at `path`, of `size` bytes, to the object at `objectUrl` (the bucket's
 * address on the S3-compatible endpoint, then the key) in parts of `partSize` bytes.
 *
 * @throws {Error} When any step fails, once the upload is aborted; the message never holds the key.
 */
export async function uploadInParts(
	signedFetch: SignedFetch,
	objectUrl: string,
	path: string,
	size: number,
	headers: ObjectHeaders,
	partSize: number = PART_SIZE
): Promise<void> {
	const parts = partsOf(size, partSize);
	const created = await send(signedFetch, 'starting the upload', `${objectUrl}?uploads`, {
		method: 'POST',
		headers: {
			'Content-Type': headers.contentType,
			'Cache-Control': headers.cacheControl,
			...(headers.contentDisposition === undefined
				? {}
				: { 'Content-Disposition': headers.contentDisposition })
		}
	});
	const uploadId = xmlElement(await created.text(), 'UploadId');
	if (uploadId === undefined || uploadId === '') {
		throw new Error('starting the upload: the answer names no upload');
	}
	const upload = `${objectUrl}?uploadId=${encodeURIComponent(uploadId)}`;
	try {
		const file = await open(path, 'r');
		const etags: string[] = [];
		try {
			for (const part of parts) {
				const response = await send(
					signedFetch,
					`part ${String(part.number)}`,
					`${objectUrl}?partNumber=${String(part.number)}&uploadId=${encodeURIComponent(uploadId)}`,
					{ method: 'PUT', body: await readPart(file, part) }
				);
				await response.body?.cancel();
				const etag = response.headers.get('ETag');
				if (etag === null || etag === '') {
					throw new Error(`part ${String(part.number)}: the answer names no ETag`);
				}
				etags.push(etag);
			}
		} finally {
			await file.close();
		}
		const listed = etags
			.map(
				(etag, index) =>
					`<Part><PartNumber>${String(index + 1)}</PartNumber><ETag>${escapeXml(etag)}</ETag></Part>`
			)
			.join('');
		const completed = await send(signedFetch, 'completing the upload', upload, {
			method: 'POST',
			headers: { 'Content-Type': 'application/xml' },
			body: `<CompleteMultipartUpload>${listed}</CompleteMultipartUpload>`
		});
		// S3 may report a failed completion inside a successful answer.
		const code = xmlElement(await completed.text(), 'Code');
		if (code !== undefined) throw new Error(`completing the upload failed: ${code}`);
	} catch (error) {
		await abort(signedFetch, upload);
		throw error;
	}
}

/** Aborts the upload at `upload`, so R2 drops its parts; a failure here leaves the first one to report. */
async function abort(signedFetch: SignedFetch, upload: string): Promise<void> {
	try {
		const response = await signedFetch(upload, {
			method: 'DELETE',
			signal: AbortSignal.timeout(60_000)
		});
		await response.body?.cancel();
	} catch {
		// R2 drops an unfinished upload's parts on its own after a week; the upload's own error
		// is the one worth reporting.
	}
}
