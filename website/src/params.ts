/**
 * The website's route parameter matchers. `roomCode` (`/together/[code=roomCode]`) accepts a room
 * code as people and links write it (see `@stargazing/room-protocol`) and gives the route its
 * canonical form; an invite link whose code isn't one shows the not-found page.
 * @module
 */

import { defineParams } from '@sveltejs/kit/params';
import { parseRoomCode } from '@stargazing/room-protocol';

export const params = defineParams({
	roomCode: (parameter) => {
		const result = parseRoomCode(parameter);
		return result.ok ? result.value : undefined;
	}
});
