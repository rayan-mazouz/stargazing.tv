/**
 * What the player holds open, across pages (AGENTS.md, Player): the root layout tells it of each
 * navigation, and it opens the player's page's movie or episode, keeps it while the video plays
 * in picture-in-picture as the user browses, and closes the player on leaving its page
 * otherwise. Another episode replaces the player's page; in picture-in-picture while another
 * page shows, the player loads it itself and leaves that page alone, and leaving
 * picture-in-picture leads to the new episode's page. Cinema mode (the player filling the window, everything else hidden) and fullscreen
 * are kept here, so the app's frame can hide around the player. Fullscreen is the whole
 * document's, laid out like cinema mode: the player's menus and dialogs, which horizon-design
 * places at the end of `<body>`, then show in fullscreen too. Light, and in the root layout: the
 * controls and the rest of the player load on demand. In a watch-together room, the room decides
 * where and how each movie or episode opens (see {@link NowPlayingRoom}).
 * @module
 */

import { createContext } from 'svelte';
import { goto } from '$app/navigation';
import type { CatalogResult } from '#lib/catalog/catalog-error.ts';
import type { Episode } from '#lib/catalog/season.ts';
import type { Seconds } from '#lib/seconds.ts';
import type { StreamMedia } from '#lib/streams/stream-media.ts';
import type { PlayerState } from './player-state.svelte.ts';
import { resumePosition } from './resume-position.ts';
import { sameMedia, type WatchItem } from './watch-item.ts';
import { episodeWatchHref } from './watch-links.ts';

/** Loads the watch item of `media` outside any page (see `load-watch-item.ts`). */
export type WatchItemLoader = (
	media: StreamMedia,
	signal: AbortSignal
) => Promise<CatalogResult<WatchItem>>;

/** Where a movie or episode's saved progress stopped, if it has any to resume (the library's). */
export type SavedPosition = (media: StreamMedia) => Seconds | undefined;

/** Where a movie or episode opens in a room, and whether paused. */
export interface RoomOpening {
	readonly position: Seconds;
	readonly paused: boolean;
}

/** A watch-together room, as it hears of each movie or episode the player opens. */
export interface NowPlayingRoom {
	/**
	 * `item` opens: where and how, as the room plays it. A movie or episode the room doesn't play
	 * is the user's own choice (a player's page, the next episode), which the room is asked to play.
	 */
	opening(item: WatchItem): RoomOpening;
}

/** The movie or episode the player holds, and how it shows. */
export class NowPlaying {
	readonly #player: PlayerState;
	readonly #loadItem: WatchItemLoader;
	readonly #savedPosition: SavedPosition;
	/** The episode loading to play in picture-in-picture, while another page shows. */
	#loading: AbortController | undefined;
	#item = $state.raw<WatchItem | undefined>();
	#onPlayerPage = $state(false);
	#startPosition = $state<Seconds | undefined>();
	#fullscreen = $state(false);
	#room: NowPlayingRoom | undefined;
	/** Cinema mode: the player fills the app's window, everything else hidden. */
	cinema = $state(false);

	constructor(player: PlayerState, loadItem: WatchItemLoader, savedPosition: SavedPosition) {
		this.#player = player;
		this.#loadItem = loadItem;
		this.#savedPosition = savedPosition;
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
	/** Whether the app fills the screen, for the player. */
	get fullscreen(): boolean {
		return this.#fullscreen;
	}
	/** Whether the app's frame hides around the player: in cinema mode, or fullscreen. */
	get immersive(): boolean {
		return this.#onPlayerPage && (this.cinema || this.#fullscreen);
	}

	/** Lets `room` decide how each movie or episode opens; returns the function that stops. */
	joinRoom(room: NowPlayingRoom): () => void {
		this.#room = room;
		return () => {
			if (this.#room === room) this.#room = undefined;
		};
	}

	/** The player fills the screen, or comes back. */
	toggleFullscreen(): void {
		if (this.#fullscreen) {
			exitFullscreen();
			return;
		}
		document.documentElement.requestFullscreen().catch(() => {
			// Refused (no fullscreen in this window): the player stays as it is.
		});
	}

	/**
	 * The document entered or left fullscreen. Only the whole document's counts: a trailer's
	 * player going fullscreen is not the player's.
	 */
	fullscreenChanged(): void {
		this.#fullscreen = document.fullscreenElement === document.documentElement;
	}

	/**
	 * After each navigation: `watch` is the new page's movie or episode (`undefined` on any other
	 * page). The player opens it, unless it holds it already (back from picture-in-picture);
	 * leaving the player's page closes the player, unless it plays in picture-in-picture. An
	 * episode loading for picture-in-picture keeps loading as the user browses other pages: only
	 * reaching a player's page, or the player closing, cancels it.
	 */
	navigated(watch: WatchItem | undefined): void {
		this.#onPlayerPage = watch !== undefined;
		if (watch === undefined) {
			if (this.#fullscreen) exitFullscreen();
			if (this.#player.pictureInPicture) return;
			this.#cancelLoading();
			this.#player.close();
			this.#item = undefined;
			this.cinema = false;
			return;
		}
		this.#cancelLoading();
		this.#item = watch;
		const open = this.#player.media;
		if (open !== undefined && sameMedia(open, watch.media)) return;
		this.#resume(watch);
	}

	/**
	 * Plays `episode` in place of the one playing. On the player's page it replaces the page in
	 * the history (Back then leads to the title). In picture-in-picture while another page shows,
	 * that page stays: the player loads the episode itself, and leaving picture-in-picture leads
	 * to its page.
	 */
	playEpisode(episode: Episode): void {
		this.#cancelLoading();
		if (this.#onPlayerPage) {
			const href = episodeWatchHref(episode.seriesId, episode.seasonNumber, episode.episodeNumber);
			void goto(href, { replace: true, reset: false });
			return;
		}
		if (this.#item === undefined) return;
		const controller = new AbortController();
		this.#loading = controller;
		const media: StreamMedia = {
			kind: 'episode',
			seriesId: episode.seriesId,
			season: episode.seasonNumber,
			episode: episode.episodeNumber
		};
		void this.#loadItem(media, controller.signal).then((result) => {
			if (controller.signal.aborted || this.#item === undefined || this.#onPlayerPage) return;
			this.#loading = undefined;
			// The episode can't be loaded (offline, or hidden meanwhile): the player stays on the
			// one it plays, whose next-episode card still offers it.
			if (!result.ok) return;
			this.#item = result.value;
			this.#resume(result.value);
		});
	}

	/** Opens the item again from where it stood: after nothing could play, the user tries again. */
	retry(): void {
		const item = this.#item;
		if (item !== undefined) this.#open(item, this.#player.position);
	}

	#cancelLoading(): void {
		this.#loading?.abort();
		this.#loading = undefined;
	}

	/** Opens `item` where its saved progress stopped, a little earlier, or from its start. */
	#resume(item: WatchItem): void {
		this.#open(item, resumePosition(this.#savedPosition(item.media), item.runtime));
	}

	/** Opens `item` from `startPosition`, unless a room says where. */
	#open(item: WatchItem, startPosition: Seconds): void {
		const opening = this.#room?.opening(item);
		const position = opening?.position ?? startPosition;
		// In a room, starting over is everyone's: the room's own position stands.
		this.#startPosition = opening === undefined && position > 0 ? position : undefined;
		this.#player.open({
			media: item.media,
			runtime: item.runtime,
			startPosition: position,
			paused: opening?.paused ?? false
		});
	}
}

/** Leaves fullscreen, if the document still is. */
function exitFullscreen(): void {
	if (document.fullscreenElement === null) return;
	document.exitFullscreen().catch(() => {
		// Already left (the system's own gesture won the race): nothing to undo.
	});
}

/** The app's {@link NowPlaying}, provided by the root layout. */
export const [getNowPlaying, setNowPlaying] = createContext<NowPlaying>();
