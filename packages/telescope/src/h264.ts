/**
 * H.264 sequence parameter sets (ITU-T H.264, 7.3.2.1.1 and Annex E): the profile, constraint
 * flags and level that make a codec string, the picture size after cropping, the frame rate
 * (when the stream declares a fixed one) and the transfer function.
 *
 * @module
 */
import { BitReader } from './bit-reader.ts';
import type { VideoFormat } from './media-format.ts';
import { failure, success, type Result } from './result.ts';

/** `nal_unit_type` of a sequence parameter set. */
export const SPS_NAL_UNIT_TYPE = 7;

/** Profiles whose parameter sets carry chroma format, bit depths and scaling matrices. */
const HIGH_PROFILES = new Set([100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135]);

/** `aspect_ratio_idc` value followed by an explicit sample aspect ratio. */
const EXTENDED_SAMPLE_ASPECT_RATIO = 255;

/** `transfer_characteristics` of PQ (SMPTE ST 2084) and HLG (ARIB STD-B67). */
const HDR_TRANSFERS = new Set([16, 18]);

/** Frame rates are rounded to this many decimals (23.976). */
const FRAME_RATE_DECIMALS = 3;

/**
 * Highest frame rate believed: a higher one is a timing clock rather than the video's rate
 * (an encoder's 1/1000 time base gives 1000), which `mediaCapabilities.decodingInfo` refuses.
 */
const MAX_FRAME_RATE = 240;

/**
 * Reads a sequence parameter set NAL unit (its one-byte header included, emulation prevention
 * bytes still in place), as an avcC box or an Annex B stream holds it.
 *
 * Fails with `invalidResponse` when it isn't one, or is cut short.
 */
export function parseSequenceParameterSet(nalUnit: Uint8Array): Result<VideoFormat> {
	if (((nalUnit[0] ?? 0) & 0x1f) !== SPS_NAL_UNIT_TYPE) {
		return failure('invalidResponse', 'H.264: not a sequence parameter set');
	}
	const reader = new BitReader(removeEmulationPrevention(nalUnit.subarray(1)));
	const profile = reader.bits(8);
	const constraints = reader.bits(8);
	const level = reader.bits(8);
	reader.unsignedExpGolomb(); // seq_parameter_set_id
	let chromaFormat = 1;
	let separateColourPlanes = false;
	if (HIGH_PROFILES.has(profile)) {
		chromaFormat = reader.unsignedExpGolomb();
		if (chromaFormat === 3) separateColourPlanes = reader.flag();
		reader.unsignedExpGolomb(); // bit_depth_luma_minus8
		reader.unsignedExpGolomb(); // bit_depth_chroma_minus8
		reader.skip(1); // qpprime_y_zero_transform_bypass_flag
		if (reader.flag()) skipScalingMatrix(reader, chromaFormat === 3 ? 12 : 8);
	}
	reader.unsignedExpGolomb(); // log2_max_frame_num_minus4
	skipPictureOrderCount(reader);
	reader.unsignedExpGolomb(); // max_num_ref_frames
	reader.skip(1); // gaps_in_frame_num_value_allowed_flag
	const widthInMacroblocks = reader.unsignedExpGolomb() + 1;
	const heightInMapUnits = reader.unsignedExpGolomb() + 1;
	const framesOnly = reader.flag();
	if (!framesOnly) reader.skip(1); // mb_adaptive_frame_field_flag
	reader.skip(1); // direct_8x8_inference_flag
	const crop = reader.flag()
		? {
				left: reader.unsignedExpGolomb(),
				right: reader.unsignedExpGolomb(),
				top: reader.unsignedExpGolomb(),
				bottom: reader.unsignedExpGolomb()
			}
		: { left: 0, right: 0, top: 0, bottom: 0 };
	const usability = reader.flag() ? readVideoUsability(reader) : undefined;
	if (reader.exhausted)
		return failure('invalidResponse', 'H.264: sequence parameter set is cut short');

	// Table 6-1 and equations 7-19 to 7-22: cropping counts in chroma samples.
	const chromaArrayType = separateColourPlanes ? 0 : chromaFormat;
	const fieldFactor = framesOnly ? 1 : 2;
	const cropUnitX = chromaArrayType === 1 || chromaArrayType === 2 ? 2 : 1;
	const cropUnitY = (chromaArrayType === 1 ? 2 : 1) * fieldFactor;
	const width = widthInMacroblocks * 16 - cropUnitX * (crop.left + crop.right);
	const height = heightInMapUnits * 16 * fieldFactor - cropUnitY * (crop.top + crop.bottom);
	if (width <= 0 || height <= 0) {
		return failure('invalidResponse', 'H.264: sequence parameter set crops the whole picture');
	}
	return success({
		codec: `avc1.${hex(profile)}${hex(constraints)}${hex(level)}`,
		width,
		height,
		frameRate: usability?.frameRate,
		hdr: usability?.hdr ?? false
	});
}

/**
 * The NAL unit's payload without its emulation prevention bytes: every `00 00 03` becomes
 * `00 00` (7.4.1).
 */
function removeEmulationPrevention(bytes: Uint8Array): Uint8Array {
	const result = new Uint8Array(bytes.length);
	let length = 0;
	let zeros = 0;
	for (const byte of bytes) {
		if (zeros >= 2 && byte === 3) {
			zeros = 0;
			continue;
		}
		zeros = byte === 0 ? zeros + 1 : 0;
		result[length++] = byte;
	}
	return result.subarray(0, length);
}

/** Skips `seq_scaling_list_present_flag`s and the scaling lists they announce (7.3.2.1.1.1). */
function skipScalingMatrix(reader: BitReader, count: number): void {
	for (let index = 0; index < count; index++) {
		if (!reader.flag()) continue;
		const size = index < 6 ? 16 : 64;
		let last = 8;
		let next = 8;
		for (let entry = 0; entry < size && next !== 0 && !reader.exhausted; entry++) {
			next = (last + reader.signedExpGolomb() + 256) % 256;
			last = next === 0 ? last : next;
		}
	}
}

/** Skips the picture order count fields, whose layout depends on `pic_order_cnt_type`. */
function skipPictureOrderCount(reader: BitReader): void {
	const type = reader.unsignedExpGolomb();
	if (type === 0) {
		reader.unsignedExpGolomb(); // log2_max_pic_order_cnt_lsb_minus4
	} else if (type === 1) {
		reader.skip(1); // delta_pic_order_always_zero_flag
		reader.signedExpGolomb(); // offset_for_non_ref_pic
		reader.signedExpGolomb(); // offset_for_top_to_bottom_field
		const cycle = reader.unsignedExpGolomb();
		for (let index = 0; index < cycle && !reader.exhausted; index++) reader.signedExpGolomb();
	}
}

/** Reads the video usability information up to its timing (Annex E.1.1). */
function readVideoUsability(reader: BitReader): {
	readonly frameRate: number | undefined;
	readonly hdr: boolean;
} {
	if (reader.flag() && reader.bits(8) === EXTENDED_SAMPLE_ASPECT_RATIO) reader.skip(32);
	if (reader.flag()) reader.skip(1); // overscan_appropriate_flag
	let transfer: number | undefined;
	if (reader.flag()) {
		reader.skip(4); // video_format, video_full_range_flag
		if (reader.flag()) {
			reader.skip(8); // colour_primaries
			transfer = reader.bits(8);
			reader.skip(8); // matrix_coefficients
		}
	}
	if (reader.flag()) {
		reader.unsignedExpGolomb(); // chroma_sample_loc_type_top_field
		reader.unsignedExpGolomb(); // chroma_sample_loc_type_bottom_field
	}
	let frameRate: number | undefined;
	if (reader.flag()) {
		const unitsInTick = reader.bits(32);
		const timeScale = reader.bits(32);
		// Without fixed_frame_rate_flag, the timing is only a clock and frames may come at any pace
		// (E.2.1); with it, a frame lasts two ticks.
		const fixedFrameRate = reader.flag();
		const rate = timeScale / (2 * unitsInTick);
		if (fixedFrameRate && unitsInTick > 0 && rate > 0 && rate <= MAX_FRAME_RATE) {
			const factor = 10 ** FRAME_RATE_DECIMALS;
			frameRate = Math.round(rate * factor) / factor;
		}
	}
	return { frameRate, hdr: transfer !== undefined && HDR_TRANSFERS.has(transfer) };
}

function hex(byte: number): string {
	return byte.toString(16).padStart(2, '0');
}
