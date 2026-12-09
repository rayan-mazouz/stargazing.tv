/**
 * Watch together, as the whole app sees it (AGENTS.md, Watch together): the room the user is in,
 * if any, starting one (created on the backend, then joined like any other), joining one by its
 * code, leaving, and what went wrong last (a room that couldn't be created, or one that ended for
 * this participant). Light and created by the root layout; the room itself (connection, clock,
 * playback) loads on demand the first time it is needed.
 * @module
 */

import type { DisplayName, RoomCode } from '@stargazing/room-protocol';
import { createContext } from 'svelte';
import type { BackendError } from '#lib/backend/backend-error.ts';
import type { SettingsState } from '#lib/library/settings-state.svelte.ts';
import type { NowPlaying } from '#lib/player/now-playing.svelte.ts';
import type { PlayerState } from '#lib/player/player-state.svelte.ts';
import type { WatchChoices } from '#lib/player/watch-choice.ts';
import { watchHref } from '#lib/player/watch-links.ts';
import type { Room } from './room/room.svelte.ts';
import type { RoomEnd, RoomSocketLike, SocketHandlers } from './socket/room-connection.ts';

/** What went wrong last. */
export type TogetherProblem =
	/** The room couldn't be created. */
	| { readonly kind: 'creation'; readonly error: BackendError }
	/** The room ended for this participant. */
	| { readonly kind: 'ended'; readonly end: Exclude<RoomEnd, { readonly kind: 'left' }> };

/** What watch together works with. */
export interface TogetherOptions {
	readonly settings: Pick<SettingsState, 'displayName'>;
	readonly player: PlayerState;
	readonly nowPlaying: Pick<NowPlaying, 'joinRoom' | 'switchTo' | 'media'>;
	/** Makes the app's own navigations, which are no choice of the user's. */
	readonly choices: Pick<WatchChoices, 'follow'>;
	readonly backendOrigin: string;
	readonly websiteOrigin: string;
	/** Opens a room's socket; the DOM's `WebSocket` outside tests. */
	readonly openSocket?: (url: URL, handlers: SocketHandlers) => RoomSocketLike;
}

/** Watch together for the whole app. */
export class Together {
	readonly #options: TogetherOptions;
	#room = $state.raw<Room | undefined>();
	#busy = $state(false);
	/** The joins by code under way (not the one of the room the user is starting). */
	#joins = $state(0);
	#problem = $state.raw<TogetherProblem | undefined>();
	#creation: AbortController | undefined;
	/**
	 * Increases with each join and each leave: a join whose room loads on demand checks it is still
	 * the latest once loaded, so of two joins at once, or a join and a leave, only the latest ends
	 * in a room.
	 */
	#generation = 0;
	#roomGoneListeners: readonly (() => void)[] = [];

	constructor(options: TogetherOptions) {
		this.#options = options;
	}

	/** The room the user is in. */
	get room(): Room | undefined {
		return this.#room;
	}
	/** Whether a room is being started: created, then joined. */
	get busy(): boolean {
		return this.#busy;
	}
	/**
	 * Whether a room is being joined by its code (not the one the user is starting), a start under
	 * way included: the join overtakes it.
	 */
	get joining(): boolean {
		return this.#joins > 0;
	}
	/** Whether a room is being created or joined. */
	get entering(): boolean {
		return this.#busy || this.#joins > 0;
	}
	/** Whether the user is in a room, or on the way into one (creating it or joining it). */
	get roomOpen(): boolean {
		return this.#room !== undefined || this.entering;
	}
	/** What went wrong last, until dismissed or the next room. */
	get problem(): TogetherProblem | undefined {
		return this.#problem;
	}

	/**
	 * Creates a room and joins it; whether the user ended in it (not when another join or a leave
	 * came meanwhile). What the player plays, if anything, becomes the room's.
	 */
	async start(): Promise<boolean> {
		if (this.#busy) return false;
		this.#creation?.abort();
		const controller = new AbortController();
		this.#creation = controller;
		this.#busy = true;
		this.#problem = undefined;
		try {
			const { createRoom } = await import('#lib/backend/backend-client.ts');
			const created = await createRoom(this.#options.backendOrigin, fetch, controller.signal);
			if (controller.signal.aborted) return false;
			if (!created.ok) {
				if (created.error.kind !== 'aborted') {
					this.#problem = { kind: 'creation', error: created.error };
				}
				return false;
			}
			await this.#join(created.value);
			return this.#room?.code === created.value;
		} finally {
			if (this.#creation === controller) {
				this.#creation = undefined;
				this.#busy = false;
			}
		}
	}

	/** Joins the room `code`, leaving the one the user is in, under the display name in settings. */
	async join(code: RoomCode): Promise<void> {
		this.#joins += 1;
		try {
			await this.#join(code);
		} finally {
			this.#joins -= 1;
		}
	}

	async #join(code: RoomCode): Promise<void> {
		const displayName = this.#options.settings.displayName;
		if (displayName === undefined || this.#room?.code === code) return;
		this.leave();
		const generation = this.#generation;
		this.#problem = undefined;
		await this.#enter(code, displayName, generation);
	}

	async #enter(code: RoomCode, displayName: DisplayName, generation: number): Promise<void> {
		const { Room } = await import('./room/room.svelte.ts');
		// Another join, or a leave, came while the room loaded: this one never connects.
		if (generation !== this.#generation) return;
		const { player, nowPlaying, choices, backendOrigin, websiteOrigin, openSocket } = this.#options;
		const room: Room = new Room({
			code,
			displayName,
			backendOrigin,
			websiteOrigin,
			player,
			nowPlaying,
			...(openSocket === undefined ? {} : { openSocket }),
			openPage: (media) => {
				void choices.follow(watchHref(media));
			},
			onEnded: (end) => {
				if (this.#room !== room) return;
				this.#room = undefined;
				if (end.kind !== 'left') this.#problem = { kind: 'ended', end };
				this.#roomGone();
			}
		});
		this.#room = room;
		room.start();
	}

	/** Leaves the room the user is in; the player plays on, on its own. */
	leave(): void {
		this.#generation++;
		this.#creation?.abort();
		const room = this.#room;
		if (room === undefined) return;
		this.#room = undefined;
		room.leave();
		this.#roomGone();
	}

	/**
	 * Calls `listener` each time the room the user is in goes away (left, or ended for them),
	 * until the returned function is called: what shows the room closes with it.
	 */
	onRoomGone(listener: () => void): () => void {
		this.#roomGoneListeners = [...this.#roomGoneListeners, listener];
		return () => {
			this.#roomGoneListeners = this.#roomGoneListeners.filter((each) => each !== listener);
		};
	}

	#roomGone(): void {
		for (const listener of this.#roomGoneListeners) listener();
	}

	/** Forgets what went wrong last. */
	dismissProblem(): void {
		this.#problem = undefined;
	}
}

/** The app's {@link Together}, provided by the root layout. */
export const [getTogether, setTogether] = createContext<Together>();
