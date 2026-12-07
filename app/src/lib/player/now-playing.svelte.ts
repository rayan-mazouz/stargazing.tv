/**
 * What the player holds open, across pages (AGENTS.md, Player): the root layout tells it of each
 * navigation, and it opens the player's page's movie or episode, keeps it while the video plays
 * in picture-in-picture as the user browses, and closes the player on leaving its page
 * otherwise. Cinema mode (the player filling the window, everything else hidden) is kept here, so
 * the app's frame can hide around it. Light, and in the root layout: the controls and the rest of
 * the player load on demand.
 * @module
 */

import { createContext } from 'svelte';
import type { Seconds } from '#lib/seconds.ts';
import type { PlayerState } from './player-state.svelte.ts';
import { resumePosition } from './resume-position.ts';
import { sameMedia, type WatchItem } from './watch-item.ts';

/** The movie or episode the player holds, and how it shows. */
export class NowPlaying {
	readonly #player: PlayerState;
	#item = $state.raw<WatchItem | undefined>();
	#onPlayerPage = $state(false);
	#startPosition = $state<Seconds | undefined>();
	/** Cinema mode: the player fills the app's window, everything else hidden. */
	cinema = $state(false);

	constructor(player: PlayerState) {
		this.#player = player;
	}

	/** The movie or episode open (`undefined` once the player closed). */
	get item(): WatchItem | undefined {
		return this.#item;
	}
	/** Whether the player's page is the page shown. */
	get onPlayerPage(): boolean {
		return this.#onPlayerPage;
	}
	/** Where the video started, when it resumed saved progress (for "Start over"). */
	get startPosition(): Seconds | undefined {
		return this.#startPosition;
	}
	/** Whether the player's interface is up: on its page, or in picture-in-picture elsewhere. */
	get active(): boolean {
		return this.#item !== undefined && (this.#onPlayerPage || this.#player.pictureInPicture);
	}
	/** Whether the app's frame hides around the player. */
	get immersive(): boolean {
		return this.#onPlayerPage && this.cinema;
	}

	/**
	 * After each navigation: `watch` is the new page's movie or episode (`undefined` on any other
	 * page). The player opens it, unless it holds it already (back from picture-in-picture);
	 * leaving the player's page closes the player, unless it plays in picture-in-picture.
	 */
	navigated(watch: WatchItem | undefined): void {
		this.#onPlayerPage = watch !== undefined;
		if (watch === undefined) {
			if (this.#player.pictureInPicture) return;
			this.#player.close();
			this.#item = undefined;
			this.cinema = false;
			return;
		}
		this.#item = watch;
		const open = this.#player.media;
		if (open !== undefined && sameMedia(open, watch.media)) return;
		this.#open(watch, resumePosition(undefined, watch.runtime));
	}

	/** Opens the item again from where it stood: after nothing could play, the user tries again. */
	retry(): void {
		const item = this.#item;
		if (item !== undefined) this.#open(item, this.#player.position);
	}

	#open(item: WatchItem, startPosition: Seconds): void {
		this.#startPosition = startPosition > 0 ? startPosition : undefined;
		this.#player.open({ media: item.media, runtime: item.runtime, startPosition });
	}
}

/** The app's {@link NowPlaying}, provided by the root layout. */
export const [getNowPlaying, setNowPlaying] = createContext<NowPlaying>();
