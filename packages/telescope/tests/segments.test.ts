/**
 * Tests of segment formats: recognising the providers' recorded init segments and segments
 * (fMP4, PNG-wrapped MPEG-TS), refusing unknown ones, and unwrapping Polaris's PNG segments.
 * @module
 */
import { describe, expect, it } from 'vitest';
import { unwrapSegment } from '../src/index.ts';
import { detectSegmentFormat } from '../src/segments.ts';
import { fixtureBytes } from './helpers.ts';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** A PNG made of the given chunks, each with a zero CRC (nothing checks it). */
function png(chunks: readonly (readonly [type: string, data: readonly number[]])[]): Uint8Array {
	const bytes: number[] = [...PNG_SIGNATURE];
	for (const [type, data] of chunks) {
		const length = data.length;
		bytes.push(length >>> 24, (length >>> 16) & 0xff, (length >>> 8) & 0xff, length & 0xff);
		bytes.push(...new TextEncoder().encode(type), ...data, 0, 0, 0, 0);
	}
	return new Uint8Array(bytes);
}

describe('detectSegmentFormat', () => {
	it('recognises fMP4 init segments and segments (Light, Nebula), whatever their names say', () => {
		for (const name of [
			'light-segment-head.bin',
			'nebula-segment-head.bin',
			'light-1080p-init.mp4',
			'nebula-init.mp4'
		]) {
			const bytes = fixtureBytes(name);
			expect(detectSegmentFormat(bytes)).toStrictEqual({
				ok: true,
				value: { container: 'fragmentedMp4', wrappedInPng: false, data: bytes }
			});
		}
	});

	it('recognises an init segment without its ftyp, starting with moov', () => {
		// Nebula's ftyp box is the first 28 bytes.
		const bytes = fixtureBytes('nebula-init.mp4').subarray(28);
		expect(detectSegmentFormat(bytes)).toStrictEqual({
			ok: true,
			value: { container: 'fragmentedMp4', wrappedInPng: false, data: bytes }
		});
	});

	it("recognises Polaris's MPEG-TS wrapped in PNG, and gives its data from the tsDa chunk", () => {
		const format = detectSegmentFormat(fixtureBytes('polaris-segment-head.bin'));
		expect(format).toMatchObject({ ok: true, value: { container: 'mpegTs', wrappedInPng: true } });
		// The chunk's data starts at byte 64, after the signature and the IHDR and IDAT chunks.
		expect(format.ok && [format.value.data.length, format.value.data[0]]).toStrictEqual([
			8192 - 64,
			0x47
		]);
	});

	it('recognises plain MPEG-TS from its sync bytes', () => {
		const mpegTs = new Uint8Array(376);
		mpegTs[0] = 0x47;
		mpegTs[188] = 0x47;
		expect(detectSegmentFormat(mpegTs)).toStrictEqual({
			ok: true,
			value: { container: 'mpegTs', wrappedInPng: false, data: mpegTs }
		});
	});

	it('refuses unknown formats and PNGs without the video chunk', () => {
		const statusOf = (bytes: Uint8Array): string | undefined => {
			const format = detectSegmentFormat(bytes);
			return format.ok ? undefined : format.status;
		};
		expect(statusOf(new TextEncoder().encode('<html>blocked</html>'))).toBe('outdated');
		expect(statusOf(png([['IHDR', [0, 0, 0, 1]]]))).toBe('outdated');
	});
});

describe('unwrapSegment', () => {
	it("returns the tsDa chunk's data", () => {
		const unwrapped = unwrapSegment(
			png([
				['IHDR', [1, 2, 3]],
				['tsDa', [0x47, 9, 8]],
				['IEND', []]
			])
		);
		expect(unwrapped.ok && [...unwrapped.value]).toStrictEqual([0x47, 9, 8]);
	});

	it('returns any other segment unchanged', () => {
		const segment = fixtureBytes('light-segment-head.bin');
		const unwrapped = unwrapSegment(segment);
		expect(unwrapped.ok && unwrapped.value).toBe(segment);
	});

	it('fails on a PNG without a tsDa chunk, or with a truncated one', () => {
		const missing = unwrapSegment(png([['IHDR', [1]]]));
		expect(!missing.ok && missing.error.kind).toBe('invalidResponse');
		const truncated = unwrapSegment(fixtureBytes('polaris-segment-head.bin'));
		expect(!truncated.ok && truncated.error.kind).toBe('invalidResponse');
	});
});
