/**
 * The fake stream host's media, made with ffmpeg once per machine into
 * `node_modules/.cache/end-to-end-media/` (out of git and of every tool's way): an 8-second H.264
 * and AAC clip, looped without re-encoding into a stream longer than any fixture's runtime (the
 * placeholder rule hides a stream much shorter than its title), cut into 4-second segments twice:
 * MPEG-TS, and fragmented MP4 with its init segment. Looping a copy takes seconds and keeps the
 * files small; the picture is ffmpeg's test pattern.
 * @module
 */

import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

/** Where the media is made. */
export const MEDIA_FOLDER = fileURLToPath(
	new URL('../../node_modules/.cache/end-to-end-media/', import.meta.url)
);

/** How long the looped stream lasts, in seconds: past Spirited Away's 125 minutes. */
export const STREAM_DURATION = 130 * 60;

/** The clip looped into the stream, in seconds; a multiple of the segment duration. */
const CLIP_DURATION = 8;

/** How long a segment lasts, in seconds. */
export const SEGMENT_DURATION = 4;

/** Written last, so an interrupted run makes the media again. */
const READY_FILE = `${MEDIA_FOLDER}ready`;

/** Settings shared by both cuts: the loop and the playlist. */
function segmentArguments(folder: string, extension: string): string[] {
	return [
		'-stream_loop',
		String(STREAM_DURATION / CLIP_DURATION - 1),
		'-i',
		`${MEDIA_FOLDER}clip.ts`,
		'-c',
		'copy',
		'-f',
		'hls',
		'-hls_time',
		String(SEGMENT_DURATION),
		'-hls_playlist_type',
		'vod',
		'-hls_segment_filename',
		`${MEDIA_FOLDER}${folder}/segment-%05d.${extension}`
	];
}

/** Makes the media unless it is ready already. */
export async function prepareMedia(): Promise<void> {
	if (existsSync(READY_FILE)) return;
	rmSync(MEDIA_FOLDER, { recursive: true, force: true });
	mkdirSync(`${MEDIA_FOLDER}ts`, { recursive: true });
	mkdirSync(`${MEDIA_FOLDER}fmp4`, { recursive: true });
	const ffmpeg = (...arguments_: string[]): Promise<unknown> =>
		promisify(execFile)('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...arguments_]);
	await ffmpeg(
		'-f',
		'lavfi',
		'-i',
		'testsrc2=size=160x90:rate=6',
		'-f',
		'lavfi',
		'-i',
		'sine=frequency=440:sample_rate=44100',
		'-t',
		String(CLIP_DURATION),
		'-c:v',
		'libx264',
		'-profile:v',
		'baseline',
		'-level',
		'3.0',
		'-g',
		'24',
		'-keyint_min',
		'24',
		'-sc_threshold',
		'0',
		'-b:v',
		'16k',
		'-c:a',
		'aac',
		'-b:a',
		'16k',
		'-ac',
		'1',
		'-f',
		'mpegts',
		`${MEDIA_FOLDER}clip.ts`
	);
	await ffmpeg(...segmentArguments('ts', 'ts'), `${MEDIA_FOLDER}ts/index.m3u8`);
	await ffmpeg(
		...segmentArguments('fmp4', 'm4s'),
		'-hls_segment_type',
		'fmp4',
		// MPEG-TS carries AAC in ADTS frames, which MP4 doesn't.
		'-bsf:a',
		'aac_adtstoasc',
		'-hls_fmp4_init_filename',
		'init.mp4',
		`${MEDIA_FOLDER}fmp4/index.m3u8`
	);
	writeFileSync(READY_FILE, '');
}
