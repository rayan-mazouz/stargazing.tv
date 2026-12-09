/**
 * Reading and writing the boxes of an MP4 file (ISO/IEC 14496-12): each is a 32-bit size (or 1
 * and a 64-bit size, or 0 for "to the end of the file"), a four-character type, and its content,
 * which for a container box is more boxes. Enough for the muxer (`fragmented-mp4.ts`): finding
 * boxes, copying them, and building a container from its children.
 * @module
 */

/** A box found in a buffer. */
export interface Box {
	/** Its four-character type ("moov"). */
	readonly type: string;
	/** Where it starts in the buffer, header included. */
	readonly start: number;
	/** Where it ends in the buffer (exclusive). */
	readonly end: number;
	/** Where its content starts, after its header. */
	readonly contentStart: number;
}

/** The size of a box header: a 32-bit size and a four-character type. */
export const BOX_HEADER_BYTES = 8;

/**
 * The boxes of `bytes` from `start` to `end`, in order, or `undefined` when they don't fit
 * exactly (a size that runs past `end`, or a header cut short).
 */
export function readBoxes(
	bytes: Uint8Array,
	start = 0,
	end = bytes.byteLength
): readonly Box[] | undefined {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const boxes: Box[] = [];
	let position = start;
	while (position < end) {
		if (position + BOX_HEADER_BYTES > end) return undefined;
		const type = String.fromCharCode(...bytes.subarray(position + 4, position + 8));
		let size = view.getUint32(position);
		let header = BOX_HEADER_BYTES;
		if (size === 1) {
			if (position + 16 > end) return undefined;
			size = Number(view.getBigUint64(position + 8));
			header = 16;
		} else if (size === 0) {
			size = end - position;
		}
		if (size < header || position + size > end) return undefined;
		boxes.push({ type, start: position, end: position + size, contentStart: position + header });
		position += size;
	}
	return boxes;
}

/** The boxes inside `box` (a container), or `undefined` when they don't fit it exactly. */
export function childrenOf(bytes: Uint8Array, box: Box): readonly Box[] | undefined {
	return readBoxes(bytes, box.contentStart, box.end);
}

/** The first box of `type` among `boxes`. */
export function findBox(boxes: readonly Box[], type: string): Box | undefined {
	return boxes.find((box) => box.type === type);
}

/** A copy of `box`'s bytes, header included, which can be changed without touching `bytes`. */
export function copyBox(bytes: Uint8Array, box: Box): Uint8Array<ArrayBuffer> {
	return bytes.slice(box.start, box.end);
}

/** Joins byte arrays into one. */
export function concatenate(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
	const joined = new Uint8Array(parts.reduce((length, part) => length + part.byteLength, 0));
	let position = 0;
	for (const part of parts) {
		joined.set(part, position);
		position += part.byteLength;
	}
	return joined;
}

/** A box of `type` holding `children` (whole boxes, or raw content), with a 32-bit size. */
export function buildBox(type: string, children: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
	const content = concatenate(children);
	const box = new Uint8Array(BOX_HEADER_BYTES + content.byteLength);
	const view = new DataView(box.buffer);
	view.setUint32(0, box.byteLength);
	for (let index = 0; index < 4; index += 1) box[4 + index] = type.charCodeAt(index);
	box.set(content, BOX_HEADER_BYTES);
	return box;
}

/** A view to read and write the numbers of `bytes`. */
export function viewOf(bytes: Uint8Array): DataView {
	return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}
