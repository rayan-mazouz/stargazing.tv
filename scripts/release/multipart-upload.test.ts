/**
 * Tests of the multipart upload against a fake S3-compatible API: how a file is cut into parts,
 * the parts sent in order with the right bytes and completed with their ETags, and every failure
 * aborting the upload without quoting the object's address.
 * @module
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { PART_SIZE, partsOf, uploadInParts, type SignedFetch } from './multipart-upload.ts';

describe('partsOf', () => {
	it('cuts a file into parts of one size, the last one shorter', () => {
		expect(partsOf(25, 10)).toEqual([
			{ number: 1, start: 0, end: 10 },
			{ number: 2, start: 10, end: 20 },
			{ number: 3, start: 20, end: 25 }
		]);
	});

	it('makes no empty last part when the size is a multiple of the part size', () => {
		expect(partsOf(20, 10)).toEqual([
			{ number: 1, start: 0, end: 10 },
			{ number: 2, start: 10, end: 20 }
		]);
	});

	it('sends a small file as one part', () => {
		expect(partsOf(3, 10)).toEqual([{ number: 1, start: 0, end: 3 }]);
	});

	it('sends a 1.5 GB package in 23 parts of 64 MiB', () => {
		const parts = partsOf(1_500_000_000);
		expect(parts).toHaveLength(23);
		expect(parts.slice(0, -1).every((part) => part.end - part.start === PART_SIZE)).toBe(true);
	});

	it('refuses an empty file, and one needing more than 10,000 parts', () => {
		expect(() => partsOf(0, 10)).toThrow();
		expect(() => partsOf(100_001, 10)).toThrow();
	});
});

const OBJECT =
	'https://account.r2.cloudflarestorage.com/bucket/0123456789abcdef0123456789abcdef/1.4.2/app.exe';
const HEADERS = {
	contentType: 'application/vnd.microsoft.portable-executable',
	cacheControl: 'public, max-age=31536000, immutable',
	contentDisposition: 'attachment'
} as const;

const folder = mkdtempSync(join(tmpdir(), 'stargazing-multipart-'));
afterAll(() => {
	rmSync(folder, { recursive: true, force: true });
});

/** A file of `size` bytes, each byte its offset modulo 251. */
function fileOf(size: number): string {
	const path = join(folder, `file-${String(size)}`);
	writeFileSync(
		path,
		Uint8Array.from({ length: size }, (_, index) => index % 251)
	);
	return path;
}

/** A request the fake API received. */
interface Received {
	readonly method: string;
	readonly url: string;
	readonly headers: Headers;
	readonly body: Uint8Array | string | undefined;
}

/**
 * A fake S3-compatible API: it starts upload `upload&1`, answers each part with the ETag
 * `"etag-<number>"`, and `refuse` (a request's method and query) decides which requests fail.
 */
function fakeApi(
	refuse: (method: string, query: string) => Response | undefined = () => undefined
): {
	readonly signedFetch: SignedFetch;
	readonly received: Received[];
} {
	const received: Received[] = [];
	const signedFetch: SignedFetch = (url, init) => {
		const method = init.method ?? 'GET';
		const body = init.body;
		received.push({
			method,
			url,
			headers: new Headers(init.headers),
			body: body instanceof Uint8Array || typeof body === 'string' ? body : undefined
		});
		const query = new URL(url).search;
		const refused = refuse(method, query);
		if (refused !== undefined) return Promise.resolve(refused);
		if (method === 'POST' && query === '?uploads') {
			return Promise.resolve(
				new Response(
					'<InitiateMultipartUploadResult><UploadId>upload&amp;1</UploadId></InitiateMultipartUploadResult>'
				)
			);
		}
		if (method === 'PUT') {
			const number = new URL(url).searchParams.get('partNumber') ?? '';
			return Promise.resolve(new Response(null, { headers: { ETag: `"etag-${number}"` } }));
		}
		return Promise.resolve(new Response('<CompleteMultipartUploadResult/>'));
	};
	return { signedFetch, received };
}

describe('uploadInParts', () => {
	it('starts the upload, sends every part in order, and completes it with their ETags', async () => {
		const api = fakeApi();
		await uploadInParts(api.signedFetch, OBJECT, fileOf(25), 25, HEADERS, 10);
		expect(
			api.received.map((request) => `${request.method} ${new URL(request.url).search}`)
		).toEqual([
			'POST ?uploads',
			'PUT ?partNumber=1&uploadId=upload%261',
			'PUT ?partNumber=2&uploadId=upload%261',
			'PUT ?partNumber=3&uploadId=upload%261',
			'POST ?uploadId=upload%261'
		]);
		const [start, ...rest] = api.received;
		expect(start?.headers.get('Content-Type')).toBe(HEADERS.contentType);
		expect(start?.headers.get('Cache-Control')).toBe(HEADERS.cacheControl);
		expect(start?.headers.get('Content-Disposition')).toBe('attachment');
		expect(rest.slice(0, 3).map((request) => request.body)).toEqual([
			Uint8Array.from({ length: 10 }, (_, index) => index),
			Uint8Array.from({ length: 10 }, (_, index) => index + 10),
			Uint8Array.from({ length: 5 }, (_, index) => index + 20)
		]);
		expect(rest[3]?.body).toBe(
			'<CompleteMultipartUpload>' +
				'<Part><PartNumber>1</PartNumber><ETag>&quot;etag-1&quot;</ETag></Part>' +
				'<Part><PartNumber>2</PartNumber><ETag>&quot;etag-2&quot;</ETag></Part>' +
				'<Part><PartNumber>3</PartNumber><ETag>&quot;etag-3&quot;</ETag></Part>' +
				'</CompleteMultipartUpload>'
		);
	});

	it('aborts the upload when a part is refused, and sends nothing more', async () => {
		const api = fakeApi((method, query) =>
			method === 'PUT' && query.startsWith('?partNumber=2')
				? new Response('', { status: 500 })
				: undefined
		);
		const upload = uploadInParts(api.signedFetch, OBJECT, fileOf(25), 25, HEADERS, 10);
		await expect(upload).rejects.toThrow('part 2 refused: HTTP 500');
		expect(
			api.received.map((request) => `${request.method} ${new URL(request.url).search}`)
		).toEqual([
			'POST ?uploads',
			'PUT ?partNumber=1&uploadId=upload%261',
			'PUT ?partNumber=2&uploadId=upload%261',
			'DELETE ?uploadId=upload%261'
		]);
	});

	it('aborts the upload when the request itself fails, and when the completion reports an error', async () => {
		const failing: SignedFetch = (url, init) =>
			init.method === 'PUT'
				? Promise.reject(new TypeError(`fetch failed: ${url}`))
				: fakeApi().signedFetch(url, init);
		const aborted: string[] = [];
		const watching: SignedFetch = (url, init) => {
			if (init.method === 'DELETE') aborted.push(new URL(url).search);
			return failing(url, init);
		};
		const upload = uploadInParts(watching, OBJECT, fileOf(25), 25, HEADERS, 10);
		await expect(upload).rejects.toThrow('part 1 failed (TypeError)');
		await expect(upload).rejects.not.toThrow('0123456789abcdef0123456789abcdef');
		expect(aborted).toEqual(['?uploadId=upload%261']);

		const api = fakeApi((method, query) =>
			method === 'POST' && query.startsWith('?uploadId')
				? new Response('<Error><Code>InvalidPart</Code></Error>')
				: undefined
		);
		await expect(
			uploadInParts(api.signedFetch, OBJECT, fileOf(25), 25, HEADERS, 10)
		).rejects.toThrow('completing the upload failed: InvalidPart');
		expect(api.received.at(-1)?.method).toBe('DELETE');
	});

	it('aborts when the file is shorter than announced', async () => {
		const api = fakeApi();
		await expect(
			uploadInParts(api.signedFetch, OBJECT, fileOf(15), 25, HEADERS, 10)
		).rejects.toThrow('the file got shorter');
		expect(api.received.at(-1)?.method).toBe('DELETE');
	});

	it('starts nothing when the upload cannot start, and never quotes the address', async () => {
		const api = fakeApi((method) =>
			method === 'POST' ? new Response('', { status: 403 }) : undefined
		);
		const upload = uploadInParts(api.signedFetch, OBJECT, fileOf(25), 25, HEADERS, 10);
		await expect(upload).rejects.toThrow('starting the upload refused: HTTP 403');
		await expect(upload).rejects.not.toThrow('0123456789abcdef0123456789abcdef');
		expect(api.received).toHaveLength(1);
	});

	it('reports an abort that fails as the upload error, not the abort', async () => {
		const api = fakeApi((method, query) =>
			method === 'DELETE' || (method === 'PUT' && query.startsWith('?partNumber=1'))
				? new Response('', { status: 503 })
				: undefined
		);
		await expect(
			uploadInParts(api.signedFetch, OBJECT, fileOf(25), 25, HEADERS, 10)
		).rejects.toThrow('part 1 refused: HTTP 503');
	});
});
