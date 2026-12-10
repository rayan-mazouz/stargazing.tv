/**
 * Playback in a room (AGENTS.md, Playback sync): applies the room's states to the player, keeps it
 * in sync, and turns the user's own commands into requests.
 *
 * - **The room's states**: only states newer than the one applied count. Everyone plays the
 *   room's movie or episode: an open player switches to it in place wherever it shows (on its
 *   page, or in picture-in-picture while another page shows); with the player closed, the room
 *   changing its movie or episode (or the one it plays on joining) opens its player's page. A
 *   player's page of another that the user didn't choose (history) gives way to the room's. On
 *   the one the player plays, the room's provider, speed, and playing or paused are applied, then
 *   the drift is corrected. With the player closed, the others' play, pause, seek and speed are
 *   only recorded.
 * - **Drift**: at each `timeupdate`, against where the room says playback should be (its state and
 *   the room's clock): nudged, or a seek (`drift.ts`). Not while buffering: the participant
 *   catches up by seeking once it plays again; the room doesn't wait for anyone.
 * - **The user's commands**, which reach the player from any input, go to the room as requests,
 *   applied at once here too, so nothing waits for the round trip. A seek's request waits for the
 *   last of a quick run of seeks, and carries that seek's target (the room may hold it back
 *   longer for its request budget, the latest target replacing it). Until the room sends the state
 *   that follows it (made by this participant's seek), the room's position is behind the user's
 *   choice: the drift isn't corrected, and the room's states apply all but their position. While
 *   the connection is down, the commands act here only. While the player switches to the room's
 *   movie or episode, nothing reaches the room: a pause becomes a local pause while the room
 *   plays (the room's then opens paused), as does the picture-in-picture window closing, play
 *   ends it, and seeks and speeds are dropped.
 * - **Buffering** is reported to the room only once playback has waited for data for a second
 *   (a quick seek's wait, or a run of seeks, never is), and its end once it plays again.
 * - **The local pause**: a pause the player didn't command is the participant's own (see
 *   `local-pause.ts`), with "Catch up".
 * - **The provider**: everyone plays the room's. The first stream of a movie or episode sets it.
 *   A participant whose stream of the room's provider fails moves to another on its own, and is
 *   told that sync may be off; it tries the room's again only once the room picks another
 *   provider, or the user picks one, never on each new state. When the room's provider hadn't
 *   answered yet as the first stream started, it moves to it once it answers.
 * @module
 */

import {
	expectedPosition,
	type ParticipantId,
	type RevisedState,
	type RoomChange,
	type RoomState
} from '@stargazing/room-protocol';
import type { NowPlaying, NowPlayingRoom, RoomOpening } from '#lib/player/now-playing.svelte.ts';
import type { PlayerEvent, PlayerState } from '#lib/player/player-state.svelte.ts';
import { playbackSpeedOf } from '#lib/player/playback-speed.ts';
import { sameMedia, type WatchItem } from '#lib/player/watch-item.ts';
import { seconds } from '#lib/seconds.ts';
import type { StreamMedia } from '#lib/streams/stream-media.ts';
import { roomMediaOf, streamMediaOf } from '../room-media.ts';
import { correctDrift, DRIFT_TOLERANCE } from './drift.ts';
import { arrivingState, pressPlay, type PlayerHolding } from './local-pause.ts';

/** The movie or episode `state` plays, as the player takes it. */
function mediaOf(state: RoomState | undefined): StreamMedia | undefined {
	return state?.media === undefined ? undefined : streamMediaOf(state.media);
}

/** How long a seek's request waits for the next seek of a quick run (a key held, taps). */
export const SEEK_REQUEST_DELAY_MS = 300;

/** How long playback waits for data before the room is told this participant is buffering. */
export const BUFFERING_REPORT_DELAY_MS = 1000;

/**
 * Who a request comes from: the user's own command (a movie or episode the user opened included),
 * or the app on its own (the first stream's provider, what the player plays offered to a room
 * that plays nothing).
 */
export type RequestOrigin = 'user' | 'app';

/** What the room's playback works with. */
export interface RoomPlaybackContext {
	readonly player: PlayerState;
	readonly nowPlaying: Pick<NowPlaying, 'joinRoom' | 'switchTo' | 'media'>;
	/** Sends a request to the room: `false` while not joined. */
	readonly request: (change: RoomChange, origin: RequestOrigin) => boolean;
	/** Tells the room this participant's status. */
	readonly reportStatus: (buffering: boolean, provider: string | undefined) => void;
	/** The room's clock now, once estimated. */
	readonly roomTime: () => number | undefined;
	/** This participant's id, once joined. */
	readonly self: () => ParticipantId | undefined;
	/**
	 * The movie or episode of this participant's latest request for one that the room hasn't
	 * answered yet: what the room plays once it gets there (see `Room`).
	 */
	readonly requestedMedia: () => StreamMedia | undefined;
	/** Opens the player's page of `media`, while the player is closed. */
	readonly openPage: (media: StreamMedia) => void;
}

/** Playback in one room, for as long as the participant is in it. */
export class RoomPlayback implements NowPlayingRoom {
	readonly #context: RoomPlaybackContext;
	#revision = -1;
	#state = $state.raw<RoomState | undefined>();
	#localPause = $state(false);
	/** The provider the player had to fall back to, when the room's failed here. */
	#ownProvider = $state<string | undefined>();
	/** The room's provider last applied to the movie or episode open. */
	#appliedProvider: string | undefined;
	#nudging = false;
	/** Set while the request of the user's last seek waits for the end of a quick run of seeks. */
	#seekTimer: ReturnType<typeof setTimeout> | undefined;
	/** The requests of the user's seeks sent that no state of the room follows yet. */
	#awaitedSeeks = 0;
	#waitingTimer: ReturnType<typeof setTimeout> | undefined;
	/** Whether the room was last told this participant is buffering. */
	#reportedBuffering = false;
	#stops: (() => void)[] = [];

	constructor(context: RoomPlaybackContext) {
		this.#context = context;
	}

	/** The room's latest state. */
	get state(): RoomState | undefined {
		return this.#state;
	}
	/** Whether the participant is paused out of sync with the room (a pause they didn't command). */
	get localPause(): boolean {
		return this.#localPause;
	}
	/** The provider played here in place of the room's, which failed here: sync may be off. */
	get ownProvider(): string | undefined {
		return this.#ownProvider;
	}

	/** Starts: takes the player's commands, the openings and the player's events. */
	start(): void {
		const { player, nowPlaying } = this.#context;
		this.#stops = [
			// While the player switches to the room's movie or episode (it plays none), the user's
			// commands reach nothing the room plays: they act here only.
			player.routeCommands({
				play: () => {
					if (player.media === undefined) this.#localPause = false;
					else this.#play();
				},
				pause: () => {
					if (player.media === undefined) {
						// A paused room's opens paused anyway: nothing to hold.
						if (this.#state?.playing === true) this.#localPause = true;
						return;
					}
					player.applyPause();
					this.#context.request({ kind: 'pause', position: player.position }, 'user');
				},
				seek: (position) => {
					if (player.media === undefined) return;
					player.applySeek(position);
					this.#requestSeek(position);
				},
				setSpeed: (speed) => {
					// Already the speed (a held `>` at the fastest): no request for nothing.
					if (player.media === undefined || speed === player.speed) return;
					player.applySpeed(speed);
					this.#context.request({ kind: 'speed', speed }, 'user');
				},
				switchProvider: (name) => {
					if (!player.applyProvider(name)) return;
					this.#ownProvider = undefined;
					this.#context.request({ kind: 'provider', provider: name }, 'user');
				}
			}),
			nowPlaying.joinRoom(this),
			player.onEvent((event) => {
				this.#onPlayerEvent(event);
			})
		];
	}

	/** Stops: the player is the participant's own again, at its own speed. */
	stop(): void {
		this.#dropOwnSeek();
		clearTimeout(this.#waitingTimer);
		for (const stop of this.#stops) stop();
		this.#stops = [];
	}

	/**
	 * The room's state, on joining (`joined`: applied whatever its revision, since it is the room's
	 * as of now) or as it changes. When the room plays nothing yet and the player plays something,
	 * the room is asked to play that, from where it stands.
	 */
	receive(revised: RevisedState, joined: boolean): void {
		if (!joined && revised.revision <= this.#revision) return;
		this.#followOwnSeek(revised, joined);
		const previousMedia = mediaOf(this.#state);
		this.#revision = revised.revision;
		this.#state = revised.state;
		const { player } = this.#context;
		const roomMedia = mediaOf(revised.state);
		// The room left what the player plays: the user's seek in it is overtaken, its request
		// (waiting, or held back by the room) never sent.
		const left =
			previousMedia !== undefined &&
			(roomMedia === undefined || !sameMedia(previousMedia, roomMedia));
		if (left && player.media !== undefined && sameMedia(player.media, previousMedia)) {
			this.#dropOwnSeek();
		}
		if (roomMedia === undefined) {
			if (joined && player.media !== undefined) this.#offerPlaying(player.media);
			return;
		}
		this.#follow(roomMedia, previousMedia === undefined || !sameMedia(previousMedia, roomMedia));
	}

	/** Applies the room's latest state, ending a local pause. */
	catchUp(): void {
		this.#localPause = false;
		const media = mediaOf(this.#state);
		if (media !== undefined) this.#follow(media, true);
	}

	/**
	 * Follows the room playing `media` (`changed`: another than the last state's): applies its
	 * state to the player playing it, switches the open player to it, or opens its page.
	 */
	#follow(media: StreamMedia, changed: boolean): void {
		const playing = this.#context.player.media;
		const arriving = arrivingState({
			localPause: this.#localPause,
			playsRoomMedia: playing !== undefined && sameMedia(playing, media),
			holds: this.#holding(media),
			mediaChanged: changed
		});
		switch (arriving) {
			case 'apply':
				this.#apply();
				return;
			case 'switch':
				this.#context.nowPlaying.switchTo(media);
				return;
			case 'open':
				this.#context.openPage(media);
				return;
			case 'record':
				return;
			default: {
				const unhandled: never = arriving;
				throw new Error(`Unhandled arriving state: ${String(unhandled)}`);
			}
		}
	}

	/**
	 * What the player holds, open or switching to, against the room playing `media`: the one
	 * this participant asked the room for, on its way, counts as the room's.
	 */
	#holding(media: StreamMedia): PlayerHolding {
		const held = this.#context.nowPlaying.media;
		if (held === undefined) return 'nothing';
		const requested = this.#context.requestedMedia();
		const room = sameMedia(held, media) || (requested !== undefined && sameMedia(held, requested));
		return room ? 'room' : 'other';
	}

	/**
	 * The movie or episode whose page takes the place of the player's page of `media`, which the
	 * user didn't choose (reached through history, or left behind; see `watch-redirect.ts`): the
	 * one the user asked the room for, while the request is on its way, otherwise what the room
	 * plays, when it is another. `undefined` when `media`'s page may load.
	 */
	replacement(media: StreamMedia): StreamMedia | undefined {
		// The user's own request, on its way, is what the room is about to play.
		const requested = this.#context.requestedMedia();
		if (requested !== undefined) return sameMedia(requested, media) ? undefined : requested;
		const roomMedia = mediaOf(this.#state);
		if (roomMedia === undefined || sameMedia(roomMedia, media)) return undefined;
		return roomMedia;
	}

	opening(item: WatchItem): RoomOpening {
		const state = this.#state;
		const media = mediaOf(state);
		if (state !== undefined && media !== undefined && sameMedia(media, item.media)) {
			const roomTime = this.#context.roomTime() ?? state.at;
			return {
				position: seconds(expectedPosition(state, roomTime)),
				paused: this.#localPause || !state.playing
			};
		}
		// The user's own choice (or a page of the player while the room plays nothing): the room
		// plays it, from its start, for everyone.
		this.#context.request({ kind: 'media', media: roomMediaOf(item.media) }, 'user');
		return { position: seconds(0), paused: this.#localPause };
	}

	/** Asks the room to play what the player plays, from where it stands, on its provider. */
	#offerPlaying(media: StreamMedia): void {
		const { player } = this.#context;
		const provider = player.stream?.provider;
		this.#context.request(
			{
				kind: 'media',
				media: roomMediaOf(media),
				position: player.position,
				// The stream still looked up when the room welcomes this participant plays once found.
				playing: player.playingOrStarting,
				...(provider === undefined ? {} : { provider })
			},
			'app'
		);
	}

	/**
	 * Play pressed: out of a local pause, catch up first, then ask the room to play if it is
	 * paused; otherwise, ask the room to play (see `pressPlay`).
	 */
	#play(): void {
		const press = pressPlay(this.#localPause, this.#state?.playing ?? false);
		if (press.catchUp) this.catchUp();
		if (!press.requestPlay) return;
		this.#context.player.applyPlay();
		this.#context.request({ kind: 'play' }, 'user');
	}

	/**
	 * Sends the request of the user's seek to `target` once a quick run of seeks ends: the target
	 * the user chose, wherever the room's states moved playback meanwhile.
	 */
	#requestSeek(target: number): void {
		clearTimeout(this.#seekTimer);
		this.#stopNudging();
		this.#seekTimer = setTimeout(() => {
			this.#seekTimer = undefined;
			if (this.#context.request({ kind: 'seek', position: target }, 'user')) this.#awaitedSeeks++;
		}, SEEK_REQUEST_DELAY_MS);
	}

	/**
	 * Counts the room's state that follows a seek request of the user's. A join's state is the
	 * room's as of now: requests sent before it either made it or were lost.
	 */
	#followOwnSeek(revised: RevisedState, joined: boolean): void {
		if (joined) {
			this.#awaitedSeeks = 0;
			return;
		}
		const self = this.#context.self();
		if (this.#awaitedSeeks === 0 || self === undefined || !('changedBy' in revised)) return;
		if (revised.change === 'seek' && revised.changedBy === self) this.#awaitedSeeks--;
	}

	/** Whether a seek of the user's is ahead of the room's state: its position isn't the room's. */
	#ownSeekPending(): boolean {
		return this.#seekTimer !== undefined || this.#awaitedSeeks > 0;
	}

	/**
	 * Forgets the user's seek, as another movie or episode opens or the room plays another, or
	 * the room is left.
	 */
	#dropOwnSeek(): void {
		clearTimeout(this.#seekTimer);
		this.#seekTimer = undefined;
		this.#awaitedSeeks = 0;
	}

	#stopNudging(): void {
		if (!this.#nudging) return;
		this.#nudging = false;
		this.#context.player.nudge(1);
	}

	/** Applies the state to the player playing the room's movie or episode. */
	#apply(): void {
		const state = this.#state;
		const { player } = this.#context;
		if (state === undefined || player.status !== 'playing') return;
		this.#applyProvider(state.provider);
		const speed = playbackSpeedOf(state.speed);
		if (speed !== undefined && player.speed !== speed) player.applySpeed(speed);
		if (state.playing && player.paused) player.applyPlay();
		if (!state.playing && !player.paused) player.applyPause();
		this.#correct(true);
	}

	/**
	 * Plays the room's provider, unless its stream already failed here and the room still names
	 * it: the room picking another provider is what makes it worth trying again.
	 */
	#applyProvider(provider: string | undefined): void {
		const { player } = this.#context;
		const picked = provider !== this.#appliedProvider;
		this.#appliedProvider = provider;
		if (provider === undefined || player.stream?.provider === provider) {
			this.#ownProvider = undefined;
			return;
		}
		if (!picked && player.providerFailed(provider)) return;
		this.#ownProvider = player.applyProvider(provider) ? undefined : player.stream?.provider;
	}

	/**
	 * A provider answered: when the room's wasn't playable here as the stream started, it may be
	 * now (one that failed here stays aside).
	 */
	#followLateProvider(): void {
		const state = this.#state;
		const { player } = this.#context;
		if (state === undefined || this.#ownProvider === undefined || this.#localPause) return;
		if (player.status !== 'playing' || !this.#isRoomMedia()) return;
		this.#applyProvider(state.provider);
	}

	/**
	 * Corrects the drift against where the room says playback should be now. `applied`: the room's
	 * playing or paused was just applied, so the element's events saying so may still be on their
	 * way; a paused room's position is reached now, since no `timeupdate` comes while paused.
	 * Nothing while a seek of the user's is ahead of the room's state. A paused room's position
	 * needs no clock (a rejoin's estimate is still coming); a playing room's waits for it.
	 */
	#correct(applied = false): void {
		const state = this.#state;
		const { player } = this.#context;
		const roomTime = this.#context.roomTime();
		if (state === undefined || this.#localPause) return;
		if (roomTime === undefined && state.playing) return;
		if (player.status !== 'playing' || player.buffering || this.#ownSeekPending()) return;
		// A pause of the user's own on its way to the room, or the room's play not applied yet.
		if (!applied && player.paused === state.playing) return;
		const expected = expectedPosition(state, roomTime ?? state.at);
		if (!state.playing) {
			if (Math.abs(player.position - expected) >= DRIFT_TOLERANCE) player.applySeek(expected);
			return;
		}
		const correction = correctDrift(player.position, expected, state.speed, this.#nudging);
		if (correction.kind === 'seek') {
			this.#nudging = false;
			player.nudge(1);
			player.applySeek(correction.position);
			return;
		}
		const factor = correction.rate / state.speed;
		this.#nudging = factor !== 1;
		player.nudge(factor);
	}

	#onPlayerEvent(event: PlayerEvent): void {
		switch (event.type) {
			case 'timeUpdated':
				if (this.#isRoomMedia()) this.#correct();
				return;
			case 'pausedBySystem':
				if (this.#isRoomMedia()) this.#localPause = true;
				return;
			case 'streamStarted':
				this.#streamStarted(event.provider, event.reason);
				return;
			case 'waitingChanged':
				this.#onWaiting(event.waiting);
				return;
			case 'closing':
				this.#onWaiting(false);
				return;
			case 'providersChanged':
				this.#followLateProvider();
				return;
			case 'opened':
				this.#dropOwnSeek();
				this.#nudging = false;
				this.#ownProvider = undefined;
				this.#appliedProvider = undefined;
				return;
			case 'leftPictureInPicture':
				this.#leftPictureInPicture();
				return;
			case 'subtitlesListed':
			case 'playing':
			case 'paused':
			case 'ended':
			case 'failed':
				return;
			default: {
				const unhandled: never = event;
				throw new Error(`Unhandled player event: ${String(unhandled)}`);
			}
		}
	}

	/**
	 * Closing the picture-in-picture window pauses playback (AGENTS.md, Player). While the player
	 * switches, no video plays to pause: the pause is held for the room's movie or episode, which
	 * opens paused, with "Catch up". Leaving it for the player's page ("Back to tab") does the
	 * same, since the two can't be told apart.
	 */
	#leftPictureInPicture(): void {
		const { player, nowPlaying } = this.#context;
		const switching = player.media === undefined && nowPlaying.media !== undefined;
		if (switching && this.#state?.playing === true) this.#localPause = true;
	}

	/** Tells the room of buffering once the wait lasts, and of its end if it was told. */
	#onWaiting(waiting: boolean): void {
		clearTimeout(this.#waitingTimer);
		this.#waitingTimer = undefined;
		if (waiting) {
			this.#waitingTimer = setTimeout(() => {
				this.#waitingTimer = undefined;
				this.#reportBuffering(true);
			}, BUFFERING_REPORT_DELAY_MS);
			return;
		}
		if (this.#reportedBuffering) this.#reportBuffering(false);
	}

	#reportBuffering(buffering: boolean): void {
		this.#reportedBuffering = buffering;
		this.#context.reportStatus(buffering, this.#context.player.stream?.provider);
	}

	#streamStarted(provider: string, reason: 'first' | 'fallback' | 'chosen'): void {
		const state = this.#state;
		this.#context.reportStatus(this.#reportedBuffering, provider);
		// A provider chosen here (the user's, or the room's being applied) needs nothing more.
		if (state?.media === undefined || reason === 'chosen' || !this.#isRoomMedia()) return;
		if (reason === 'fallback') {
			this.#ownProvider = provider;
			return;
		}
		if (state.provider === undefined) {
			this.#context.request({ kind: 'firstProvider', media: state.media, provider }, 'app');
		}
		if (!this.#localPause) this.#apply();
	}

	/** Whether the player plays the room's movie or episode. */
	#isRoomMedia(): boolean {
		const state = this.#state;
		const playing = this.#context.player.media;
		const media = mediaOf(state);
		return media !== undefined && playing !== undefined && sameMedia(media, playing);
	}
}
