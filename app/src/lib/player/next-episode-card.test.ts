/**
 * Tests of the next-episode card: when it shows, its countdown (with fake timers), what cancels
 * it, and what "Skip credits automatically" and a room change.
 * @module
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seconds } from '#lib/seconds.ts';
import { NextEpisodeCard, type CardMoment } from './next-episode-card.svelte.ts';

const autoplay = { skipOutros: false, autoplay: true, inRoom: false };

/** At `position` of a 2700 s episode whose credits start at 2600 s. */
function at(position: number): CardMoment {
	return {
		position: seconds(position),
		duration: seconds(2700),
		outro: [{ start: seconds(2600), end: undefined }]
	};
}

describe('NextEpisodeCard', () => {
	let played = 0;
	let card: NextEpisodeCard;

	beforeEach(() => {
		vi.useFakeTimers();
		played = 0;
		card = new NextEpisodeCard(() => {
			played++;
		});
	});

	afterEach(() => {
		card.dispose();
		vi.useRealTimers();
	});

	it('shows from the credits and counts down to the next episode', () => {
		card.update(at(2599), true, autoplay);
		expect(card.state).toEqual({ kind: 'hidden' });
		card.update(at(2600), true, autoplay);
		expect(card.state).toEqual({ kind: 'shown', secondsLeft: 10 });
		vi.advanceTimersByTime(3000);
		expect(card.state).toEqual({ kind: 'shown', secondsLeft: 7 });
		vi.advanceTimersByTime(7000);
		expect(played).toBe(1);
		expect(card.state).toEqual({ kind: 'hidden' });
		card.update(at(2650), true, autoplay);
		expect(card.state).toEqual({ kind: 'hidden' });
	});

	it('stops the countdown on any input, keeping the card', () => {
		card.update(at(2610), true, autoplay);
		card.cancelCountdown();
		vi.advanceTimersByTime(20_000);
		expect(played).toBe(0);
		expect(card.state).toEqual({ kind: 'shown', secondsLeft: undefined });
		card.playNow();
		expect(played).toBe(1);
	});

	it('plays at once on the video’s end while counting down', () => {
		card.update(at(2695), true, autoplay);
		card.ended();
		expect(played).toBe(1);
	});

	it('stays closed until the position goes back before the credits', () => {
		card.update(at(2610), true, autoplay);
		card.close();
		card.update(at(2620), true, autoplay);
		expect(card.state).toEqual({ kind: 'hidden' });
		card.update(at(100), true, autoplay);
		card.update(at(2620), true, autoplay);
		expect(card.state).toEqual({ kind: 'shown', secondsLeft: 10 });
	});

	it('plays at once with "Skip credits automatically", offers only without autoplay or in a room', () => {
		card.update(at(2600), true, { ...autoplay, skipOutros: true });
		expect(played).toBe(1);
		card.reset();
		card.update(at(2600), true, { ...autoplay, autoplay: false });
		expect(card.state).toEqual({ kind: 'shown', secondsLeft: undefined });
		card.reset();
		card.update(at(2600), true, { ...autoplay, inRoom: true });
		expect(card.state).toEqual({ kind: 'shown', secondsLeft: undefined });
		vi.advanceTimersByTime(20_000);
		expect(played).toBe(1);
	});

	it('shows nothing without a next episode', () => {
		card.update(at(2650), false, autoplay);
		expect(card.state).toEqual({ kind: 'hidden' });
	});
});
