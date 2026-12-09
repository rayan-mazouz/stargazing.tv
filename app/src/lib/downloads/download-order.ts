/**
 * The order a download writes its file in, and where it resumes. The file is a sequence of
 * pieces: the init segment (fragmented MP4), then the segments. A stream with separate audio
 * interleaves both tracks' segments by start time (the video's first on a tie), so a player
 * reading the file finds each moment's audio and video close together. The order depends only on
 * the playlists' segment counts and durations, so a download that stopped after `written` pieces
 * goes on with the next one, at the byte where the last complete piece ended.
 * @module
 */

/** One piece of the file: the init segment, or a segment of the video or of the audio. */
export type DownloadPiece =
	{ readonly kind: 'init' } | { readonly kind: 'video' | 'audio'; readonly index: number };

/** What decides a download's order: whether it has an init segment, and each track's segments. */
export interface DownloadLayout {
	readonly init: boolean;
	/** The video's segment durations, in seconds. */
	readonly video: readonly number[];
	/** The separate audio's segment durations, or `undefined` when the audio is in the video. */
	readonly audio: readonly number[] | undefined;
}

/** The start times of segments of `durations`, from 0. */
function startTimes(durations: readonly number[]): number[] {
	let time = 0;
	return durations.map((duration) => {
		const start = time;
		time += duration;
		return start;
	});
}

/** Every piece of a download of `layout`, in the order the file holds them. */
export function downloadOrder(layout: DownloadLayout): readonly DownloadPiece[] {
	const pieces: DownloadPiece[] = layout.init ? [{ kind: 'init' }] : [];
	const video = startTimes(layout.video);
	const audio = startTimes(layout.audio ?? []);
	let nextVideo = 0;
	let nextAudio = 0;
	while (nextVideo < video.length || nextAudio < audio.length) {
		const videoStart = video[nextVideo];
		const audioStart = audio[nextAudio];
		if (audioStart === undefined || (videoStart !== undefined && videoStart <= audioStart)) {
			pieces.push({ kind: 'video', index: nextVideo });
			nextVideo += 1;
		} else {
			pieces.push({ kind: 'audio', index: nextAudio });
			nextAudio += 1;
		}
	}
	return pieces;
}

/** The quality a download fetches, as its playlist describes it (its URL may change). */
export interface VariantKey {
	readonly width?: number | undefined;
	readonly height?: number | undefined;
	readonly bandwidth?: number | undefined;
}

/** Whether two variant keys name the same quality. */
export function sameVariant(first: VariantKey, second: VariantKey): boolean {
	return (
		first.width === second.width &&
		first.height === second.height &&
		first.bandwidth === second.bandwidth
	);
}

/** The file extension of a download: fragmented MP4, or MPEG-TS. */
export type DownloadExtension = 'mp4' | 'ts';

/**
 * The extension of a download of `layout`: fragmented MP4 starts with an init segment, MPEG-TS
 * has none.
 */
export function extensionOf(layout: DownloadLayout): DownloadExtension {
	return layout.init ? 'mp4' : 'ts';
}

/**
 * Where a download stands, saved after each piece written: what it fetches (the provider, the
 * quality, how many segments each track has) and how far it got. Resuming needs the same
 * provider, quality and segment counts; otherwise the download starts over.
 */
export interface ResumePoint {
	readonly provider: string;
	readonly variant: VariantKey;
	readonly extension: DownloadExtension;
	readonly videoSegments: number;
	/** 0 when the audio is in the video. */
	readonly audioSegments: number;
	/** How many pieces of `downloadOrder` are in the file. */
	readonly written: number;
	/** The file's length after them, in bytes: where the next piece goes. */
	readonly offset: number;
	/** How many fragments the muxer numbered (fragmented MP4 with separate audio). */
	readonly fragments: number;
}

/** Whether `point` resumes a download of this provider, quality and layout. */
export function resumes(
	point: ResumePoint,
	provider: string,
	variant: VariantKey,
	layout: DownloadLayout
): boolean {
	return (
		point.provider === provider &&
		point.extension === extensionOf(layout) &&
		sameVariant(point.variant, variant) &&
		point.videoSegments === layout.video.length &&
		point.audioSegments === (layout.audio?.length ?? 0) &&
		point.written <= downloadOrder(layout).length
	);
}
