/**
 * What the player holds open, across pages (AGENTS.md, Player): the root layout tells it of each
 * navigation, and it opens the player's page's movie or episode, keeps it while the video plays
 * in picture-in-picture as the user browses, and closes the player on leaving its page
 * otherwise. Another episode replaces the player's page; in picture-in-picture while another
 * page shows, the player loads it itself and leaves that page alone, and leaving
 * picture-in-picture leads to the new episode's page. A watch-together room's movie or episode
 * replaces the one open wherever the player shows (`switchTo`): in place, in the same `<video>`
 * element, so picture-in-picture stays open. Cinema mode (the player filling the
 * window, everything else hidden) and fullscreen are kept here, so the app's frame can hide
 * around the player. So is where the player's view covers the app's whole window (fullscreen,
 * cinema mode, picture-in-picture, or a phone held sideways): the zoom control belongs there,
 * and on Android the system's bars hide there. A phone fills its screen by the screen held
 * sideways (`setSideways`), the WebView having no fullscreen of its own. Fullscreen is the whole
 * document's, laid out like cinema mode: the player's
 * menus and dialogs, which horizon-design places at the end of `<body>`, then show in fullscreen
 * too. Light, and in the root layout: the controls and the rest of the player load on demand. In
 * a watch-together room, the room decides where and how each movie or episode opens (see
 * {@link NowPlayingRoom}). The page changes the player makes on its own (following a switch,
 * leaving a page the room's going away emptied, opening the room's page with the player closed)
 * wait for the user's navigation under way: the page it reaches decides, and they are made only if
 * it is cancelled.
 * @module
 */

import { createContext } from 'svelte';
import { MediaQuery } from 'svelte/reactivity';
import { resolve } from '$app/paths';
import type { CatalogError, CatalogResult } from '#lib/catalog/catalog-error.ts';
import type { CatalogRules } from '#lib/catalog/content-rules.ts';
import type { Episode } from '#lib/catalog/season.ts';
import type { Seconds } from '#lib/seconds.ts';
import type { StreamMedia } from '#lib/streams/stream-media.ts';
import { titleHref } from '#lib/title/title-links.ts';
import { setSideways } from '#lib/platform/screen-orientation.ts';
import type { PlayerState } from './player-state.svelte.ts';
import { resumePosition } from './resume-position.ts';
import type { NavigationOptions, WatchChoices } from './watch-choice.ts';
import { sameMedia, titleBrowsable, watchItemBrowsable, type WatchItem } from './watch-item.ts';
import { episodeWatchHref, watchHref } from './watch-links.ts';

/** Loads the watch item of `media` outside any page (see `load-watch-item.ts`). */
export type WatchItemLoader = (
	media: StreamMedia,
	signal: AbortSignal
) => Promise<CatalogResult<WatchItem>>;

/**
 * The movie or episode a room switches the player to, while it loads, or `error` once it
 * couldn't (see `NowPlaying.switchTo`).
 */
export interface PlayerSwitch {
	readonly media: StreamMedia;
	readonly error?: CatalogError | undefined;
}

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
	readonly #choices: WatchChoices;
	readonly #rules: () => CatalogRules;
	/**
	 * The movie or episode loading in place: the next episode in picture-in-picture while another
	 * page shows, or a room's (`#switch`).
	 */
	#loading: AbortController | undefined;
	#item = $state.raw<WatchItem | undefined>();
	#switch = $state.raw<PlayerSwitch | undefined>();
	/** The movie or episode whose page the player's page is on its way to, after a switch. */
	#following: StreamMedia | undefined;
	/**
	 * The page change the player makes if the user's navigation under way is cancelled (dropped as
	 * a page arrives).
	 */
	#waiting: { readonly href: string; readonly options: NavigationOptions } | undefined;
	/** The player's page shown, if it is. */
	#page: WatchItem | undefined;
	#onPlayerPage = $state(false);
	#startPosition = $state<Seconds | undefined>();
	#fullscreen = $state(false);
	/** Whether fullscreen works in this window: marked at the first refusal (the Android WebView). */
	#fullscreenUsable = $state(true);
	/**
	 * The shell holds the screen sideways: a phone's fullscreen, the WebView having none. The
	 * layout then follows the viewport, as it does for a phone turned by hand.
	 */
	#sidewaysLocked = $state(false);
	/**
	 * A phone held sideways on the player's page: the player covers the app's whole window there,
	 * by the same rule `PlayerHost`'s classes draw it by. Nothing reacts to the device; this is
	 * the viewport's shape alone.
	 */
	readonly #sideways = new MediaQuery('(orientation: landscape) and (max-height: 30rem)');
	#room: NowPlayingRoom | undefined;
	/** Cinema mode: the player fills the app's window, everything else hidden. */
	cinema = $state(false);
	/** Whether the picture was zoomed in the window the player covers (see {@link fill}). */
	#fill = $state(false);

	constructor(
		player: PlayerState,
		loadItem: WatchItemLoader,
		savedPosition: SavedPosition,
		choices: WatchChoices,
		rules: () => CatalogRules
	) {
		this.#player = player;
		this.#loadItem = loadItem;
		this.#savedPosition = savedPosition;
		this.#choices = choices;
		// The catalog's rules as they are now: whether the user sees a movie or episode is judged
		// as the room goes away, the settings and the day having perhaps changed since it loaded.
		this.#rules = rules;
		choices.onCancelled(() => {
			this.#navigationCancelled();
		});
	}

	/** The movie or episode open (`undefined` while the player switches, and once it closed). */
	get item(): WatchItem | undefined {
		return this.#item;
	}
	/** The room's movie or episode the player switches to, while it loads or once it couldn't. */
	get switching(): PlayerSwitch | undefined {
		return this.#switch;
	}
	/**
	 * The movie or episode the player holds: the one open, or the one it switches to.
	 * `undefined` once the player closed.
	 */
	get media(): StreamMedia | undefined {
		return this.#item?.media ?? this.#switch?.media;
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

	/**
	 * Whether fullscreen works in this window. A window that refuses it (the Android WebView,
	 * which has no fullscreen) is marked at the first refusal, and the player fills a phone's
	 * screen sideways instead (see {@link sidewaysLocked}).
	 */
	get fullscreenUsable(): boolean {
		return this.#fullscreenUsable;
	}

	/**
	 * Whether the player is shown fullscreen: the whole document's, or the screen held sideways
	 * on a phone (see {@link toggleFullscreen}).
	 */
	get fullscreenShown(): boolean {
		return this.#fullscreen || this.#sidewaysLocked;
	}

	/**
	 * Whether the shell holds the screen sideways for the player. Leaving the player's page lets
	 * the screen follow the phone again.
	 */
	get sidewaysLocked(): boolean {
		return this.#sidewaysLocked;
	}

	/**
	 * Whether the player's view covers the app's whole window: fullscreen, cinema mode, the app's
	 * whole window in picture-in-picture, or a phone held sideways on the player's page. The zoom
	 * control belongs wherever the picture is drawn against the window's edges.
	 */
	get coversWindow(): boolean {
		return (
			this.#fullscreen ||
			this.cinema ||
			this.#player.appInPictureInPicture ||
			(this.#onPlayerPage && this.#sideways.current)
		);
	}

	/**
	 * Whether the picture fills the window it covers, cropping what doesn't fit (a movie wider
	 * than the screen's shape) instead of showing it whole with black bars around it. The zoom is
	 * the filled window's: leaving it (a phone turned back upright) shows the whole picture again,
	 * and covering the window again brings the zoom back.
	 */
	get fill(): boolean {
		return this.#fill && this.coversWindow;
	}

	set fill(fill: boolean) {
		this.#fill = fill && this.coversWindow;
	}

	/**
	 * Whether the navigation bar hides while the player shows: the player's view covers the app's
	 * window and the window isn't the picture-in-picture one (which has no bars of ours, and
	 * where the user browses the app with the video in its corner). Fullscreen and cinema are the
	 * same view; on Android they are the sideways player. The status bar never shows anyway (the
	 * app is fullscreen).
	 */
	get hidesSystemBars(): boolean {
		return (
			this.#fullscreen ||
			this.cinema ||
			this.#sidewaysLocked ||
			(this.#onPlayerPage && this.#sideways.current)
		);
	}
	/**
	 * Whether the app's frame hides around the player: in cinema mode, fullscreen, the screen held
	 * sideways for the player, or with the app's whole window in picture-in-picture (Android).
	 */
	get immersive(): boolean {
		return (
			this.#onPlayerPage &&
			(this.cinema ||
				this.#fullscreen ||
				this.#sidewaysLocked ||
				this.#player.appInPictureInPicture)
		);
	}

	/**
	 * Lets `room` decide how each movie or episode opens; returns the function that stops, as the
	 * room goes away. The player plays on, unless the room's movie or episode can't load without
	 * the room (it may be unaired, or hidden by the user's content filters): a switch to it ends,
	 * loading, failed, or open while its page is on its way, and one open that the user browsing on
	 * their own doesn't see closes. The player then closes: the player's page gives way to its
	 * title's page, or to the home page when that title is hidden from the user too (the movie or
	 * episode it shows is no longer the one playing, or can't load, and never opens again), and the
	 * picture-in-picture window closes.
	 */
	joinRoom(room: NowPlayingRoom): () => void {
		this.#room = room;
		return () => {
			if (this.#room !== room) return;
			this.#room = undefined;
			// A page change for the room waiting for the user's navigation (the room's page, opened
			// with the player closed) goes with it; closing the player may wait with its own.
			this.#waiting = undefined;
			const switching = this.#switch !== undefined || this.#following !== undefined;
			const item = this.#item;
			if (!switching && (item === undefined || watchItemBrowsable(item, this.#rules()))) return;
			this.#closeRoomOnly();
		};
	}

	/**
	 * Closes the player on what only a room could load, and its picture-in-picture window; the
	 * player's page shown gives way to its title's page, or to the home page when that title is
	 * hidden from the user too.
	 */
	#closeRoomOnly(): void {
		this.#cancelLoading();
		this.#player.close();
		this.#item = undefined;
		this.#startPosition = undefined;
		this.#switch = undefined;
		this.#following = undefined;
		this.cinema = false;
		this.fill = false;
		this.#setSideways(false);
		void this.#player.exitPictureInPicture();
		const page = this.#page;
		if (!this.#onPlayerPage || page === undefined) return;
		if (this.#fullscreen) exitFullscreen();
		const { title } = page;
		const href = titleBrowsable(title, this.#rules())
			? titleHref(title.kind, title.id)
			: resolve('/');
		this.#navigate(href, { replace: true });
	}

	/**
	 * The player fills the screen, or comes back: the whole document's where the window has
	 * fullscreen, and on a phone the screen held sideways (the Android WebView has none).
	 */
	toggleFullscreen(): void {
		if (this.#sidewaysLocked) {
			this.#setSideways(false);
			return;
		}
		if (this.#fullscreen) {
			exitFullscreen();
			return;
		}
		if (!this.#fullscreenUsable) {
			this.#setSideways(true);
			return;
		}
		document.documentElement.requestFullscreen().catch(() => {
			// Refused (no fullscreen in this window): a phone fills its screen sideways, which
			// the layout follows as for a phone turned by hand, and the control stops offering
			// what can't work here.
			this.#fullscreenUsable = false;
			this.#setSideways(true);
		});
	}

	/** Holds the screen sideways (`true`) or lets it follow the phone (`false`). */
	#setSideways(locked: boolean): void {
		if (this.#sidewaysLocked === locked) return;
		this.#sidewaysLocked = locked;
		void setSideways(locked);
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
	 * page; in a room, a page the user didn't choose has already given way to the room's, see
	 * `watch-redirect.ts`). The player opens it, unless it holds it already (back from
	 * picture-in-picture); leaving the player's page closes the player, unless it plays in
	 * picture-in-picture. An episode loading for picture-in-picture keeps loading as the user
	 * browses other pages: only reaching a player's page, or the player closing, cancels it. The
	 * page following a switch that arrives after a newer one began leaves that one loading. Out of
	 * a room, a page only a room could load (the room's page, followed with the player closed,
	 * arriving after the room went away) never opens: it gives way as the room going away leaves
	 * the player's page.
	 */
	navigated(watch: WatchItem | undefined): void {
		// Whichever page arrived, the one following a switch no longer can: the user's own
		// navigation (Back, a link) overtook it, even one that keeps picture-in-picture open.
		const following = this.#following;
		this.#following = undefined;
		this.#waiting = undefined;
		this.#onPlayerPage = watch !== undefined;
		this.#page = watch;
		if (watch === undefined) {
			if (this.#fullscreen) exitFullscreen();
			this.#setSideways(false);
			if (this.#player.pictureInPicture) return;
			this.#cancelLoading();
			this.#player.close();
			this.#item = undefined;
			this.#switch = undefined;
			this.cinema = false;
			this.fill = false;
			return;
		}
		if (this.#room === undefined && !watchItemBrowsable(watch, this.#rules())) {
			this.#closeRoomOnly();
			return;
		}
		// The page following a switch arrives once a newer switch, to another movie or episode,
		// began: that one keeps loading, and its page follows once it opens.
		const switching = this.#switch;
		if (
			following !== undefined &&
			sameMedia(following, watch.media) &&
			switching !== undefined &&
			!sameMedia(switching.media, watch.media)
		) {
			return;
		}
		// A switch to this page's movie or episode ends here: the page loaded it.
		this.#cancelLoading();
		this.#switch = undefined;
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
			void this.#choices.choose(href, { replace: true, reset: false });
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

	/**
	 * A watch-together room plays `media`: the open player switches to it, wherever it shows. The
	 * one open stops at once, and the player shows it loads the room's; `media` loads in place,
	 * without leaving the page shown, in the same `<video>` element (picture-in-picture stays
	 * open); on the player's page, the page follows once it loaded, replacing the page in the
	 * history. One that can't load says so (`switching`'s error), with "Try again" (`retry`):
	 * the player never goes back to the one before. Nothing while the player is closed.
	 */
	switchTo(media: StreamMedia): void {
		if (this.media === undefined) return;
		this.#cancelLoading();
		this.#player.close();
		this.#item = undefined;
		this.#startPosition = undefined;
		this.#waiting = undefined;
		this.#switch = { media };
		const controller = new AbortController();
		this.#loading = controller;
		void this.#loadItem(media, controller.signal).then((result) => {
			if (controller.signal.aborted) return;
			this.#loading = undefined;
			if (!result.ok) {
				this.#switch = { media, error: result.error };
				return;
			}
			this.#switch = undefined;
			this.#item = result.value;
			this.#resume(result.value);
			// The page's own load finds the item cached, and the player open on it: it opens once.
			if (!this.#onPlayerPage) return;
			this.#following = media;
			this.#navigate(watchHref(media), { replace: true, reset: false });
		});
	}

	/**
	 * Opens the player's page of `media`, a watch-together room's while the player is closed: the
	 * player's own page change, which waits for the user's navigation under way (see `#navigate`).
	 */
	openPage(media: StreamMedia): void {
		this.#navigate(watchHref(media), {});
	}

	/**
	 * Tries again what couldn't open: the item, from where it stood, after nothing could play; or
	 * the room's movie or episode the player couldn't switch to.
	 */
	retry(): void {
		const switching = this.#switch;
		if (switching !== undefined) {
			this.switchTo(switching.media);
			return;
		}
		const item = this.#item;
		if (item !== undefined) this.#open(item, this.#player.position);
	}

	/**
	 * Goes to `href`, the player's own page change, unless the user's navigation (Back, a link) is
	 * under way: the page it reaches then decides instead (see `navigated`), and the change is made
	 * only if that navigation is cancelled, the page shown staying.
	 */
	#navigate(href: string, options: NavigationOptions): void {
		if (this.#choices.navigating) {
			this.#waiting = { href, options };
			return;
		}
		void this.#choices.follow(href, options);
	}

	/**
	 * The user's navigation under way was cancelled: the page change waiting for it is made (the
	 * page it was made from still shows, since any page arriving drops it). Without one, the page
	 * following a switch, if any, follows again: history to a fragment's entry (the skip link's)
	 * aborts the navigation to it too, and no page arrives. It does while the player's page shows
	 * and the switch's movie or episode is open, still the room's (a newer switch, or the room
	 * going away, leaves nothing to follow).
	 */
	#navigationCancelled(): void {
		const waiting = this.#waiting;
		this.#waiting = undefined;
		if (waiting !== undefined) {
			void this.#choices.follow(waiting.href, waiting.options);
			return;
		}
		const following = this.#following;
		if (following === undefined) return;
		const open = this.#item?.media;
		if (!this.#onPlayerPage || open === undefined || !sameMedia(open, following)) {
			this.#following = undefined;
			return;
		}
		void this.#choices.follow(watchHref(following), { replace: true, reset: false });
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
