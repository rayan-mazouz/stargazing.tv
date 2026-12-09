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
 */
export const STATUS_INTERVAL_MS = 2000;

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

/** A request sent that no state of the room has answered yet. */
interface SentRequest {
	readonly requestNumber: number;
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

	/** Connects and joins. */
	start(): void {
		this.playback.start();
		this.#connection.start();
	}

	/** Leaves the room. */
	leave(): void {
		this.#connection.leave();
	}

	/** Asks the room for `change`: `false` while not joined (it then acts here only). */
	request(change: RoomChange, origin: RequestOrigin): boolean {
		const requestNumber = this.#nextRequestNumber;
		const sent = this.#connection.send({ type: 'request', requestNumber, change });
		if (!sent) return false;
		this.#nextRequestNumber++;
		this.#unanswered.push({ requestNumber, origin });
		return true;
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
				// The room closes a joined socket with `unavailable` when it can't store a request:
				// that one and those sent after it are lost, and are among those unanswered. Said once
				// back in the room, and only when one was the user's: the app's own need no word, as
				// it follows the room. An unanswered request may also have been processed (one that
				// changed nothing, with no later one answered), which the notice then says wrongly.
				this.#userChangeLost ||=
					event.code === 'unavailable' &&
					this.#unanswered.some((request) => request.origin === 'user');
				this.#announce(m.together_notice_reconnecting());
				return;
			case 'ended':
				this.#status = 'ended';
				this.#end = event.end;
				this.#stopSampling();
				clearTimeout(this.#statusTimer);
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
			case 'state':
				this.#answered(message.revised);
				this.#noticeChange(message.revised);
				this.playback.receive(message.revised, false);
				return;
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
		const wait = this.#statusSentAt + STATUS_INTERVAL_MS - Date.now();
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
		this.#statusSentAt = Date.now();
	}

	/** Forgets the requests a state made by this participant answers: its own and every earlier one. */
	#answered(revised: RevisedState): void {
		if (!('changedBy' in revised) || revised.changedBy !== this.#self) return;
		const { requestNumber } = revised;
		this.#unanswered = this.#unanswered.filter((request) => request.requestNumber > requestNumber);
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
