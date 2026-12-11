/**
 * Makes the end-to-end suites' fake stream media with ffmpeg, into `tests/fixtures/media/`
 * (committed; the tests read it and never need ffmpeg): an 8-second clip of ffmpeg's test
 * pattern and a tone, in H.264 (constrained baseline, 160×90, 6 frames a second, a keyframe
 * every 4 seconds) and AAC (mono, 48 kHz), kept to a few kilobits a second, then cut by ffmpeg's
 * HLS muxer as one MPEG-TS segment and as one fragmented MP4 segment with its init segment.
 * Whole numbers of video frames (48) and AAC frames (375) fill the 8 seconds exactly, so the
 * fake host can serve the clip again and again as one continuous stream
 * (`tests/services/media.ts`). Run by hand with `just test-media`.
 * @module
 */

import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUTPUT = fileURLToPath(new URL('../tests/fixtures/media/', import.meta.url));

/** Runs ffmpeg with `arguments_`, quietly. */
function ffmpeg(...arguments_: string[]): void {
	execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...arguments_], {
		stdio: 'inherit'
	});
}

/** ffmpeg's HLS muxer over the clip, as one segment of the given type. */
function cut(clip: string, folder: string, ...segmentArguments: string[]): void {
	mkdirSync(folder);
	ffmpeg(
		...['-i', clip, '-c', 'copy', '-f', 'hls', '-hls_time', '8', '-hls_playlist_type', 'vod'],
		...segmentArguments,
		join(folder, 'index.m3u8')
	);
}

const work = mkdtempSync(join(tmpdir(), 'stargazing-test-media-'));
try {
	const clip = join(work, 'clip.ts');
	ffmpeg(
		...['-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=6'],
		// AAC's encoder adds a frame of priming: 7.97 s of tone fill the other 374 frames.
		...['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=7.97'],
		...['-t', '8', '-c:v', 'libx264', '-profile:v', 'baseline', '-level', '3.0'],
		...['-g', '24', '-keyint_min', '24', '-sc_threshold', '0', '-b:v', '12k'],
		...['-c:a', 'aac', '-b:a', '12k', '-ac', '1', '-f', 'mpegts', clip]
	);
	const mpegTs = join(work, 'mpeg-ts');
	cut(clip, mpegTs, '-hls_segment_filename', join(mpegTs, 'segment-%d.ts'));
	const fragmentedMp4 = join(work, 'fragmented-mp4');
	cut(
		clip,
		fragmentedMp4,
		...['-hls_segment_type', 'fmp4', '-hls_fmp4_init_filename', 'init.mp4'],
		// MPEG-TS carries AAC in ADTS frames, which MP4 doesn't.
		...['-bsf:a', 'aac_adtstoasc'],
		...['-hls_segment_filename', join(fragmentedMp4, 'segment-%d.m4s')]
	);
	mkdirSync(OUTPUT, { recursive: true });
	copyFileSync(join(mpegTs, 'segment-0.ts'), join(OUTPUT, 'segment.mpegts'));
	copyFileSync(join(fragmentedMp4, 'init.mp4'), join(OUTPUT, 'init.mp4'));
	copyFileSync(join(fragmentedMp4, 'segment-0.m4s'), join(OUTPUT, 'segment.m4s'));
} finally {
	rmSync(work, { recursive: true, force: true });
}
