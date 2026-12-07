/**
 * AAC configurations: the `esds` box of an fMP4 audio track (ISO/IEC 14496-1 and 14496-3) and
 * the ADTS headers of MPEG-TS audio (ISO/IEC 13818-7), turned into an RFC 6381 codec
 * ("mp4a.40.2" for AAC-LC) and a channel count.
 *
 * @module
 */
import { BitReader } from './bit-reader.ts';
import type { AudioFormat } from './media-format.ts';
import { failure, success, type Result } from './result.ts';

/** `objectTypeIndication` of MPEG-4 audio, whose codec names its audio object type. */
const MPEG4_AUDIO = 0x40;
/** Escape value of a 5-bit audio object type, followed by 6 more bits. */
const ESCAPED_OBJECT_TYPE = 31;
/** Escape value of a sampling frequency index, followed by the frequency in 24 bits. */
const EXPLICIT_FREQUENCY = 15;
/** Channels of each `channelConfiguration` (ISO/IEC 14496-3, table 1.19); 0 means "see elsewhere". */
const CHANNELS_BY_CONFIGURATION: readonly (number | undefined)[] = [undefined, 1, 2, 3, 4, 5, 6, 8];

/** Tags of the MPEG-4 descriptors an `esds` box nests. */
const ES_DESCRIPTOR = 0x03;
const DECODER_CONFIG_DESCRIPTOR = 0x04;
const DECODER_SPECIFIC_INFO = 0x05;

/**
 * Reads the payload of an `esds` box (after its version and flags). `sampleEntryChannels` is
 * the channel count of its `mp4a` sample entry, used when the configuration doesn't give one.
 *
 * Fails with `invalidResponse` when a descriptor is missing or cut short.
 */
export function parseElementaryStreamDescriptor(
	payload: Uint8Array,
	sampleEntryChannels: number | undefined
): Result<AudioFormat> {
	const elementaryStream = findDescriptor(payload, ES_DESCRIPTOR);
	if (elementaryStream === undefined) return failure('invalidResponse', 'esds: no ES descriptor');
	const flags = elementaryStream[2];
	if (flags === undefined) return failure('invalidResponse', 'esds: ES descriptor is cut short');
	// ES_ID, flags, then the optional fields the flags announce.
	let offset = 3;
	if (flags & 0x80) offset += 2;
	if (flags & 0x40) offset += 1 + (elementaryStream[offset] ?? 0);
	if (flags & 0x20) offset += 2;
	const decoderConfig = findDescriptor(
		elementaryStream.subarray(offset),
		DECODER_CONFIG_DESCRIPTOR
	);
	const objectType = decoderConfig?.[0];
	if (decoderConfig === undefined || objectType === undefined) {
		return failure('invalidResponse', 'esds: no decoder configuration');
	}
	if (objectType !== MPEG4_AUDIO) {
		// Other audio (MPEG-2 AAC, MP3) is named by its objectTypeIndication alone.
		const codec = `mp4a.${objectType.toString(16).padStart(2, '0').toUpperCase()}`;
		return success({ codec, channels: sampleEntryChannels });
	}
	// objectTypeIndication, streamType, bufferSizeDB, maxBitrate and avgBitrate take 13 bytes.
	const specificInfo = findDescriptor(decoderConfig.subarray(13), DECODER_SPECIFIC_INFO);
	if (specificInfo === undefined) {
		return failure('invalidResponse', 'esds: no AudioSpecificConfig');
	}
	return parseAudioSpecificConfig(specificInfo, sampleEntryChannels);
}

/**
 * Reads the first ADTS frame header found in `bytes` (the payload of an MPEG-TS audio stream),
 * or `undefined` when none starts there.
 */
export function findAdtsHeader(bytes: Uint8Array): AudioFormat | undefined {
	for (let offset = 0; offset + 7 <= bytes.length; offset++) {
		const header = readAdtsHeader(bytes.subarray(offset, offset + 7));
		if (header !== undefined) return header;
	}
	return undefined;
}

/** The AAC audio of a 7-byte ADTS header, or `undefined` when the bytes aren't one. */
function readAdtsHeader(bytes: Uint8Array): AudioFormat | undefined {
	const reader = new BitReader(bytes);
	const sync = reader.bits(12);
	reader.skip(1); // ID: MPEG-4 or MPEG-2, same object types
	const layer = reader.bits(2);
	reader.skip(1); // protection_absent
	const profile = reader.bits(2);
	const frequencyIndex = reader.bits(4);
	reader.skip(1); // private_bit
	const configuration = reader.bits(3);
	// A sync word alone shows up in any data; a layer of 0 and a known frequency narrow it down.
	if (reader.exhausted || sync !== 0xfff || layer !== 0 || frequencyIndex >= 13) return undefined;
	// ADTS stores the audio object type minus one.
	return {
		codec: `mp4a.40.${String(profile + 1)}`,
		channels: CHANNELS_BY_CONFIGURATION[configuration]
	};
}

/** Reads an AudioSpecificConfig (ISO/IEC 14496-3, 1.6.2.1) up to its channel configuration. */
function parseAudioSpecificConfig(
	bytes: Uint8Array,
	sampleEntryChannels: number | undefined
): Result<AudioFormat> {
	const reader = new BitReader(bytes);
	let objectType = reader.bits(5);
	if (objectType === ESCAPED_OBJECT_TYPE) objectType = 32 + reader.bits(6);
	if (reader.bits(4) === EXPLICIT_FREQUENCY) reader.skip(24);
	const configuration = reader.bits(4);
	if (reader.exhausted || objectType === 0) {
		return failure('invalidResponse', 'esds: AudioSpecificConfig is cut short or invalid');
	}
	return success({
		codec: `mp4a.40.${String(objectType)}`,
		channels: CHANNELS_BY_CONFIGURATION[configuration] ?? sampleEntryChannels
	});
}

/**
 * The content of the first descriptor with `tag` among those `bytes` starts with, or
 * `undefined` when there is none or it is cut short. Descriptor sizes take 1 to 4 bytes of 7
 * bits each.
 */
function findDescriptor(bytes: Uint8Array, tag: number): Uint8Array | undefined {
	let offset = 0;
	while (offset < bytes.length) {
		const currentTag = bytes[offset++];
		let size = 0;
		for (let count = 0; count < 4; count++) {
			const byte = bytes[offset++];
			if (byte === undefined) return undefined;
			size = size * 128 + (byte & 0x7f);
			if ((byte & 0x80) === 0) break;
		}
		if (offset + size > bytes.length) return undefined;
		if (currentTag === tag) return bytes.subarray(offset, offset + size);
		offset += size;
	}
	return undefined;
}
