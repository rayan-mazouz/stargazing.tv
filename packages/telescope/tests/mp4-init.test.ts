/**
 * Tests of fMP4 init segments, on the providers' recorded ones: video and audio tracks, an
 * audio-only rendition, and malformed, cut or unknown boxes.
 * @module
 */
import { describe, expect, it } from 'vitest';
import { parseInitSegment } from '../src/mp4-init.ts';
import type { Result } from '../src/result.ts';
import { fixtureBytes } from './helpers.ts';

/** The message of a failed result; fails the test on a success. */
function failureOf(result: Result<unknown>): string {
	if (result.ok) expect.unreachable('expected a failure');
	expect(result.error.kind).toBe('invalidResponse');
	return result.error.message;
}

/** A copy of `bytes` with `values` written at `offset`. */
function patched(bytes: Uint8Array, offset: number, values: readonly number[]): Uint8Array {
	const copy = bytes.slice();
	copy.set(values, offset);
	return copy;
}

const ascii = (text: string): number[] => Array.from(new TextEncoder().encode(text));

describe('parseInitSegment', () => {
	it("reads Nebula's H.264 video and AAC audio, with the real picture size", () => {
		expect(parseInitSegment(fixtureBytes('nebula-init.mp4'))).toStrictEqual({
			ok: true,
			value: {
				video: { codec: 'avc1.4d4032', width: 2592, height: 1080, frameRate: 23.976, hdr: false },
				audio: { codec: 'mp4a.40.2', channels: 2 }
			}
		});
		expect(parseInitSegment(fixtureBytes('nebula-720p-init.mp4'))).toStrictEqual({
			ok: true,
			value: {
				video: { codec: 'avc1.4d4020', width: 1728, height: 720, frameRate: 23.976, hdr: false },
				audio: { codec: 'mp4a.40.2', channels: 2 }
			}
		});
	});

	it('reads a video-only init segment, whose audio is a separate rendition', () => {
		for (const name of ['nebula-squid-game-1080p-init.mp4', 'light-1080p-init.mp4']) {
			expect(parseInitSegment(fixtureBytes(name))).toStrictEqual({
				ok: true,
				value: {
					video: { codec: 'avc1.640028', width: 1920, height: 1080, frameRate: 23.976, hdr: false },
					audio: undefined
				}
			});
		}
	});

	it("reads an audio rendition's init segment", () => {
		expect(parseInitSegment(fixtureBytes('nebula-squid-game-audio-init.mp4'))).toStrictEqual({
			ok: true,
			value: { video: undefined, audio: { codec: 'mp4a.40.2', channels: 2 } }
		});
	});

	it("reads QuickTime's init segments: the media's handler, esds in wave, a zero terminator", () => {
		// FFmpeg's `-f mov` output, and a copy whose video sample entry ends with a 32-bit zero.
		for (const name of ['ffmpeg-quicktime-init.mp4', 'ffmpeg-quicktime-terminated-init.mp4']) {
			expect(parseInitSegment(fixtureBytes(name))).toStrictEqual({
				ok: true,
				value: {
					video: { codec: 'avc1.42c00a', width: 64, height: 48, frameRate: 25, hdr: false },
					audio: { codec: 'mp4a.40.2', channels: 2 }
				}
			});
		}
	});

	it('reads an init segment followed by the start of a media segment, cut anywhere', () => {
		const init = fixtureBytes('nebula-init.mp4');
		const segment = fixtureBytes('nebula-segment-head.bin');
		const expected = {
			ok: true,
			value: {
				video: { codec: 'avc1.4d4032', width: 2592, height: 1080, frameRate: 23.976, hdr: false },
				audio: { codec: 'mp4a.40.2', channels: 2 }
			}
		};
		// The segment's boxes: styp (24 bytes), sidx (52), then a moof the 1024 bytes cut.
		for (const length of [4, 24, 40, 1024]) {
			const head = new Uint8Array([...init, ...segment.subarray(0, length)]);
			expect(parseInitSegment(head)).toStrictEqual(expected);
		}
	});

	it('refuses cut, malformed and foreign data', () => {
		const init = fixtureBytes('nebula-init.mp4');
		expect(failureOf(parseInitSegment(init.subarray(0, 700)))).toBe(
			'MP4: box is cut short or has an invalid size'
		);
		expect(failureOf(parseInitSegment(new TextEncoder().encode('<html>blocked</html>')))).toBe(
			'MP4: box is cut short or has an invalid size'
		);
		expect(failureOf(parseInitSegment(new Uint8Array([0, 0, 0, 4, ...ascii('ftyp')])))).toBe(
			'MP4: box is cut short or has an invalid size'
		);
		expect(failureOf(parseInitSegment(init.subarray(0, 28)))).toBe('MP4: no moov box');
		expect(failureOf(parseInitSegment(new Uint8Array()))).toBe('MP4: no moov box');
	});

	it("refuses a codec it can't describe, and incomplete codec configurations", () => {
		const init = fixtureBytes('nebula-init.mp4');
		// The video sample entry's type sits at 469, the avcC's parameter set count at 564 and the
		// esds's first descriptor tag at 1079 (see the boxes with any MP4 inspector).
		expect(failureOf(parseInitSegment(patched(init, 469, ascii('av01'))))).toBe(
			'MP4: unknown video sample entry av01'
		);
		expect(failureOf(parseInitSegment(patched(init, 469, ascii('hvc1'))))).toBe(
			'MP4: hvc1 has no hvcC box'
		);
		expect(failureOf(parseInitSegment(patched(init, 1035, ascii('ac-3'))))).toBe(
			'MP4: unknown audio sample entry ac-3'
		);
		expect(failureOf(parseInitSegment(patched(init, 564, [0xe0])))).toBe(
			'MP4: avcC holds no complete sequence parameter set'
		);
		expect(failureOf(parseInitSegment(patched(init, 1079, [0x09])))).toBe('esds: no ES descriptor');
	});
});
