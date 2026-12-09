/**
 * The limits both sides of the room socket enforce: how many participants a room holds, how
 * large a message may be, and how far positions go.
 * @module
 */

/** The most participants a room holds at once. */
export const MAX_PARTICIPANTS = 8;

/** The largest message either side accepts, in bytes of UTF-8 (16 KiB). */
export const MAX_MESSAGE_BYTES = 16 * 1024;

/** The furthest position a room state may hold, in seconds (a week: no video is longer). */
export const MAX_POSITION = 7 * 24 * 60 * 60;

/** Whether `text` fits in {@link MAX_MESSAGE_BYTES} once encoded as UTF-8. */
export function isWithinMessageLimit(text: string): boolean {
	// A UTF-16 code unit takes at most 3 bytes of UTF-8: most messages are judged without encoding.
	if (text.length * 3 <= MAX_MESSAGE_BYTES) return true;
	if (text.length > MAX_MESSAGE_BYTES) return false;
	return new TextEncoder().encode(text).byteLength <= MAX_MESSAGE_BYTES;
}
