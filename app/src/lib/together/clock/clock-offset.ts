/**
 * The participant's estimate of its offset to the room's clock (AGENTS.md, Playback sync): each
 * `clockSample` sent and its `clockReply` make a sample; the samples with the shortest round trips
 * are kept, and their median offset used. A short round trip bounds the error best: the reply's
 * moment lies within it. Local times come from a monotonic clock, so a change of the device's
 * time never moves the estimate.
 * @module
 */

/** How many samples a participant takes when it joins. */
export const JOIN_SAMPLES = 5;

/** How long between the samples of a join's burst. */
export const JOIN_SAMPLE_SPACING_MS = 250;

/** How often a participant samples the room's clock once it has joined. */
export const SAMPLE_INTERVAL_MS = 3 * 60_000;

/** How many of the latest samples the estimate considers. */
export const KEPT_SAMPLES = 12;

/** How many of the samples with the shortest round trips the median is taken over. */
export const BEST_SAMPLES = 5;

/** One round trip: when the sample left and its reply arrived (local), and the room's clock then. */
export interface ClockSample {
	readonly sentAt: number;
	readonly receivedAt: number;
	readonly roomTime: number;
}

/** The offset `sample` measures (room minus local), assuming the reply was taken halfway. */
export function sampleOffset(sample: ClockSample): number {
	return sample.roomTime - (sample.sentAt + sample.receivedAt) / 2;
}

/** The median of `values` (sorted copy); `undefined` when there are none. */
function median(values: readonly number[]): number | undefined {
	const sorted = values.toSorted((first, second) => first - second);
	const middle = Math.floor(sorted.length / 2);
	if (sorted.length === 0) return undefined;
	const upper = sorted[middle] ?? 0;
	return sorted.length % 2 === 1 ? upper : ((sorted[middle - 1] ?? upper) + upper) / 2;
}

/** The estimate, from the samples taken so far. */
export class ClockOffset {
	#samples: readonly ClockSample[] = [];
	#offset: number | undefined;

	/** Adds a sample; one whose reply came before it left (a clock fault) is ignored. */
	add(sample: ClockSample): void {
		if (sample.receivedAt < sample.sentAt) return;
		this.#samples = [...this.#samples, sample].slice(-KEPT_SAMPLES);
		const best = this.#samples
			.toSorted(
				(first, second) => first.receivedAt - first.sentAt - (second.receivedAt - second.sentAt)
			)
			.slice(0, BEST_SAMPLES);
		this.#offset = median(best.map(sampleOffset));
	}

	/** The room's clock minus the local clock, in milliseconds, once a sample arrived. */
	get offset(): number | undefined {
		return this.#offset;
	}

	/** The room's clock at local time `localTime`, once a sample arrived. */
	roomTime(localTime: number): number | undefined {
		return this.#offset === undefined ? undefined : localTime + this.#offset;
	}
}
