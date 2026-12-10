/**
 * Taking the room's clock samples: each `clockSample` gets an id and its local sending time, and
 * its `clockReply` makes a sample of the estimate. Replies that never came are forgotten as new
 * samples go out, and every sample once the participant joins again. Local times come from a
 * monotonic clock (`localNow`).
 * @module
 */

import { ClockOffset, JOIN_SAMPLES } from './clock-offset.ts';

/** A local, monotonic clock in milliseconds: never moved by a change of the device's time. */
export function localNow(): number {
	return performance.timeOrigin + performance.now();
}

/** The samples under way, and the estimate they make. */
export class ClockSampler {
	#offset = new ClockOffset();
	readonly #sent = new Map<number, number>();
	readonly #now: () => number;
	#nextId = 0;

	/** `now` is the local clock ({@link localNow} outside tests). */
	constructor(now: () => number = localNow) {
		this.#now = now;
	}

	/** A new sample's id, sent now. */
	next(): number {
		if (this.#sent.size > JOIN_SAMPLES) this.#sent.clear();
		const id = this.#nextId++;
		this.#sent.set(id, this.#now());
		return id;
	}

	/**
	 * Starts a fresh estimate, forgetting every sample and the replies still awaited: on each join,
	 * whose burst of samples refills it. After the device slept, the samples taken before are off
	 * by the sleep's length (the local clock may not count it), and would outvote the new ones.
	 */
	reset(): void {
		this.#offset = new ClockOffset();
		this.#sent.clear();
	}

	/** The reply to sample `id` arrived, with the room's clock then. */
	reply(id: number, roomTime: number): void {
		const sentAt = this.#sent.get(id);
		if (sentAt === undefined) return;
		this.#sent.delete(id);
		this.#offset.add({ sentAt, receivedAt: this.#now(), roomTime });
	}

	/** The room's clock now, once a reply arrived. */
	roomTime(): number | undefined {
		return this.#offset.roomTime(this.#now());
	}
}
