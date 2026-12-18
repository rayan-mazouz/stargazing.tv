/**
 * Streams whose MPEG-TS segments carry several audio tracks, one per language (Rigel's: Squid
 * Game's hold Korean, English, Hindi, Tamil and Telugu). Players and demuxers play the first
 * audio stream a segment's program map table lists, so another language is chosen by rewriting
 * that table in every segment, its stream first.
 *
 * @module
 */
import { languageOfCode } from './captions.ts';
import {
	isAudioStreamType,
	PACKET_LENGTH,
	programStreamsOf,
	readPackets,
	readProgramMapPid,
	readProgramStreams
} from './mpeg-ts.ts';
import { failure, success, type Result } from './result.ts';

/** An audio track carried in a stream's segments beside others. */
export interface MuxedAudioTrack {
	/** Its place among the segments' audio streams, from 0, as `selectMuxedAudio` takes it. */
	readonly index: number;
	/** ISO 639-1 code, from its language descriptor; `undefined` when none says (or `und`). */
	readonly language: string | undefined;
}

/** The `descriptor_tag` of `ISO_639_language_descriptor`. */
const LANGUAGE_DESCRIPTOR_TAG = 0x0a;

/** The table id of a program map table section. */
const PROGRAM_MAP_TABLE_ID = 0x02;

/**
 * The audio tracks of an MPEG-TS segment, from its first bytes, when it carries more than one;
 * empty otherwise, or when its tables can't be read.
 */
export function readMuxedAudio(head: Uint8Array): readonly MuxedAudioTrack[] {
	const packets = readPackets(head);
	if (!packets.ok) return [];
	const streams = readProgramStreams(packets.value);
	if (!streams.ok) return [];
	const audio = streams.value.filter((stream) => isAudioStreamType(stream.type));
	if (audio.length < 2) return [];
	return audio.map((stream, index) => ({ index, language: languageOf(stream.descriptors) }));
}

/** The language an elementary stream's descriptors give. */
function languageOf(descriptors: Uint8Array): string | undefined {
	for (let offset = 0; offset + 2 <= descriptors.length;) {
		const tag = descriptors[offset] ?? 0;
		const length = descriptors[offset + 1] ?? 0;
		if (tag === LANGUAGE_DESCRIPTOR_TAG && length >= 3) {
			const code = String.fromCharCode(...descriptors.subarray(offset + 2, offset + 5));
			return languageOfCode(code);
		}
		offset += 2 + length;
	}
	return undefined;
}

/**
 * A copy of an MPEG-TS segment that plays its audio track `index` (`MuxedAudioTrack.index`):
 * every program map table in it lists that audio stream first, the others after it in their
 * order, its CRC made again. Nothing else changes, so the other tracks stay in the file.
 *
 * Fails with `invalidResponse` when the segment's packets or tables can't be read, it holds no
 * program map table, or no audio stream `index`.
 */
export function selectMuxedAudio(segment: Uint8Array, index: number): Result<Uint8Array> {
	const copy = segment.slice();
	const packets = readPackets(copy);
	if (!packets.ok) return packets;
	const mapPid = readProgramMapPid(packets.value);
	if (!mapPid.ok) return mapPid;
	let rewritten = 0;
	for (const packet of packets.value) {
		if (packet.pid !== mapPid.value || !packet.unitStart) continue;
		const section = packet.payload.subarray(1 + (packet.payload[0] ?? 0));
		const done = putAudioFirst(section, index);
		if (!done.ok) return done;
		rewritten++;
	}
	if (rewritten === 0) return failure('invalidResponse', 'MPEG-TS: no program map table');
	return success(copy);
}

/**
 * Rewrites a program map table section in place: audio stream `index` first, then the other
 * entries in their order, and its CRC. The section must lie whole in its packet, as the
 * providers' few dozen bytes do.
 */
function putAudioFirst(section: Uint8Array, index: number): Result<undefined> {
	const length = ((section[1] ?? 0) & 0x0f) * 256 + (section[2] ?? 0);
	const crcLength = 4;
	const end = 3 + length;
	if (section[0] !== PROGRAM_MAP_TABLE_ID || length < crcLength || end > section.length) {
		return failure('invalidResponse', 'MPEG-TS: malformed program map table');
	}
	if (end > PACKET_LENGTH) return failure('invalidResponse', 'MPEG-TS: program map table too long');
	const body = section.subarray(3, end - crcLength);
	const streams = programStreamsOf(body);
	const chosen = streams.filter((stream) => isAudioStreamType(stream.type))[index];
	if (chosen === undefined)
		return failure('invalidResponse', `MPEG-TS: no audio stream ${String(index)}`);
	const first = streams[0];
	if (first === undefined) return failure('invalidResponse', 'MPEG-TS: no elementary stream');
	const entries = [chosen, ...streams.filter((stream) => stream !== chosen)].map((stream) =>
		body.slice(stream.start, stream.end)
	);
	let offset = first.start;
	for (const entry of entries) {
		body.set(entry, offset);
		offset += entry.length;
	}
	const crc = crc32Mpeg2(section.subarray(0, end - crcLength));
	new DataView(section.buffer, section.byteOffset + end - crcLength, crcLength).setUint32(0, crc);
	return success(undefined);
}

let crcTable: Uint32Array | undefined;

/** The CRC-32 of MPEG-2 sections (polynomial 0x04C11DB7, not reflected, no final XOR). */
export function crc32Mpeg2(bytes: Uint8Array): number {
	crcTable ??= Uint32Array.from({ length: 256 }, (_, byte) => {
		let value = byte << 24;
		for (let bit = 0; bit < 8; bit++) {
			value = value & 0x80000000 ? (value << 1) ^ 0x04c11db7 : value << 1;
		}
		return value >>> 0;
	});
	let crc = 0xffffffff;
	for (const byte of bytes) {
		crc = ((crc << 8) ^ (crcTable[((crc >>> 24) ^ byte) & 0xff] ?? 0)) >>> 0;
	}
	return crc;
}
