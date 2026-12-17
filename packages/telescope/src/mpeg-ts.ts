/**
 * The start of an MPEG-TS segment (ISO/IEC 13818-1): its program tables name the video and
 * audio streams, whose first packets are reassembled to read the H.264 sequence parameter set
 * and the first ADTS header.
 *
 * @module
 */
import { findAdtsHeader } from './aac.ts';
import { parseSequenceParameterSet, SPS_NAL_UNIT_TYPE } from './h264.ts';
import type { AudioFormat, MediaFormat, VideoFormat } from './media-format.ts';
import { failure, success, type Result } from './result.ts';

export const PACKET_LENGTH = 188;
const SYNC_BYTE = 0x47;
/** The packet identifier of the program association table. */
const PROGRAM_ASSOCIATION_PID = 0;
/** `stream_type`s this library describes: H.264 video and AAC audio in ADTS frames. */
const H264_STREAM_TYPE = 0x1b;
const ADTS_AAC_STREAM_TYPE = 0x0f;
/** Other video and audio `stream_type`s, to tell a codec change from a stream without video. */
const OTHER_VIDEO_STREAM_TYPES = new Set([0x01, 0x02, 0x10, 0x24, 0x42, 0xea]);
const OTHER_AUDIO_STREAM_TYPES = new Set([0x03, 0x04, 0x11, 0x81, 0x87]);
/** Whether a `stream_type` is audio. */
export function isAudioStreamType(type: number): boolean {
	return type === ADTS_AAC_STREAM_TYPE || OTHER_AUDIO_STREAM_TYPES.has(type);
}
/**
 * Assumed for an ADTS stream whose first header lies past the bytes read: AAC-LC, the only
 * profile the providers were seen to serve (December 2026).
 */
const ASSUMED_AUDIO: AudioFormat = { codec: 'mp4a.40.2', channels: undefined };

/** One transport stream packet's identifier and payload. */
export interface Packet {
	readonly pid: number;
	/** True when a PES packet or a table section starts in this payload. */
	readonly unitStart: boolean;
	readonly payload: Uint8Array;
}

/** An elementary stream a program map table lists. */
export interface ProgramStream {
	readonly type: number;
	readonly pid: number;
	/** Its descriptors (`ISO_639_language_descriptor` and others). */
	readonly descriptors: Uint8Array;
}

/**
 * Reads the video and audio of an MPEG-TS segment from its first bytes (packets cut at the end
 * are ignored).
 *
 * Fails with `invalidResponse` when the packets or tables are malformed, the bytes end before
 * the program tables or the sequence parameter set, or a stream uses a codec this library
 * can't describe. The audio is assumed AAC-LC when its first ADTS header lies past the end.
 */
export function parseTransportStreamHead(bytes: Uint8Array): Result<MediaFormat> {
	const packets = readPackets(bytes);
	if (!packets.ok) return packets;
	const streams = readProgramStreams(packets.value);
	if (!streams.ok) return streams;
	const video = streams.value.find(
		(stream) => stream.type === H264_STREAM_TYPE || OTHER_VIDEO_STREAM_TYPES.has(stream.type)
	);
	const audio = streams.value.find((stream) => isAudioStreamType(stream.type));
	if (video === undefined && audio === undefined) {
		return failure('invalidResponse', 'MPEG-TS: no video or audio stream');
	}
	const videoFormat = video === undefined ? success(undefined) : readVideo(packets.value, video);
	if (!videoFormat.ok) return videoFormat;
	const audioFormat = audio === undefined ? success(undefined) : readAudio(packets.value, audio);
	if (!audioFormat.ok) return audioFormat;
	return success({ video: videoFormat.value, audio: audioFormat.value });
}

/** The H.264 video of `stream`, from the first sequence parameter set of its first PES packet. */
function readVideo(packets: readonly Packet[], stream: ProgramStream): Result<VideoFormat> {
	if (stream.type !== H264_STREAM_TYPE) {
		return failure('invalidResponse', `MPEG-TS: unknown video stream type ${hex(stream.type)}`);
	}
	const data = firstPesData(packets, stream.pid);
	if (!data.ok) return data;
	const sequenceParameterSet = findSequenceParameterSet(data.value);
	if (sequenceParameterSet === undefined) {
		return failure('invalidResponse', 'MPEG-TS: no sequence parameter set in the bytes read');
	}
	return parseSequenceParameterSet(sequenceParameterSet);
}

/**
 * The AAC audio of `stream`, from its first ADTS header, or assumed when none was read (its
 * first PES packet starts past the bytes read, or is cut before a header).
 */
function readAudio(packets: readonly Packet[], stream: ProgramStream): Result<AudioFormat> {
	if (stream.type !== ADTS_AAC_STREAM_TYPE) {
		return failure('invalidResponse', `MPEG-TS: unknown audio stream type ${hex(stream.type)}`);
	}
	const data = firstPesData(packets, stream.pid);
	return success((data.ok ? findAdtsHeader(data.value) : undefined) ?? ASSUMED_AUDIO);
}

/**
 * Splits `bytes` into packets, leaving out a last one cut short.
 *
 * Fails with `invalidResponse` when a packet doesn't start with the sync byte or its adaptation
 * field runs past it.
 */
export function readPackets(bytes: Uint8Array): Result<readonly Packet[]> {
	const packets: Packet[] = [];
	for (let start = 0; start + PACKET_LENGTH <= bytes.length; start += PACKET_LENGTH) {
		const packet = bytes.subarray(start, start + PACKET_LENGTH);
		const [sync = 0, first = 0, second = 0, third = 0, adaptationLength = 0] = packet;
		if (sync !== SYNC_BYTE) return failure('invalidResponse', 'MPEG-TS: lost the sync byte');
		const adaptationControl = (third >> 4) & 3;
		const payloadStart = adaptationControl & 2 ? 5 + adaptationLength : 4;
		if (payloadStart > PACKET_LENGTH) {
			return failure('invalidResponse', 'MPEG-TS: adaptation field runs past its packet');
		}
		packets.push({
			pid: ((first & 0x1f) << 8) | second,
			unitStart: (first & 0x40) !== 0,
			payload: adaptationControl & 1 ? packet.subarray(payloadStart) : new Uint8Array()
		});
	}
	return success(packets);
}

/**
 * The elementary streams of the first program, from the program association table and that
 * program's map table, each read from the first packet that starts it.
 */
export function readProgramStreams(packets: readonly Packet[]): Result<readonly ProgramStream[]> {
	const mapPid = readProgramMapPid(packets);
	if (!mapPid.ok) return mapPid;
	const map = readSection(packets, mapPid.value, 0x02);
	if (!map.ok) return map;
	return success(programStreamsOf(map.value));
}

/** The packet identifier of the first program's map table, from the program association table. */
export function readProgramMapPid(packets: readonly Packet[]): Result<number> {
	const association = readSection(packets, PROGRAM_ASSOCIATION_PID, 0x00);
	if (!association.ok) return association;
	let mapPid: number | undefined;
	// Program entries of 4 bytes follow the 5 bytes after section_length; program 0 is the network.
	for (
		let offset = 5;
		offset + 4 <= association.value.length && mapPid === undefined;
		offset += 4
	) {
		const program = readUint16(association.value, offset);
		if (program !== 0) mapPid = readUint16(association.value, offset + 2) & 0x1fff;
	}
	if (mapPid === undefined) return failure('invalidResponse', 'MPEG-TS: no program');
	return success(mapPid);
}

/**
 * The elementary streams of a program map table's section (its bytes after `section_length`,
 * without the CRC), each with where its entry starts and ends in it.
 */
export function programStreamsOf(
	section: Uint8Array
): readonly (ProgramStream & { readonly start: number; readonly end: number })[] {
	const streams: (ProgramStream & { start: number; end: number })[] = [];
	// PCR_PID and program_info_length, then the program descriptors, then each stream.
	let offset = 9 + (readUint16(section, 7) & 0x0fff);
	while (offset + 5 <= section.length) {
		const end = Math.min(offset + 5 + (readUint16(section, offset + 3) & 0x0fff), section.length);
		streams.push({
			type: section[offset] ?? 0,
			pid: readUint16(section, offset + 1) & 0x1fff,
			descriptors: section.subarray(offset + 5, end),
			start: offset,
			end
		});
		offset = end;
	}
	return streams;
}

/**
 * The bytes of a table section after its `section_length` field, without its CRC, from the
 * first packet of `pid` that starts one. Sections longer than a packet aren't read: the
 * providers' tables are a few dozen bytes.
 */
export function readSection(
	packets: readonly Packet[],
	pid: number,
	tableId: number
): Result<Uint8Array> {
	const name = tableId === 0x00 ? 'program association table' : 'program map table';
	const payload = packets.find((packet) => packet.pid === pid && packet.unitStart)?.payload;
	if (payload === undefined) return failure('invalidResponse', `MPEG-TS: no ${name}`);
	const section = payload.subarray(1 + (payload[0] ?? 0));
	const length = ((section[1] ?? 0) & 0x0f) * 256 + (section[2] ?? 0);
	const crcLength = 4;
	if (section[0] !== tableId || length < crcLength || 3 + length > section.length) {
		return failure('invalidResponse', `MPEG-TS: malformed ${name}`);
	}
	return success(section.subarray(3, 3 + length - crcLength));
}

/**
 * The data of the first PES packet of `pid`, reassembled from its packets up to the next one
 * that starts a PES packet (or the end of the bytes read), without the PES header.
 */
function firstPesData(packets: readonly Packet[], pid: number): Result<Uint8Array> {
	const first = packets.findIndex((packet) => packet.pid === pid && packet.unitStart);
	const payloads: Uint8Array[] = [];
	for (const [index, packet] of packets.entries()) {
		if (first === -1 || index < first || packet.pid !== pid) continue;
		if (index > first && packet.unitStart) break;
		payloads.push(packet.payload);
	}
	const pes = concatenate(payloads);
	// packet_start_code_prefix, stream_id, PES_packet_length, two flag bytes, PES_header_data_length.
	const headerLength = 9 + (pes[8] ?? 0);
	if (pes[0] !== 0 || pes[1] !== 0 || pes[2] !== 1 || headerLength > pes.length) {
		return failure('invalidResponse', 'MPEG-TS: malformed or missing PES packet');
	}
	return success(pes.subarray(headerLength));
}

/**
 * The first sequence parameter set NAL unit in Annex B data (header byte included), up to the
 * next start code or the end of `data`.
 */
function findSequenceParameterSet(data: Uint8Array): Uint8Array | undefined {
	for (let index = 0; index + 3 < data.length; index++) {
		if (data[index] !== 0 || data[index + 1] !== 0 || data[index + 2] !== 1) continue;
		if (((data[index + 3] ?? 0) & 0x1f) !== SPS_NAL_UNIT_TYPE) continue;
		const start = index + 3;
		for (let end = start + 1; end + 2 < data.length; end++) {
			if (data[end] === 0 && data[end + 1] === 0 && (data[end + 2] ?? 0) <= 1) {
				return data.subarray(start, end);
			}
		}
		return data.subarray(start);
	}
	return undefined;
}

function concatenate(parts: readonly Uint8Array[]): Uint8Array {
	const result = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
	let offset = 0;
	for (const part of parts) {
		result.set(part, offset);
		offset += part.length;
	}
	return result;
}

function readUint16(bytes: Uint8Array, offset: number): number {
	return (bytes[offset] ?? 0) * 256 + (bytes[offset + 1] ?? 0);
}

function hex(value: number): string {
	return `0x${value.toString(16).padStart(2, '0')}`;
}
