/**
 * Whom a movie or episode loads for (AGENTS.md, Adult and softcore titles): a room's title and
 * episode load for every participant, whatever their content filters and the unaired rule (a
 * participant of the room chose them); anything else loads as the user browses. The player's
 * pages and the player's own loads (the next episode, a room's switch) ask it, through the app's
 * services, before the room's code has loaded.
 * @module
 */

import type { TitleAudience } from '#lib/catalog/content-rules.ts';
import { sameMedia } from '#lib/player/watch-item.ts';
import type { StreamMedia } from '#lib/streams/stream-media.ts';

/** Tells a room's movie or episode from the user's own. */
export class RoomAudience {
	#roomMedia: () => StreamMedia | undefined = () => undefined;

	/** From now on, `roomMedia` says what the room the user is in plays. */
	follow(roomMedia: () => StreamMedia | undefined): void {
		this.#roomMedia = roomMedia;
	}

	/** Whom `media` loads for. */
	of(media: StreamMedia): TitleAudience {
		const playing = this.#roomMedia();
		return playing !== undefined && sameMedia(playing, media) ? 'room' : 'browsing';
	}
}
