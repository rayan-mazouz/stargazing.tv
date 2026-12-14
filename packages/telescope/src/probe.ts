/**
 * Probing a stream's media for what its master playlist leaves out: the exact codecs, picture
 * size and frame rate of a variant (Nebula and Polaris declare none), and the codec and channel
 * count of a separate audio track.
 *
 * @module
 */
import { describeUrl } from './http.ts';
import { readMediaFormat, type MediaFormat, type VideoFormat } from './media-format.ts';
import {
	groupRendition,
	parseMediaPlaylist,
	type AudioRendition,
	type Variant
} from './playlist.ts';
import { failure, success, type Result } from './result.ts';
import { detectSegmentFormat, mediaHeadOf } from './segments.ts';
import {
	getStreamHostHead,
	getStreamHostText,
	MAX_PLAYLIST_BYTES,
	type StreamHostOptions
} from './stream-hosts.ts';
import type { Stream } from './streams.ts';

/**
 * Reads what a variant's master playlist doesn't declare from the media itself: its codecs (its
 * separate audio's included), picture size, frame rate and transfer function (see `Variant`).
 * A variant whose `codecs` are known already comes back as it is, without a request.
 *
 * Costs two requests (the variant's media playlist, then the first `MEDIA_HEAD_LENGTH` bytes of
 * its init segment or first segment), and two more when its audio is a separate rendition not
 * probed yet. Call it before playing a variant whose `codecs` are `undefined`: the lookup only
 * probes the best one (`Stream.probedVariantUrl`), which is never worth probing again.
 *
 * Fails like `getThumbnails` when a request fails, and with `invalidResponse` when the media
 * can't be read (malformed, a codec this library can't describe, or an init segment that is a
 * byte range further in its file: see `mediaHeadOf`).
 *
 * @example
 * const probed = await probeVariant(stream, stream.variants[1], { fetch: proxyFetch, signal });
 * if (probed.ok) console.log(probed.value.codecs, probed.value.width, probed.value.height); // "avc1.4d4020,mp4a.40.2" 1728 720
 */
export async function probeVariant(
	stream: Pick<Stream, 'audioRenditions' | 'headerSet'>,
	variant: Variant,
	requestOptions: Omit<StreamHostOptions, 'headerSet'> = {}
): Promise<Result<Variant>> {
	if (variant.codecs !== undefined) return success(variant);
	const options = { ...requestOptions, headerSet: stream.headerSet };
	const format = await probeMedia(variant.url, options);
	if (!format.ok) return format;
	const video = format.value.video;
	if (video === undefined) {
		return failure('invalidResponse', `${describeUrl(variant.url)}: no video track`);
	}
	if (format.value.audio !== undefined) {
		return success(withProbedMedia(variant, video, success(format.value.audio.codec)));
	}
	const rendition = await probeGroupRendition(stream.audioRenditions, variant.audioGroup, options);
	if (!rendition.ok) return rendition;
	return success(withProbedMedia(variant, video, success(rendition.value?.codec)));
}

/**
 * Reads a separate audio track's codec and channel count from its media (playlists declare
 * neither reliably: names say "5.1" on stereo tracks). A rendition whose `codec` is known
 * already comes back as it is, without a request.
 *
 * Costs two requests, and fails like `probeVariant`.
 */
export async function probeAudioRendition(
	rendition: AudioRendition,
	options: StreamHostOptions
): Promise<Result<AudioRendition>> {
	if (rendition.codec !== undefined) return success(rendition);
	const format = await probeMedia(rendition.url, options);
	if (!format.ok) return format;
	const audio = format.value.audio;
	if (audio === undefined) {
		return failure('invalidResponse', `${describeUrl(rendition.url)}: no audio track`);
	}
	return success({
		...rendition,
		codec: audio.codec,
		channels: audio.channels ?? rendition.channels
	});
}

/**
 * The audio rendition a variant of `group` plays by default (the group's `isDefault` one, or
 * its first), probed; `undefined` when the variant has no separate audio.
 */
export async function probeGroupRendition(
	renditions: readonly AudioRendition[],
	group: string | undefined,
	options: StreamHostOptions
): Promise<Result<AudioRendition | undefined>> {
	const rendition = groupRendition(renditions, group);
	if (rendition === undefined) return success(undefined);
	return probeAudioRendition(rendition, options);
}

/**
 * `variant` with what its media says: its video's size, frame rate and transfer function, and
 * its codecs when the audio it plays with is known (`undefined` for no audio).
 */
export function withProbedMedia(
	variant: Variant,
	video: VideoFormat,
	audioCodec: Result<string | undefined>
): Variant {
	return {
		...variant,
		width: video.width,
		height: video.height,
		frameRate: video.frameRate ?? variant.frameRate,
		hdr: variant.hdr || video.hdr,
		codecs: audioCodec.ok ? [video.codec, audioCodec.value ?? []].flat().join(',') : undefined
	};
}

/** Reads the tracks of a media playlist from the start of its init segment or first segment. */
async function probeMedia(url: string, options: StreamHostOptions): Promise<Result<MediaFormat>> {
	const text = await getStreamHostText(url, MAX_PLAYLIST_BYTES, options);
	if (!text.ok) return text;
	const playlist = text.value.startsWith('#EXTM3U')
		? parseMediaPlaylist(text.value, url)
		: { ok: false as const, reason: 'not an HLS playlist' };
	if (!playlist.ok) return failure('invalidResponse', `${describeUrl(url)}: ${playlist.reason}`);
	const mediaHead = mediaHeadOf(playlist.value);
	const headUrl = mediaHead.url;
	if (!mediaHead.holdsTracks) {
		const reason = 'its init segment is a byte range further in the file, which is not read';
		return failure('invalidResponse', `${describeUrl(headUrl)}: ${reason}`);
	}
	const head = await getStreamHostHead(headUrl, mediaHead.length, options);
	if (!head.ok) return head;
	const segment = detectSegmentFormat(head.value);
	if (!segment.ok) return failure('invalidResponse', `${describeUrl(headUrl)}: ${segment.reason}`);
	const format = readMediaFormat(segment.value.data, segment.value.container);
	if (!format.ok) {
		return failure('invalidResponse', `${describeUrl(headUrl)}: ${format.error.message}`);
	}
	return format;
}
