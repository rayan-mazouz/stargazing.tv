/**
 * Tests of telling commanded pauses from those the player didn't command.
 * @module
 */

import { expect, it } from 'vitest';
import { PauseTracker } from './pause-tracker.ts';

const playing = { ended: false, replacingSource: false };

it('recognises the pauses the player asked for, one event each', () => {
	const tracker = new PauseTracker();
	tracker.expectPause();
	expect(tracker.classify(playing)).toBe('commanded');
	expect(tracker.classify(playing)).toBe('uncommanded');
});

it('takes a pause nobody asked for as the system’s', () => {
	expect(new PauseTracker().classify(playing)).toBe('uncommanded');
});

it('never counts the end of the video or a source being replaced as a pause', () => {
	const tracker = new PauseTracker();
	expect(tracker.classify({ ended: true, replacingSource: false })).toBe('notAPause');
	expect(tracker.classify({ ended: false, replacingSource: true })).toBe('notAPause');
	tracker.expectPause();
	expect(tracker.classify({ ended: true, replacingSource: false })).toBe('notAPause');
	expect(tracker.classify(playing)).toBe('uncommanded');
});

it('forgets expected pauses when the source is replaced', () => {
	const tracker = new PauseTracker();
	tracker.expectPause();
	tracker.reset();
	expect(tracker.classify(playing)).toBe('uncommanded');
});
