/**
 * HEVC (H.265) video in MP4 sample entries (`hvc1`, `hev1`): the RFC 6381 codec string a player
 * checks with `MediaSource.isTypeSupported`, read from the decoder configuration record (`hvcC`,
 * ISO/IEC 14496-15, 8.3.3), and whether the picture is HDR, from the entry's colour box (`colr`).
 *
 * @module
 */
import { readType, type Mp4Box } from './mp4-boxes.ts';
import { failure, success, type Result } from './result.ts';

/** Sample entries of HEVC video: `hev1` carries parameter sets in the samples too. */
export const HEVC_SAMPLE_ENTRIES: ReadonlySet<string> = new Set(['hvc1', 'hev1']);

/** Bytes of `hvcC` up to and including `general_level_idc`. */
const PROFILE_TIER_LEVEL_LENGTH = 13;
/** `general_profile_space` as the codec string writes it (ISO/IEC 14496-15, E.3): none for 0. */
const PROFILE_SPACES = ['', 'A', 'B', 'C'] as const;
/** `transfer_characteristics` of PQ (SMPTE ST 2084) and HLG (ARIB STD-B67). */
const HDR_TRANSFERS: ReadonlySet<number> = new Set([16, 18]);

/**
 * The codec string of an HEVC sample entry of type `entryType`, from the content of its `hvcC`
 * (ISO/IEC 14496-15, E.3): the entry type, the profile (after its space's letter, if any), the
 * compatibility flags in reverse bit order in hexadecimal, the tier (`L` or `H`) and level, then
 * the six constraint bytes in hexadecimal, the trailing zero ones left out. For example
 * `hvc1.1.6.L93.B0`: Main profile, Main tier, level 3.1.
 *
 * Fails with `invalidResponse` when the record is cut short.
 */
export function hevcCodec(entryType: string, configuration: Uint8Array): Result<string> {
	if (configuration.length < PROFILE_TIER_LEVEL_LENGTH) {
		return failure('invalidResponse', 'MP4: hvcC is cut short');
	}
	const view = new DataView(
		configuration.buffer,
		configuration.byteOffset,
		configuration.byteLength
	);
	// configurationVersion, then general_profile_space (2 bits), general_tier_flag (1) and
	// general_profile_idc (5), the 32 compatibility flags, 6 constraint bytes, general_level_idc.
	const profileByte = view.getUint8(1);
	const space = PROFILE_SPACES[profileByte >> 6] ?? '';
	const tier = (profileByte & 0x20) === 0 ? 'L' : 'H';
	const profile = profileByte & 0x1f;
	const compatibility = reverseBits(view.getUint32(2));
	const constraints = Array.from(configuration.subarray(6, 12));
	while (constraints.length > 0 && constraints.at(-1) === 0) constraints.pop();
	const level = view.getUint8(12);
	return success(
		[
			entryType,
			`${space}${String(profile)}`,
			compatibility.toString(16),
			`${tier}${String(level)}`,
			...constraints.map((byte) => byte.toString(16).toUpperCase())
		].join('.')
	);
}

/** The 32 bits of `value` in reverse order, as an unsigned number. */
function reverseBits(value: number): number {
	let reversed = 0;
	for (let bit = 0; bit < 32; bit++) {
		reversed = reversed * 2 + ((value >>> bit) & 1);
	}
	return reversed;
}

/**
 * Whether a sample entry's colour box says the picture is HDR: a `colr` of type `nclx` (ISO/IEC
 * 14496-12, 12.1.5) with a PQ or HLG transfer. False without one: the transfer is then only in
 * the parameter sets, which this library doesn't read for HEVC.
 */
export function isHdrColour(children: readonly Mp4Box[]): boolean {
	const colour = children.find((box) => box.type === 'colr')?.content;
	// colour_type, then colour_primaries and transfer_characteristics (16 bits each).
	if (colour === undefined || colour.length < 8 || readType(colour, 0) !== 'nclx') return false;
	const transfer = ((colour[6] ?? 0) << 8) | (colour[7] ?? 0);
	return HDR_TRANSFERS.has(transfer);
}
