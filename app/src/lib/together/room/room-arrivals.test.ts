/**
 * Tests of who joined and left a room, and of invite links.
 * @module
 */

import {
	participantIdSchema,
	displayNameSchema,
	type RoomParticipant
} from '@stargazing/room-protocol';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { inviteLink, roomArrivals } from './room-arrivals.ts';

/** Participant `index`, named `name`. */
function participant(index: number, name: string): RoomParticipant {
	return {
		id: v.parse(participantIdSchema, `00000000-0000-4000-8000-00000000000${String(index)}`),
		displayName: v.parse(displayNameSchema, name),
		buffering: false
	};
}

describe('roomArrivals', () => {
	const self = participant(1, 'Me');
	const alex = participant(2, 'Alex');
	const sam = participant(3, 'Sam');

	it('names who joined and who left, never this participant', () => {
		expect(roomArrivals([self, alex], [self, sam], self.id)).toEqual({
			joined: ['Sam'],
			left: ['Alex']
		});
		expect(roomArrivals([], [self, alex], self.id)).toEqual({ joined: ['Alex'], left: [] });
		expect(roomArrivals([self, alex], [alex], self.id)).toEqual({ joined: [], left: [] });
	});
});

describe('inviteLink', () => {
	it("points at the website's invite page", () => {
		expect(inviteLink('https://stargazing.tv', '7KQ2M9XD')).toBe(
			'https://stargazing.tv/together/7KQ2M9XD'
		);
		expect(inviteLink('http://localhost:5174', '7KQ2M9XD')).toBe(
			'http://localhost:5174/together/7KQ2M9XD'
		);
	});
});
