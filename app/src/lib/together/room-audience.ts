/**
 * What the player's pages need of the room the user is in, before the room's code has loaded:
 * whom a movie or episode loads for (AGENTS.md, Adult and softcore titles: a room's title and
 * episode load for every participant, whatever their content filters and the unaired rule, since
 * a participant of the room chose them; anything else loads as the user browses), asked by the
 * player's pages and the player's own loads (the next episode, a room's switch); and the page that
 * takes the place of one the user didn't choose (see `watch-redirect.ts`). Another episode of the
 * series the room plays loads its series and season for the room: the next episode, or one of the
 * player's list, is the room's to play whatever the participant's content filters and "Show
 * specials" (AGENTS.md, Watch together: anyone's press starts the next episode for the room); but
 * it must have aired, since only the room's own episode was chosen by a participant, and the
 * library's pick or a time zone ahead could otherwise name an unaired one.
 * @module
 */

import type { WatchAudience } from '#lib/player/load-watch-item.ts';
import { sameMedia } from '#lib/player/watch-item.ts';
import type { StreamMedia } from '#lib/streams/stream-media.ts';

/** The room the user is in, as the player's pages see it. */
export interface FollowedRoom {
	/** What the room plays, if anything. */
	readonly media: () => StreamMedia | undefined;
	/** The room's `RoomPlayback.replacement`. */
	readonly replacement: (media: StreamMedia) => StreamMedia | undefined;
}

/** Tells a room's movie or episode from the user's own. */
export class RoomAudience {
	#room: FollowedRoom = { media: () => undefined, replacement: () => undefined };

	/** From now on, `room` says what the room the user is in plays. */
	follow(room: FollowedRoom): void {
		this.#room = room;
	}

	/**
	 * Whom `media` loads for: the room for its own movie or episode, the room's series for another
	 * episode of it, otherwise the user browsing.
	 */
	of(media: StreamMedia): WatchAudience {
		const playing = this.#room.media();
		if (playing === undefined) return 'browsing';
		if (sameMedia(playing, media)) return 'room';
		const sameSeries =
			playing.kind === 'episode' && media.kind === 'episode' && playing.seriesId === media.seriesId;
		return sameSeries ? 'roomSeries' : 'browsing';
	}

	/**
	 * The movie or episode whose player's page takes the place of `media`'s, which the user didn't
	 * choose: `undefined` outside a room, or when `media`'s may load.
	 */
	replacement(media: StreamMedia): StreamMedia | undefined {
		return this.#room.replacement(media);
	}
}
