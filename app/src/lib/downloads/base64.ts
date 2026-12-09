/**
 * Base64 of bytes, for the Android shell: Capacitor's plugin calls carry JSON, so a chunk of the
 * file crosses as a base64 string (see `platform/android-download-files.ts`). Encoded in the
 * downloads worker, off the page's thread. Chromium 111 has no `Uint8Array.prototype.toBase64`.
 * @module
 */

/** How many bytes become characters at once: `String.fromCharCode` takes them as arguments. */
const SLICE_BYTES = 0x8000;

/** `bytes` in base64 (RFC 4648, with padding). */
export function base64Of(bytes: Uint8Array): string {
	let binary = '';
	for (let start = 0; start < bytes.byteLength; start += SLICE_BYTES) {
		binary += String.fromCharCode(...bytes.subarray(start, start + SLICE_BYTES));
	}
	return btoa(binary);
}
