/**
 * Reading and writing the boxes of the ISO base media file format (ISO/IEC 14496-12, 4.2): the
 * building blocks of the progressive MP4 reader and of the fMP4 segments made from it.
 *
 * @module
 */
import { failure, success, type Result } from './result.ts';

/** One box: its type, its content (after the header), and the whole box, header included. */
export interface Mp4Box {
	readonly type: string;
	readonly content: Uint8Array;
	readonly bytes: Uint8Array;
}

/** A box's header, read before its content is there. */
export interface BoxHeader {
	readonly type: string;
	/** The whole box's length, header included; 0 when it runs to the end of the file. */
	readonly size: number;
	/** 8, or 16 with a 64-bit size. */
	readonly headerLength: number;
}

/** The header of the box at `offset`, or `undefined` when `bytes` end before it does. */
export function readBoxHeader(bytes: Uint8Array, offset: number): BoxHeader | undefined {
	if (offset + 8 > bytes.length) return undefined;
	const view = dataViewOf(bytes);
	const type = readType(bytes, offset + 4);
	const size = view.getUint32(offset);
	if (size !== 1) return { type, size, headerLength: 8 };
	if (offset + 16 > bytes.length) return undefined;
	return { type, size: readUint64(view, offset + 8), headerLength: 16 };
}

/**
 * Splits `bytes` into the boxes they hold, one after the other.
 *
 * Fails with `invalidResponse` when a box's size is invalid or runs past the end.
 */
export function readBoxes(bytes: Uint8Array): Result<readonly Mp4Box[]> {
	const boxes: Mp4Box[] = [];
	let offset = 0;
	while (offset < bytes.length) {
		const header = readBoxHeader(bytes, offset);
		if (header === undefined) return failure('invalidResponse', 'MP4: box is cut short');
		const size = header.size === 0 ? bytes.length - offset : header.size;
		if (size < header.headerLength || offset + size > bytes.length) {
			return failure(
				'invalidResponse',
				`MP4: ${header.type} box is cut short or has an invalid size`
			);
		}
		boxes.push({
			type: header.type,
			content: bytes.subarray(offset + header.headerLength, offset + size),
			bytes: bytes.subarray(offset, offset + size)
		});
		offset += size;
	}
	return success(boxes);
}

/** The content of the first `type` box among `boxes`. */
export function requireBox(boxes: readonly Mp4Box[], type: string): Result<Uint8Array> {
	const box = boxes.find((candidate) => candidate.type === type);
	if (box === undefined) return failure('invalidResponse', `MP4: no ${type} box`);
	return success(box.content);
}

/** The boxes inside the first `type` box among `boxes`. */
export function readChildren(boxes: readonly Mp4Box[], type: string): Result<readonly Mp4Box[]> {
	const content = requireBox(boxes, type);
	return content.ok ? readBoxes(content.value) : content;
}

/** A view of exactly `bytes`. */
export function dataViewOf(bytes: Uint8Array): DataView {
	return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/** The unsigned 64-bit number at `offset`; beyond 2^53 it loses precision, which callers check. */
export function readUint64(view: DataView, offset: number): number {
	return view.getUint32(offset) * 2 ** 32 + view.getUint32(offset + 4);
}

/** The four-character code at `offset`. */
export function readType(bytes: Uint8Array, offset: number): string {
	return String.fromCharCode(...bytes.subarray(offset, offset + 4));
}

/** A box of `type` holding `parts`, one after the other. */
export function writeBox(type: string, ...parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
	const length = parts.reduce((total, part) => total + part.length, 8);
	const box = new Uint8Array(length);
	dataViewOf(box).setUint32(0, length);
	box.set(encodeType(type), 4);
	let offset = 8;
	for (const part of parts) {
		box.set(part, offset);
		offset += part.length;
	}
	return box;
}

/** A full box (ISO/IEC 14496-12, 4.2): a box whose content starts with a version and flags. */
export function writeFullBox(
	type: string,
	version: number,
	flags: number,
	...parts: readonly Uint8Array[]
): Uint8Array<ArrayBuffer> {
	return writeBox(type, encodeUint32((version << 24) | flags), ...parts);
}

/** Big-endian unsigned 32-bit numbers. */
export function encodeUint32(...values: readonly number[]): Uint8Array<ArrayBuffer> {
	const bytes = new Uint8Array(values.length * 4);
	const view = dataViewOf(bytes);
	values.forEach((value, index) => {
		view.setUint32(index * 4, value >>> 0);
	});
	return bytes;
}

/** Big-endian unsigned 16-bit numbers. */
export function encodeUint16(...values: readonly number[]): Uint8Array<ArrayBuffer> {
	const bytes = new Uint8Array(values.length * 2);
	const view = dataViewOf(bytes);
	values.forEach((value, index) => {
		view.setUint16(index * 2, value);
	});
	return bytes;
}

/** A big-endian unsigned 64-bit number, below 2^53. */
export function encodeUint64(value: number): Uint8Array<ArrayBuffer> {
	return encodeUint32(Math.floor(value / 2 ** 32), value % 2 ** 32);
}

/** A four-character code, or any ASCII text. */
export function encodeType(text: string): Uint8Array<ArrayBuffer> {
	return Uint8Array.from(text, (character) => character.charCodeAt(0));
}
