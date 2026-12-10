/**
 * What the interface says when watch together goes wrong (AGENTS.md, Errors the app can read):
 * a room that couldn't be created, or one that ended for this participant, each reason with its
 * own message. When the day's capacity is spent, it says when it comes back: the backend's free
 * allowances reset at midnight UTC, shown in the user's time.
 * @module
 */

import { MAX_PARTICIPANTS } from '@stargazing/room-protocol';
import { m } from '#lib/i18n/messages/messages.js';
import { formatClockTime, formatInteger } from '#lib/i18n/format.ts';
import type { TogetherProblem } from './together.svelte.ts';

/** The next midnight UTC after `now` (milliseconds since the Unix epoch): when allowances reset. */
export function nextAllowanceReset(now: number): number {
	const today = new Date(now);
	return Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + 1);
}

/** The message of `problem`, at `now`. */
export function problemMessage(problem: TogetherProblem, now: number): string {
	const capacity = (): string =>
		m.together_capacity_exhausted({ time: formatClockTime(nextAllowanceReset(now)) });
	if (problem.kind === 'creation') {
		const { error } = problem;
		switch (error.kind) {
			case 'rateLimited':
				return m.together_rate_limited();
			case 'creationDisabled':
				return m.together_creation_disabled();
			case 'capacityExhausted':
				return capacity();
			case 'network':
			case 'timeout':
			case 'aborted':
			case 'invalidResponse':
			case 'upstream':
				return m.together_unavailable();
			default: {
				const unhandled: never = error;
				return unhandled;
			}
		}
	}
	const { end } = problem;
	if (end.kind === 'unreachable') return m.together_unavailable();
	switch (end.code) {
		case 'roomNotFound':
			return m.together_room_not_found();
		case 'roomFull':
			return m.together_room_full({ max: formatInteger(MAX_PARTICIPANTS) });
		case 'versionMismatch':
			return m.together_version_mismatch();
		case 'capacityExhausted':
			return capacity();
		case 'roomEnded':
			return m.together_room_ended();
		case 'replaced':
			return m.together_replaced();
		case 'rateLimited':
		case 'rejoinRefused':
		case 'invalidMessages':
		case 'tooManyMessages':
		case 'joinTimeout':
		case 'presenceTimeout':
		case 'unavailable':
		case 'unknown':
			return m.together_room_closed();
		default: {
			const unhandled: never = end.code;
			return unhandled;
		}
	}
}
