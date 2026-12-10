/**
 * Reads a request's JSON body under a size limit: refused before it is parsed when it is over the
 * limit (by its `Content-Length`, or once more bytes than the limit arrive), and when it isn't
 * declared as JSON.
 * @module
 */

/** What reading a body gave: its parsed JSON, or why it was refused. */
export type JsonBody =
	| { readonly ok: true; readonly value: unknown }
	| {
			readonly ok: false;
			readonly code: 'unsupportedMediaType' | 'payloadTooLarge' | 'invalidRequest';
	  };

/** Reads `request`'s body as JSON of at most `maxBytes` bytes. */
export async function readJsonBody(request: Request, maxBytes: number): Promise<JsonBody> {
	const type = request.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase();
	if (type !== 'application/json') return { ok: false, code: 'unsupportedMediaType' };
	const declared = Number(request.headers.get('Content-Length') ?? '0');
	if (declared > maxBytes) return { ok: false, code: 'payloadTooLarge' };
	const bytes = await readAtMost(request.body, maxBytes);
	if (bytes === undefined) return { ok: false, code: 'payloadTooLarge' };
	try {
		return {
			ok: true,
			value: JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes))
		};
	} catch {
		return { ok: false, code: 'invalidRequest' };
	}
}

/** The bytes of `body`, or `undefined` as soon as more than `maxBytes` arrived. */
async function readAtMost(
	body: ReadableStream<Uint8Array> | null,
	maxBytes: number
): Promise<Uint8Array | undefined> {
	if (body === null) return new Uint8Array();
	const reader = body.getReader();
	const chunks: Uint8Array[] = [];
	let length = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		length += value.byteLength;
		if (length > maxBytes) {
			await reader.cancel();
			return undefined;
		}
		chunks.push(value);
	}
	const bytes = new Uint8Array(length);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return bytes;
}
