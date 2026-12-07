/**
 * The names the player's menus give qualities and audio tracks. A quality is its resolution
 * ("1080p", "2160p HDR"): its nominal height (the height of a 16:9 picture of the same size)
 * snapped to the nearest usual resolution, so a letterboxed 1920×800 is "1080p", with its bitrate
 * when two share a name. An audio track is named by
 * its language: the providers' own names ("ENGLISH 7.1", "[2.0 OPUS]") describe nothing they
 * serve (every track of a survey of 95 streams was stereo AAC), so they are never shown; tracks of
 * one language are numbered.
 * @module
 */

import { formatLanguage } from '#lib/i18n/format.ts';
import { m } from '#lib/i18n/messages/messages.js';
import type { PlayableVariant } from '#lib/streams/playable-stream.ts';
import type { AudioTrack } from './playback-engine.ts';

/** The usual resolutions, by picture height, which a quality's name rounds to. */
const USUAL_HEIGHTS: readonly number[] = [4320, 2160, 1440, 1080, 720, 576, 480, 360, 240, 144];

/**
 * The height a quality is named by: the usual resolution nearest its nominal height (the higher
 * on a tie), or `undefined` when its size is unknown.
 */
export function qualityHeight(variant: Pick<PlayableVariant, 'nominalHeight'>): number | undefined {
	const nominal = variant.nominalHeight;
	if (nominal === undefined) return undefined;
	return USUAL_HEIGHTS.reduce((nearest, height) =>
		Math.abs(height - nominal) < Math.abs(nearest - nominal) ? height : nearest
	);
}

/** The name of `variant` among the qualities `all` of its stream. */
export function qualityLabel(variant: PlayableVariant, all: readonly PlayableVariant[]): string {
	const height = qualityHeight(variant);
	if (height === undefined) return m.player_quality_original();
	const resolution = variant.hdr
		? m.player_quality_hdr({ height: String(height) })
		: m.player_quality({ height: String(height) });
	const twin = all.some(
		(other) => other !== variant && qualityHeight(other) === height && other.hdr === variant.hdr
	);
	if (!twin || variant.bandwidth === undefined) return resolution;
	const megabits = (variant.bandwidth / 1_000_000).toFixed(1);
	return m.player_quality_bitrate({ quality: resolution, megabits });
}

/** The name of each of `tracks`, by its id. */
export function audioTrackLabels(tracks: readonly AudioTrack[]): ReadonlyMap<number, string> {
	const bases = tracks.map((track, index) =>
		track.language === undefined || track.language === ''
			? m.player_audio_track({ number: String(index + 1) })
			: formatLanguage(track.language)
	);
	const labels = new Map<number, string>();
	for (const [index, track] of tracks.entries()) {
		const base = bases[index] ?? '';
		const same = bases.filter((each) => each === base).length;
		const rank = bases.slice(0, index).filter((each) => each === base).length + 1;
		labels.set(
			track.id,
			same > 1 ? m.player_audio_numbered({ name: base, number: String(rank) }) : base
		);
	}
	return labels;
}
