/**
 * Moves the timestamps of a committed media segment later, so that one short clip served again
 * and again plays as one continuous stream (`media.ts`): in MPEG-TS, every PES packet's PTS and
 * DTS and every PCR; in fragmented MP4, every `tfdt` and `sidx` time, each in its own track's
 * timescale. The changes are made in place, on a copy, without changing any size.
 * @module
 */

/** MPEG-TS clocks count 33 bits, at 90 kHz. */
const MPEG_TS_CLOCK = 90_000;
const MPEG_TS_WRAP = 2 ** 33;
const MPEG_TS_PACKET = 188;

/** A 33-bit PTS or DTS at `offset`, five bytes with marker bits, moved by `shift` ticks. */
function shiftPesTimestamp(data: Buffer, offset: number, shift: number): void {
	const byte = (index: number): number => data.readUInt8(offset + index);
	const value =
		((byte(0) >> 1) & 0x07) * 2 ** 30 +
		((byte(1) << 7) | (byte(2) >> 1)) * 2 ** 15 +
		((byte(3) << 7) | (byte(4) >> 1));
	const moved = (value + shift) % MPEG_TS_WRAP;
	const high = Math.floor(moved / 2 ** 30);
	const middle = Math.floor(moved / 2 ** 15) % 2 ** 15;
	const low = moved % 2 ** 15;
	data.writeUInt8((byte(0) & 0xf1) | (high << 1), offset);
	data.writeUInt8(middle >> 7, offset + 1);
	data.writeUInt8(((middle & 0x7f) << 1) | 1, offset + 2);
	data.writeUInt8(low >> 7, offset + 3);
	data.writeUInt8(((low & 0x7f) << 1) | 1, offset + 4);
}

/** The 33-bit base of a PCR at `offset` (its extension left as it is), moved by `shift` ticks. */
function shiftPcr(data: Buffer, offset: number, shift: number): void {
	const base = data.readUInt32BE(offset) * 2 + (data.readUInt8(offset + 4) >> 7);
	const moved = (base + shift) % MPEG_TS_WRAP;
	data.writeUInt32BE(Math.floor(moved / 2), offset);
	data.writeUInt8(((moved % 2) << 7) | (data.readUInt8(offset + 4) & 0x7f), offset + 4);
}

/** A copy of the MPEG-TS `segment` with its timestamps `seconds` later. */
export function shiftMpegTs(segment: Buffer, seconds: number): Buffer {
	const data = Buffer.from(segment);
	const shift = seconds * MPEG_TS_CLOCK;
	for (let start = 0; start + MPEG_TS_PACKET <= data.length; start += MPEG_TS_PACKET) {
		if (data.readUInt8(start) !== 0x47) throw new Error(`no MPEG-TS packet at ${String(start)}`);
		const unitStart = (data.readUInt8(start + 1) & 0x40) !== 0;
		const control = (data.readUInt8(start + 3) >> 4) & 0x03;
		let payload = start + 4;
		if ((control & 0x02) !== 0) {
			const adaptationLength = data.readUInt8(start + 4);
			if (adaptationLength > 0 && (data.readUInt8(start + 5) & 0x10) !== 0) {
				shiftPcr(data, start + 6, shift);
			}
			payload = start + 5 + adaptationLength;
		}
		// Only a PES packet's first piece has a header; tables (PAT, PMT) have no start code.
		if (!unitStart || (control & 0x01) === 0) continue;
		if (data.readUIntBE(payload, 3) !== 0x000001) continue;
		const timestamps = data.readUInt8(payload + 7) >> 6;
		if ((timestamps & 0x02) !== 0) shiftPesTimestamp(data, payload + 9, shift);
		if (timestamps === 0x03) shiftPesTimestamp(data, payload + 14, shift);
	}
	return data;
}

/** An MP4 box: its type, and where its content starts and the box ends. */
interface Box {
	readonly type: string;
	readonly start: number;
	readonly end: number;
}

/** The boxes between `start` and `end` of `data`. */
function boxes(data: Buffer, start: number, end: number): Box[] {
	const found: Box[] = [];
	for (let offset = start; offset < end;) {
		const size = data.readUInt32BE(offset);
		if (size < 8) throw new Error(`unsupported MP4 box size at ${String(offset)}`);
		found.push({
			type: data.toString('latin1', offset + 4, offset + 8),
			start: offset + 8,
			end: offset + size
		});
		offset += size;
	}
	return found;
}

/** The first box of `type` among `list`. */
function child(list: readonly Box[], type: string): Box | undefined {
	return list.find((box) => box.type === type);
}

/** Each track's timescale in a fragmented MP4's init segment, by track id. */
export function trackTimescales(init: Buffer): ReadonlyMap<number, number> {
	const timescales = new Map<number, number>();
	const movie = child(boxes(init, 0, init.length), 'moov');
	if (movie === undefined) throw new Error('the init segment has no moov box');
	for (const track of boxes(init, movie.start, movie.end).filter((box) => box.type === 'trak')) {
		const trackBoxes = boxes(init, track.start, track.end);
		const header = child(trackBoxes, 'tkhd');
		const media = child(trackBoxes, 'mdia');
		const mediaHeader = media && child(boxes(init, media.start, media.end), 'mdhd');
		if (header === undefined || mediaHeader === undefined)
			throw new Error('a track lacks its headers');
		// Both boxes start with a version byte and flags; version 1 has 64-bit times before the field.
		const field = (box: Box): number => box.start + (init.readUInt8(box.start) === 1 ? 20 : 12);
		timescales.set(init.readUInt32BE(field(header)), init.readUInt32BE(field(mediaHeader)));
	}
	return timescales;
}

/** The time at `offset`, 64 bits wide in version 1 of its box and 32 otherwise, moved by `shift`. */
function shiftTime(data: Buffer, offset: number, wide: boolean, shift: number): void {
	if (wide) data.writeBigUInt64BE(data.readBigUInt64BE(offset) + BigInt(shift), offset);
	else data.writeUInt32BE(data.readUInt32BE(offset) + shift, offset);
}

/** A copy of the fragmented MP4 `segment` with its timestamps `seconds` later. */
export function shiftFragmentedMp4(
	segment: Buffer,
	timescales: ReadonlyMap<number, number>,
	seconds: number
): Buffer {
	const data = Buffer.from(segment);
	for (const box of boxes(data, 0, data.length)) {
		if (box.type === 'sidx') {
			// sidx: version and flags, reference id, its own timescale, then the earliest time.
			const wide = data.readUInt8(box.start) === 1;
			shiftTime(data, box.start + 12, wide, seconds * data.readUInt32BE(box.start + 8));
		}
		if (box.type !== 'moof') continue;
		for (const fragment of boxes(data, box.start, box.end).filter((item) => item.type === 'traf')) {
			const fragmentBoxes = boxes(data, fragment.start, fragment.end);
			const header = child(fragmentBoxes, 'tfhd');
			const decodeTime = child(fragmentBoxes, 'tfdt');
			if (header === undefined || decodeTime === undefined) continue;
			const timescale = timescales.get(data.readUInt32BE(header.start + 4));
			if (timescale === undefined) throw new Error('a fragment names an unknown track');
			const version = data.readUInt8(decodeTime.start);
			shiftTime(data, decodeTime.start + 4, version === 1, seconds * timescale);
		}
	}
	return data;
}
