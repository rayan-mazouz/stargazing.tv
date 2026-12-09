/**
 * Skipping the intro, the recap and the credits: which part is playing (for its "Skip intro",
 * "Skip recap" or "Skip credits" button), and whether to skip it without a press. With "Skip
 * intros automatically" on, intros and recaps are skipped, once each per video, so seeking back
 * into one plays it; never in a room. The credits lead to the next episode (`next-episode.ts`).
 * @module
 */

import { seconds, type Seconds } from '#lib/seconds.ts';
import type { SkipRange, SkipSegments } from '#lib/streams/skip-times.ts';

/** The parts the player can skip. */
export type SkipKind = 'intro' | 'recap' | 'outro';

/** A part playing now, with where skipping it lands. */
export interface ActiveSkip {
	readonly kind: SkipKind;
	readonly start: Seconds;
	/** Where skipping lands: the part's end, or the video's end when it runs to the end. */
	readonly end: Seconds;
}

/** The order parts are looked at in, when two overlap. */
const SKIP_KINDS: readonly SkipKind[] = ['recap', 'intro', 'outro'];

/** The end of `range`, the video's when it runs to the end (`undefined` while unknown). */
function endOf(range: SkipRange, duration: Seconds | undefined): Seconds | undefined {
	return range.end ?? duration;
}

/** The part playing at `position`, or `undefined` when none is. */
export function activeSkip(
	segments: SkipSegments,
	position: Seconds,
	duration: Seconds | undefined
): ActiveSkip | undefined {
	for (const kind of SKIP_KINDS) {
		for (const range of segments[kind]) {
			const end = endOf(range, duration);
			if (end !== undefined && range.start <= position && position < end) {
				return { kind, start: range.start, end: seconds(end) };
			}
		}
	}
	return undefined;
}

/** Identifies a part within its video, to skip it automatically only once. */
export function skipKey(skip: Pick<ActiveSkip, 'kind' | 'start'>): string {
	return `${skip.kind}:${String(skip.start)}`;
}

/** What automatic skipping depends on. */
export interface AutomaticSkipRules {
	/** The "Skip intros automatically" setting. */
	readonly skipIntros: boolean;
	/** Whether the player is in a watch-together room, where nothing is skipped automatically. */
	readonly inRoom: boolean;
	/** The parts already skipped automatically in this video (their `skipKey`). */
	readonly skipped: ReadonlySet<string>;
}

/** Whether `skip` is skipped without a press. */
export function skipsAutomatically(skip: ActiveSkip, rules: AutomaticSkipRules): boolean {
	if (skip.kind === 'outro' || !rules.skipIntros || rules.inRoom) return false;
	return !rules.skipped.has(skipKey(skip));
}
