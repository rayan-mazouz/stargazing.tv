/**
 * A watch-together room, as one participant is in it (AGENTS.md, Watch together): the connection,
 * the clock offset to the room, the room's playback on the player, who is in it, and the notices
 * of what others change ("Alex paused"), who joins and leaves, and the connection's state, for
 * the screen and the live region. Loaded on demand, the first time the user starts or joins a
 * room; `Together` holds it.
 * @module
 */

import {
	formatRoomCode,
	fullBudget,
	REQUEST_RATE,
	spend,
	spendableAt,
	type Budget,
	type BudgetRate,
	type DisplayName,
	type ParticipantId,
	type RevisedState,
	type RoomChange,
	type RoomChangeKind,
	type RoomCode,
	type RoomParticipant
} from '@stargazing/room-protocol';
import { roomSocketUrl } from '#lib/backend/backend-client.ts';
import { m } from '#lib/i18n/messages/messages.js';
import { formatNameList, formatPlaybackTime } from '#lib/i18n/format.ts';
import type { NowPlaying } from '#lib/player/now-playing.svelte.ts';
import type { PlayerState } from '#lib/player/player-state.svelte.ts';
import { sameMedia } from '#lib/player/watch-item.ts';
import type { StreamMedia } from '#lib/streams/stream-media.ts';
import { JOIN_SAMPLES, JOIN_SAMPLE_SPACING_MS, SAMPLE_INTERVAL_MS } from '../clock/clock-offset.ts';
import { ClockSampler } from '../clock/clock-sampler.ts';
import { RoomPlayback, type RequestOrigin } from '../playback/room-playback.svelte.ts';
import { streamMediaOf } from '../room-media.ts';
import { inviteLink, roomArrivals } from './room-arrivals.ts';
import {
	openWebSocket,
	RoomConnection,
	type ConnectionEvent,
	type RoomEnd,
	type RoomSocketLike,
	type SocketHandlers
} from '../socket/room-connection.ts';

/**
 * The shortest time between two statuses sent to the room: under its message budget (1 a
 * second), whatever the player does. A status that comes sooner waits, replaced by any newer one.
 * Timed on the monotonic clock, like the request budget, so the device's clock set back holds
 * nothing.
 */
export const STATUS_INTERVAL_MS = 2000;

/**
 * The requests this participant sends at most: the room's request budget (20 at once, then 1
 * every 2 s), less a reserve of 2 for the network's delays, which can bring requests to the room
 * closer together than they were sent. Requests beyond it are held back (see `Room.request`), so
 * the room never closes the socket for them.
 */
export const REQUEST_BUDGET: BudgetRate = {
	burst: REQUEST_RATE.burst - 2,
	refillMs: REQUEST_RATE.refillMs
};

/** Where the participant stands with the room. */
export type RoomStatus = 'connecting' | 'joined' | 'reconnecting' | 'ended';

/**
 * How many of the latest notices are kept: each shows for a few seconds, so notices that come
 * together (a rejoin's "Back in the room", who joined and who left meanwhile) all show and are
 * all announced.
 */
export const NOTICES_KEPT = 3;

/** A notice for the screen and the live region; `id` is new with each. */
export interface RoomNotice {
	readonly text: string;
	readonly id: number;
}

/** What a room needs. */
export interface RoomOptions {
	readonly code: RoomCode;
	readonly displayName: DisplayName;
	readonly backendOrigin: string;
	readonly websiteOrigin: string;
	readonly player: PlayerState;
	readonly nowPlaying: Pick<NowPlaying, 'joinRoom'>;
	/** Opens the player's page of `media`. */
	readonly openPage: (media: StreamMedia) => void;
	/** The room ended for this participant (left, refused, unreachable). */
	readonly onEnded: (end: RoomEnd) => void;
	/** Opens a socket; the DOM's `WebSocket` outside tests. */
	readonly openSocket?: (url: URL, handlers: SocketHandlers) => RoomSocketLike;
}

/** A request held back while the request budget is spent. */
interface HeldRequest {
	readonly change: RoomChange;
	readonly origin: RequestOrigin;
	/** What the player played as it was asked for: what it was meant for. */
	readonly media: StreamMedia | undefined;
}

/**
 * The intent a change expresses, of which only the latest held back counts: a play and a pause
 * are one (playing or paused), every other kind is its own.
 */
type RequestIntent = 'playing' | Exclude<RoomChange['kind'], 'play' | 'pause'>;

function intentOf(change: RoomChange): RequestIntent {
	return change.kind === 'play' || change.kind === 'pause' ? 'playing' : change.kind;
}

/** A request sent that no state of the room has answered yet. */
interface SentRequest {
	readonly requestNumber: number;
	readonly change: RoomChange;
	readonly origin: RequestOrigin;
}

/** What the room was told of this participant. */
interface ParticipantStatus {
	readonly buffering: boolean;
	readonly provider: string | undefined;
}

/** One participant's room. */
export class Room {
	readonly code: RoomCode;
	readonly playback: RoomPlayback;
	readonly #options: RoomOptions;
	readonly #connection: RoomConnection;
	readonly #clock = new ClockSampler();
	#status = $state<RoomStatus>('connecting');
	#end = $state.raw<RoomEnd | undefined>();
	#participants = $state.raw<readonly RoomParticipant[]>([]);
	#self = $state<ParticipantId | undefined>();
	#notices = $state.raw<readonly RoomNotice[]>([]);
	#nextNoticeId = 0;
	#everJoined = false;
	/**
	 * The number of the next request: increasing for as long as the participant is in the room,
	 * across its sockets, so a state answering a request of an earlier socket never answers one of
	 * the current socket's.
	 */
	#nextRequestNumber = 0;
	/**
	 * The requests sent that no state of the room has answered yet, in order. The room applies a
	 * socket's requests in that order, so a state answering request `n` means every earlier one
	 * was processed too (applied, or changing nothing). Cleared at each join.
	 */
	#unanswered: SentRequest[] = [];
	/**
	 * What is left of the request budget on the current socket, on the monotonic clock
	 * (`performance.now()`): the device's clock set back never holds a request for the jump.
	 */
	#requestBudget: Budget = fullBudget(REQUEST_BUDGET, performance.now());
	/**
	 * The requests waiting for the request budget, in order: sent as soon as it allows. At most
	 * one of each intent, the latest (see `request`).
	 */
	#held: HeldRequest[] = [];
	/**
	 * The movie or episode of this participant's latest request for one, sent or held, that no
	 * state of the room answered yet: what the room plays once it gets there.
	 */
	#requestedMedia = $state.raw<StreamMedia | undefined>();
	#heldTimer: ReturnType<typeof setTimeout> | undefined;
	/** Whether the room dropped the connection having lost a change the user made. */
	#userChangeLost = false;
	#sampleTimers: ReturnType<typeof setTimeout>[] = [];
	#sampleInterval: ReturnType<typeof setInterval> | undefined;
	#reported: ParticipantStatus | undefined;
	/** The status to send once the interval since the last one has passed. */
	#pendingStatus: ParticipantStatus | undefined;
	#statusSentAt = Number.NEGATIVE_INFINITY;
	#statusTimer: ReturnType<typeof setTimeout> | undefined;

	constructor(options: RoomOptions) {
		this.code = options.code;
		this.#options = options;
		this.#connection = new RoomConnection({
			url: roomSocketUrl(options.backendOrigin, options.code),
			displayName: options.displayName,
			openSocket: options.openSocket ?? openWebSocket,
			listener: (event) => {
				this.#onConnectionEvent(event);
			}
		});
		this.playback = new RoomPlayback({
			player: options.player,
			nowPlaying: options.nowPlaying,
			request: (change, origin) => this.request(change, origin),
			reportStatus: (buffering, provider) => {
				this.#reportStatus(buffering, provider);
			},
			roomTime: () => this.#clock.roomTime(),
			self: () => this.#self,
			playsElsewhere: () => this.playsElsewhere,
			openPage: options.openPage
		});
	}

	get status(): RoomStatus {
		return this.#status;
	}
	/** Why the room ended for this participant, once it did. */
	get end(): RoomEnd | undefined {
		return this.#end;
	}
	/** Who is in the room, in the order they joined. */
	get participants(): readonly RoomParticipant[] {
		return this.#participants;
	}
	/** This participant's id, once joined. */
	get self(): ParticipantId | undefined {
		return this.#self;
	}
	/** The latest notices, oldest first (at most {@link NOTICES_KEPT}). */
	get notices(): readonly RoomNotice[] {
		return this.#notices;
	}
	/** The code as people read it: `7KQ2-M9XD`. */
	get displayCode(): string {
		return formatRoomCode(this.code);
	}
	/** The invite link: the website's invite page, which opens the app. */
	get inviteLink(): string {
		return inviteLink(this.#options.websiteOrigin, this.code);
	}
	/** What the room plays, once someone picked it. */
	get media(): StreamMedia | undefined {
		const media = this.playback.state?.media;
		return media === undefined ? undefined : streamMediaOf(media);
	}

	/**
	 * Whether the player plays another movie or episode than the room's (or than the one this
	 * participant asked the room for, on its way): the one the room left, open until the room's
	 * opens, or kept in picture-in-picture. Commands on it act here only, never as requests.
	 */
	get playsElsewhere(): boolean {
		const playing = this.#options.player.media;
		const media = this.#requestedMedia ?? this.media;
		return playing !== undefined && media !== undefined && !sameMedia(playing, media);
	}

	/** Connects and joins. */
	start(): void {
		this.playback.start();
		this.#connection.start();
	}

	/** Leaves the room. */
	leave(): void {
		this.#connection.leave();
	}

	/**
	 * Asks the room for `change`, at once, or once the request budget allows. Those held back keep
	 * the user's latest intent only: `change` replaces the one held of its intent (the latest
	 * target of a seek, the last press of play or pause) and goes last, after the intents the user
	 * expressed before it, so the room ends where the user's last command left the player. Another
	 * movie or episode replaces everything held: it starts afresh (its position, playing, speed
	 * and provider). `false` when it isn't a request of its own: while not joined or while the
	 * player plays elsewhere (see `playsElsewhere`; it then acts here only), or when it replaced
	 * one of its intent held back, which the room answers in its place.
	 */
	request(change: RoomChange, origin: RequestOrigin): boolean {
		if (!this.#connection.joined) return false;
		// A command on the movie or episode the room left would apply to the room's, for everyone.
		if (change.kind !== 'media' && this.playsElsewhere) return false;
		const intent = intentOf(change);
		const replaces = this.#held.some((held) => intentOf(held.change) === intent);
		this.#held =
			change.kind === 'media' ? [] : this.#held.filter((held) => intentOf(held.change) !== intent);
		this.#held.push({ change, origin, media: this.#options.player.media });
		this.#updateRequestedMedia();
		this.#sendHeld();
		return !replaces;
	}

	/** Sends the requests held back while the budget allows, and waits for it for the rest. */
	#sendHeld(): void {
		clearTimeout(this.#heldTimer);
		this.#heldTimer = undefined;
		for (let next = this.#held[0]; next !== undefined; next = this.#held[0]) {
			const now = performance.now();
			const budget = spend(REQUEST_BUDGET, this.#requestBudget, now);
			if (budget === undefined) {
				this.#heldTimer = setTimeout(
					() => {
						this.#sendHeld();
					},
					spendableAt(REQUEST_BUDGET, this.#requestBudget) - now
				);
				return;
			}
			const requestNumber = this.#nextRequestNumber;
			// Not sent: the connection is going down, which counts what is held as lost.
			if (!this.#connection.send({ type: 'request', requestNumber, change: next.change })) return;
			this.#requestBudget = budget;
			this.#held.shift();
			this.#nextRequestNumber++;
			this.#unanswered.push({ requestNumber, change: next.change, origin: next.origin });
		}
	}

	/**
	 * Forgets the requests held back that were meant for `left`, which the room no longer plays:
	 * the change of movie or episode overtook them (a seek or a pause carries only a position).
	 * A movie or episode the user picked stays: it is a change of its own.
	 */
	#dropHeldFor(left: StreamMedia): void {
		this.#held = this.#held.filter(
			(held) =>
				held.change.kind === 'media' || held.media === undefined || !sameMedia(held.media, left)
		);
	}

	/** Forgets the requests held back: they never reach the room. */
	#dropHeld(): void {
		clearTimeout(this.#heldTimer);
		this.#heldTimer = undefined;
		this.#held = [];
		this.#updateRequestedMedia();
	}

	/** Finds the latest movie or episode asked for among the requests sent unanswered and held. */
	#updateRequestedMedia(): void {
		let requested: StreamMedia | undefined;
		for (const { change } of [...this.#unanswered, ...this.#held]) {
			if (change.kind === 'media') requested = streamMediaOf(change.media);
		}
		this.#requestedMedia = requested;
	}

	#onConnectionEvent(event: ConnectionEvent): void {
		switch (event.type) {
			case 'joined': {
				const previous = this.#participants.filter((participant) => participant.id !== this.#self);
				this.#status = 'joined';
				this.#self = event.welcome.participantId;
				this.#participants = event.welcome.participants;
				// A rejoined participant starts without a status: the room is told it again.
				this.#pendingStatus ??= this.#reported;
				this.#reported = undefined;
				this.#sendStatus();
				// The room's state as of now: requests sent before it either made it or were lost.
				this.#unanswered = [];
				this.#updateRequestedMedia();
				// The room's budget is the new socket's.
				this.#requestBudget = fullBudget(REQUEST_BUDGET, performance.now());
				if (this.#everJoined) {
					this.#announce(
						this.#userChangeLost ? m.together_notice_change_lost() : m.together_notice_reconnected()
					);
					// Who came and went while this participant was away.
					this.#announceArrivals(previous, event.welcome.participants);
				}
				this.#userChangeLost = false;
				this.#everJoined = true;
				this.#clock.reset();
				this.playback.receive(event.welcome.revised, true);
				this.#sampleClock();
				return;
			}
			case 'message':
				this.#onMessage(event.message);
				return;
			case 'reconnecting':
				this.#status = 'reconnecting';
				this.#stopSampling();
				// The room closes a joined socket with `unavailable` when it can't store a request, or
				// with `tooManyMessages` when a budget is spent: that request and those sent after it
				// are lost, and are among those unanswered; those held back are lost on any drop. Said
				// once back in the room, and only when one was the user's: the app's own need no word,
				// as it follows the room. An unanswered request may also have been processed (one that
				// changed nothing, with no later one answered), which the notice then says wrongly.
				this.#userChangeLost ||= [
					...(event.code === 'unavailable' || event.code === 'tooManyMessages'
						? this.#unanswered
						: []),
					...this.#held
				].some((request) => request.origin === 'user');
				this.#dropHeld();
				this.#announce(m.together_notice_reconnecting());
				return;
			case 'ended':
				this.#status = 'ended';
				this.#end = event.end;
				this.#stopSampling();
				clearTimeout(this.#statusTimer);
				this.#dropHeld();
				this.playback.stop();
				this.#options.onEnded(event.end);
				return;
			default: {
				const unhandled: never = event;
				throw new Error(`Unhandled connection event: ${String(unhandled)}`);
			}
		}
	}

	#onMessage(message: Extract<ConnectionEvent, { type: 'message' }>['message']): void {
		switch (message.type) {
			case 'state': {
				const left = this.media;
				this.#answered(message.revised);
				this.#noticeChange(message.revised);
				this.playback.receive(message.revised, false);
				const media = this.media;
				if (left !== undefined && (media === undefined || !sameMedia(left, media))) {
					this.#dropHeldFor(left);
				}
				return;
			}
			case 'participants':
				this.#announceArrivals(this.#participants, message.participants);
				this.#participants = message.participants;
				return;
			case 'clockReply':
				this.#clock.reply(message.id, message.roomTime);
				return;
			default: {
				const unhandled: never = message;
				throw new Error(`Unhandled room message: ${String(unhandled)}`);
			}
		}
	}

	/** A burst of clock samples, then one every few minutes: the join's fresh estimate. */
	#sampleClock(): void {
		this.#stopSampling();
		for (let index = 0; index < JOIN_SAMPLES; index++) {
			this.#sampleTimers.push(
				setTimeout(() => {
					this.#sendSample();
				}, index * JOIN_SAMPLE_SPACING_MS)
			);
		}
		this.#sampleInterval = setInterval(() => {
			this.#sendSample();
		}, SAMPLE_INTERVAL_MS);
	}

	#sendSample(): void {
		this.#connection.send({ type: 'clockSample', id: this.#clock.next() });
	}

	#stopSampling(): void {
		for (const timer of this.#sampleTimers) clearTimeout(timer);
		this.#sampleTimers = [];
		clearInterval(this.#sampleInterval);
	}

	#reportStatus(buffering: boolean, provider: string | undefined): void {
		this.#pendingStatus = { buffering, provider };
		this.#sendStatus();
	}

	/**
	 * Sends the pending status, unless the room has it already; one sent less than
	 * `STATUS_INTERVAL_MS` ago makes it wait. One not sent (the connection down) stays pending
	 * until the next join.
	 */
	#sendStatus(): void {
		const status = this.#pendingStatus;
		if (status === undefined || this.#statusTimer !== undefined) return;
		const reported = this.#reported;
		if (reported?.buffering === status.buffering && reported.provider === status.provider) {
			this.#pendingStatus = undefined;
			return;
		}
		const wait = this.#statusSentAt + STATUS_INTERVAL_MS - performance.now();
		if (wait > 0) {
			this.#statusTimer = setTimeout(() => {
				this.#statusTimer = undefined;
				this.#sendStatus();
			}, wait);
			return;
		}
		const { buffering, provider } = status;
		const sent = this.#connection.send({
			type: 'status',
			buffering,
			...(provider === undefined ? {} : { provider })
		});
		if (!sent) return;
		this.#reported = status;
		this.#pendingStatus = undefined;
		this.#statusSentAt = performance.now();
	}

	/** Forgets the requests a state made by this participant answers: its own and every earlier one. */
	#answered(revised: RevisedState): void {
		if (!('changedBy' in revised) || revised.changedBy !== this.#self) return;
		const { requestNumber } = revised;
		this.#unanswered = this.#unanswered.filter((request) => request.requestNumber > requestNumber);
		this.#updateRequestedMedia();
	}

	/** Says what another participant changed. */
	#noticeChange(revised: RevisedState): void {
		if (!('changedBy' in revised) || revised.changedBy === this.#self) return;
		const name = this.#nameOf(revised.changedBy);
		const text = changeNotice(revised.change, name, revised, this.playback.state);
		if (text !== undefined) this.#announce(text);
	}

	/** Says who joined and who left from `before` to `after`: one notice for each, naming them all. */
	#announceArrivals(before: readonly RoomParticipant[], after: readonly RoomParticipant[]): void {
		const { joined, left } = roomArrivals(before, after, this.#self);
		if (joined.length > 0) {
			this.#announce(m.together_notice_joined({ name: formatNameList(joined) }));
		}
		if (left.length > 0) {
			this.#announce(m.together_notice_left({ name: formatNameList(left) }));
		}
	}

	#nameOf(id: ParticipantId): string {
		return (
			this.#participants.find((participant) => participant.id === id)?.displayName ??
			m.together_someone()
		);
	}

	#announce(text: string): void {
		this.#nextNoticeId++;
		this.#notices = [...this.#notices, { text, id: this.#nextNoticeId }].slice(-NOTICES_KEPT);
	}
}

/** The notice of `change`, made by `name`, from `previous` to `revised`'s state. */
function changeNotice(
	change: RoomChangeKind,
	name: string,
	revised: RevisedState,
	previous: RevisedState['state'] | undefined
): string | undefined {
	const { state } = revised;
	switch (change) {
		case 'play':
			return m.together_notice_played({ name });
		case 'pause':
			return m.together_notice_paused({ name });
		case 'seek':
			return m.together_notice_seeked({ name, time: formatPlaybackTime(state.position) });
		case 'speed':
			return state.speed === 1
				? m.together_notice_speed_normal({ name })
				: m.together_notice_speed({ name, speed: String(state.speed) });
		case 'provider':
			return m.together_notice_provider({ name, provider: state.provider ?? '' });
		case 'media': {
			const before = previous?.media;
			const after = state.media;
			const sameSeries =
				before?.kind === 'episode' &&
				after?.kind === 'episode' &&
				before.seriesId === after.seriesId;
			return sameSeries ? m.together_notice_episode({ name }) : m.together_notice_title({ name });
		}
		case 'firstProvider':
			return undefined;
		default: {
			const unhandled: never = change;
			return unhandled;
		}
	}
}
