/**
 * The player's interface state (AGENTS.md, Player): what its controls show and what they do,
 * on top of the player state class. It reacts to the player's events (a new video, the position
 * moving, a stream starting, the end): the controls hiding, automatic skipping, the next-episode
 * card, the subtitles picked automatically, the seek thumbnails, the provider notice, the Media
 * Session, and the live region's announcements. Every command goes through the player state
 * class. Created by the player's view (loaded on demand) for as long as the player shows.
 * @module
 */

import { tick, untrack } from 'svelte';
import { SvelteSet } from 'svelte/reactivity';
import type { Episode } from '#lib/catalog/season.ts';
import { m } from '#lib/i18n/messages/messages.js';
import { formatLanguage } from '#lib/i18n/format.ts';
import type { SettingsState } from '#lib/library/settings-state.svelte.ts';
import { fetchThroughStreamProxy } from '#lib/platform/stream-proxy.ts';
import { seconds, type Seconds } from '#lib/seconds.ts';
import { isPreferredProvider } from '#lib/streams/stream-choice.ts';
import type { StreamsError } from '#lib/streams/streams-error.ts';
import { fetchSeekThumbnails, type SeekThumbnails } from '#lib/streams/thumbnails.ts';
import { ADJUST_END_EVENT } from '#lib/input/focused-control.ts';
import type { InputAction } from '#lib/input/actions.ts';
import { playerShortcut, type PlayerShortcut } from '#lib/input/player-shortcuts.ts';
import { moveFocus } from '#lib/input/spatial-navigation.ts';
import { ControlsVisibility } from './controls-visibility.svelte.ts';
import { NO_TAPS, registerTap, tapZone, type TapState } from './double-tap-seek.ts';
import { connectMediaSession, updateMediaSessionPosition } from './media-session.ts';
import { NextEpisodeCard } from './next-episode-card.svelte.ts';
import type { NowPlaying } from './now-playing.svelte.ts';
import { fasterSpeed, slowerSpeed } from './playback-speed.ts';
import type { PlayerEvent, PlayerState } from './player-state.svelte.ts';
import { providerLabel } from './provider-labels.ts';
import { activeSkip, skipKey, skipsAutomatically, type ActiveSkip } from './skip-segments.ts';
import {
	automaticSubtitleLanguage,
	preferredSubtitleLanguage
} from './subtitles/automatic-subtitles.ts';
import { SubtitleTrack } from './subtitles/subtitle-track.svelte.ts';
import { nextTimeDisplayMode, timeDisplay, type TimeDisplay } from './time-display.ts';
import type { WatchItem } from './watch-item.ts';

/** How long the provider notice stays. */
const NOTICE_DURATION_MS = 6000;

/** How long the feedback of seeking taps stays after the last tap. */
const TAP_FEEDBACK_DURATION_MS = 800;

/** How long after the last volume change it is saved, so dragging the slider writes once. */
const VOLUME_SAVE_DELAY_MS = 500;

/** The panels of the player, one open at a time. */
export type PlayerPanel = 'subtitles' | 'settings' | 'episodes' | 'room';

/** A short notice over the picture: another provider took over. */
export interface PlayerNotice {
	readonly provider: string;
}

/** What the last run of seeking taps did, shown over the side that was tapped. */
export interface TapFeedback {
	readonly total: Seconds;
	/** Changes with each tap, so the feedback shows again. */
	readonly id: number;
}

/** A message for the live region; `id` changes with each, so a repeated text is read again. */
export interface Announcement {
	readonly text: string;
	readonly id: number;
}

/** The message that says why nothing plays. */
export function streamsErrorMessage(error: StreamsError): string {
	switch (error.kind) {
		case 'notAired':
			return m.player_error_not_aired();
		case 'notFound':
			return m.player_error_not_found();
		case 'unsupported':
			return m.player_error_unsupported();
		case 'playbackFailed':
			return m.player_error_playback_failed();
		case 'unavailable':
		case 'upstream':
		case 'invalidResponse':
			return m.player_error_unavailable();
		case 'network':
		case 'timeout':
		case 'aborted':
			return m.player_error_network();
		default: {
			const unhandled: never = error.kind;
			return unhandled;
		}
	}
}

/** Whether `target` is an element where keys type text. */
function isEditable(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) return false;
	return (
		target.isContentEditable ||
		target instanceof HTMLInputElement ||
		target instanceof HTMLTextAreaElement ||
		target instanceof HTMLSelectElement
	);
}

/**
 * Whether `action` acts as from the picture: the focus is on it (see {@link isPlayerFocus}), or,
 * for left and right, on the skip button while it holds the focus it took as it showed, so the arrows keep seeking
 * through the part it skips (`select` still presses the button).
 */
function fromPicture(action: InputAction, target: Element | null): boolean {
	if (isPlayerFocus(target)) return true;
	if (action !== 'left' && action !== 'right') return false;
	return skipTookFocus(target);
}

/**
 * Whether `target` is the skip button holding the focus it took as it showed (`SkipButton`), not
 * one the user moved to: that one is a control like any other.
 */
function skipTookFocus(target: EventTarget | null): boolean {
	return (
		target instanceof Element && target.closest('[data-skip-button][data-focus-taken]') !== null
	);
}

/** Whether `target` is the seek bar (not while it is adjusted, whose arrows are its own). */
function isOnSeekBar(target: Element | null): boolean {
	return target !== null && target.closest('[data-player-seek-bar]:not([data-adjusting])') !== null;
}

/**
 * Whether `target` is among the buttons of the controls' bar below the picture: the row under the
 * seek bar, whose down leads to the picture (the seek bar's leads to play).
 */
function isInBottomBar(target: Element | null): boolean {
	return (
		target !== null &&
		target.closest('[data-player-bottom-bar]') !== null &&
		target.closest('[data-player-seek-bar]') === null
	);
}

/**
 * Whether the arrows, Enter and Space reach the player from `target`: nothing focused, the page,
 * or the picture itself. On a control, the arrows move focus (or a slider), and Enter and Space
 * press it.
 */
function isPlayerFocus(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) return true;
	return (
		target === document.body ||
		target.id === 'content' ||
		target.hasAttribute('data-player-surface')
	);
}

/** The player's interface state. */
export class PlayerScreen {
	readonly player: PlayerState;
	readonly nowPlaying: NowPlaying;
	readonly settings: SettingsState;
	readonly controls: ControlsVisibility;
	readonly subtitles = new SubtitleTrack();
	readonly nextCard: NextEpisodeCard;

	/** The panel open, which keeps the controls showing. */
	panel = $state<PlayerPanel | undefined>();
	/** A seek preview under way on the seek bar, which keeps the controls showing. */
	previewing = $state(false);

	#host: HTMLElement | undefined;
	#thumbnails = $state.raw<SeekThumbnails | undefined>();
	#thumbnailsController: AbortController | undefined;
	#notice = $state.raw<PlayerNotice | undefined>();
	#noticeTimer: ReturnType<typeof setTimeout> | undefined;
	#announcement = $state.raw<Announcement>({ text: '', id: 0 });
	#tapFeedback = $state.raw<TapFeedback | undefined>();
	#tapFeedbackTimer: ReturnType<typeof setTimeout> | undefined;
	/** Whether the video was an anime when its subtitles were last picked automatically. */
	#pickedForAnime: boolean | undefined;
	#taps: TapState = NO_TAPS;
	#now = $state(Date.now());
	#volumeTimer: ReturnType<typeof setTimeout> | undefined;
	/** The parts skipped automatically in this video. */
	readonly #skipped = new SvelteSet<string>();
	#disconnectMediaSession: () => void = () => undefined;

	readonly #inRoom: () => boolean;

	/** `inRoom` says whether the user is in a watch-together room: nothing skips or counts down. */
	constructor(
		player: PlayerState,
		nowPlaying: NowPlaying,
		settings: SettingsState,
		inRoom: () => boolean
	) {
		this.player = player;
		this.nowPlaying = nowPlaying;
		this.settings = settings;
		this.#inRoom = inRoom;
		this.controls = new ControlsVisibility(
			() =>
				this.player.paused ||
				this.player.status !== 'playing' ||
				this.panel !== undefined ||
				this.previewing
		);
		this.nextCard = new NextEpisodeCard(() => {
			this.playNextEpisode();
		});
	}

	/** The movie or episode open. */
	get item(): WatchItem | undefined {
		return this.nowPlaying.item;
	}
	/** The thumbnails of the stream playing, when its provider has them. */
	get thumbnails(): SeekThumbnails | undefined {
		return this.#thumbnails;
	}
	get notice(): PlayerNotice | undefined {
		return this.#notice;
	}
	get announcement(): Announcement {
		return this.#announcement;
	}
	get tapFeedback(): TapFeedback | undefined {
		return this.#tapFeedback;
	}
	/** The part playing now that can be skipped. */
	get activeSkip(): ActiveSkip | undefined {
		return activeSkip(this.player.skipSegments, this.player.position, this.player.duration);
	}
	get seekStep(): Seconds {
		return seconds(this.settings.player.seekStep);
	}
	/** What the time display shows, `undefined` until the duration is known. */
	get timeDisplay(): TimeDisplay | undefined {
		const duration = this.player.duration;
		if (duration === undefined) return undefined;
		const outroStart = this.player.skipSegments.outro.at(-1)?.start;
		const mode =
			this.settings.player.timeDisplay === 'endsAtWithoutCredits' && outroStart === undefined
				? 'endsAt'
				: this.settings.player.timeDisplay;
		return timeDisplay(mode, {
			position: this.player.position,
			duration,
			speed: this.player.speed,
			now: this.#now,
			outroStart
		});
	}
	/** The episode's label, such as "S1:E3 · Pilot", or `undefined` for a movie. */
	get episodeLabel(): string | undefined {
		const episode = this.item?.episode;
		if (episode === undefined) return undefined;
		return m.player_episode_label({
			season: String(episode.seasonNumber),
			episode: String(episode.episodeNumber),
			name: episode.name
		});
	}

	/**
	 * Listens to the player and the Media Session while the view shows: the attachment of the
	 * view's root. `host` holds the picture and the controls.
	 */
	attach = (host: HTMLElement): (() => void) =>
		// Nothing read here may run the attachment again: tearing it down stops the view.
		untrack(() => this.#attach(host));

	#attach(host: HTMLElement): () => void {
		this.#host = host;
		const stopListening = this.player.onEvent((event) => {
			this.#onPlayerEvent(event);
		});
		this.#connectMediaSession();
		if (this.player.stream !== undefined) this.#loadThumbnails();
		// Ending a control's adjusting is input like any key: the controls stay to show the result.
		const onAdjustEnd = (): void => {
			this.input();
		};
		host.addEventListener(ADJUST_END_EVENT, onAdjustEnd);
		return () => {
			host.removeEventListener(ADJUST_END_EVENT, onAdjustEnd);
			this.#host = undefined;
			stopListening();
			this.#disconnectMediaSession();
			this.controls.dispose();
			this.subtitles.dispose();
			this.nextCard.dispose();
			this.#thumbnailsController?.abort();
			clearTimeout(this.#noticeTimer);
			clearTimeout(this.#volumeTimer);
			clearTimeout(this.#tapFeedbackTimer);
		};
	}

	/** Any input: the controls show, and a next-episode countdown stops. */
	input(): void {
		this.controls.show();
		this.nextCard.cancelCountdown();
	}

	/**
	 * A key the actions leave alone, pressed while the player's page shows: the player's own
	 * shortcuts.
	 */
	keyDown(event: KeyboardEvent): void {
		this.input();
		if (event.defaultPrevented || this.panel !== undefined || isEditable(event.target)) return;
		const match = playerShortcut(event);
		if (match === undefined) return;
		// Space plays or pauses from the picture, and from the skip button while it holds the focus
		// it took as it showed (the user never moved there); on any other control, Space presses it.
		if (event.key === ' ' && !isPlayerFocus(event.target) && !skipTookFocus(event.target)) return;
		event.preventDefault();
		if (match.runs) this.run(match.shortcut);
	}

	/**
	 * An action of any input (`#lib/input/actions.ts`), before its default; whether the player
	 * took it. Play and pause and seeking act wherever the player plays (in picture-in-picture
	 * too), without showing the controls. On the player's page, with the focus on the picture (or
	 * nowhere), as on a TV's player: left and right seek and show the controls, so the bar shows
	 * where the seek landed, the focus staying on the picture; up, down and `select` bring the
	 * controls, with the focus on play. On a control, they are the
	 * control's (the volume is a control the arrows reach). Back goes to the previous page.
	 */
	action(action: InputAction): boolean {
		this.nextCard.cancelCountdown();
		switch (action) {
			case 'playPause':
				this.togglePlay();
				return true;
			case 'seekBackward':
				this.player.seekBy(this.seekStep * -1);
				return true;
			case 'seekForward':
				this.player.seekBy(this.seekStep);
				return true;
			case 'back':
				if (!this.nowPlaying.onPlayerPage) return false;
				// On a control, Back first leaves the controls for the picture; the next one goes on.
				if (this.#onControl()) {
					this.toPicture();
					return true;
				}
				// The document's fullscreen (where the platform has one) takes Back first: Escape
				// leaves it natively, the Back key and actions here.
				if (this.nowPlaying.fullscreen) {
					this.nowPlaying.toggleFullscreen();
					return true;
				}
				return false;
			case 'menu':
				return false;
			case 'left':
			case 'right':
			case 'up':
			case 'down':
			case 'select':
				if (!this.nowPlaying.onPlayerPage) return false;
				// Down from the buttons below the seek bar leaves the controls for the picture itself, and so
				// does up from its seek bar, the controls still showing.
				if (
					action === 'down' &&
					this.panel === undefined &&
					isInBottomBar(document.activeElement)
				) {
					this.toPicture();
					return true;
				}
				if (action === 'up' && this.panel === undefined && isOnSeekBar(document.activeElement)) {
					this.focusPicture();
					this.controls.show();
					return true;
				}
				// Down from the seek bar goes to play, at the start of the row below, whatever lies
				// nearest under the bar's middle.
				if (action === 'down' && this.panel === undefined && isOnSeekBar(document.activeElement)) {
					const play = this.#host?.querySelector('[data-player-play]');
					if (play instanceof HTMLElement) moveFocus(play);
					return true;
				}
				if (this.panel !== undefined || !fromPicture(action, document.activeElement)) {
					this.controls.show();
					return false;
				}
				this.#onPicture(action);
				return true;
			default: {
				const unhandled: never = action;
				throw new Error(`Unhandled input action: ${String(unhandled)}`);
			}
		}
	}

	/** Shows the controls, then focuses the control the first of `selectors` finds. */
	#showControlsAndFocus(...selectors: readonly string[]): void {
		this.controls.show();
		// Once the controls show (they can't take the focus while hidden).
		void tick().then(() => {
			const control = selectors
				.map((selector) => this.#host?.querySelector(selector))
				.find((found) => found instanceof HTMLElement);
			if (control instanceof HTMLElement) moveFocus(control);
		});
	}

	/** A direction or `select` from the picture. */
	#onPicture(action: 'left' | 'right' | 'up' | 'down' | 'select'): void {
		switch (action) {
			case 'left':
				this.player.seekBy(this.seekStep * -1);
				// The bar shows where the seek landed; the focus stays on the picture, so the next
				// arrow seeks again.
				this.controls.show();
				return;
			case 'right':
				this.player.seekBy(this.seekStep);
				this.controls.show();
				return;
			case 'up':
				// Up reaches the bar above the picture: Start over when it shows, else the way back.
				this.#showControlsAndFocus('[data-player-start-over]', '[data-player-back]');
				return;
			case 'down':
			case 'select':
				this.#showControlsAndFocus('[data-player-play]');
				return;
			default: {
				const unhandled: never = action;
				throw new Error(`Unhandled action: ${String(unhandled)}`);
			}
		}
	}

	/** The focus goes to the picture, and the controls hide: nothing of them is selected. */
	toPicture(): void {
		this.focusPicture();
		this.controls.hide();
	}

	/** Whether one of the player's controls has the focus (not the picture, nor a panel's). */
	#onControl(): boolean {
		const active = document.activeElement;
		return (
			this.panel === undefined &&
			!isPlayerFocus(active) &&
			active !== null &&
			this.#host?.contains(active) === true
		);
	}

	/** Whether the focus is on the picture (or nowhere): no control of the player has it. */
	focusOnPicture(): boolean {
		return isPlayerFocus(document.activeElement);
	}

	/**
	 * Focuses the picture: the controls are hiding, and focus on one of them would be lost once
	 * they are inert. The keys then reach the player from the picture.
	 */
	focusPicture(): void {
		const surface = this.#host?.querySelector('[data-player-surface]');
		if (surface instanceof HTMLElement) surface.focus({ preventScroll: true });
	}

	/** Does what `shortcut` asks. */
	run(shortcut: PlayerShortcut): void {
		switch (shortcut) {
			case 'togglePlay':
				this.togglePlay();
				return;
			case 'fullscreen':
				this.nowPlaying.toggleFullscreen();
				return;
			case 'mute':
				this.toggleMute();
				return;
			case 'subtitles':
				this.subtitles.toggle(this.player.subtitles, this.preferredSubtitleLanguage);
				return;
			case 'nextEpisode':
				this.playNextEpisode();
				return;
			case 'pictureInPicture':
				this.player.togglePictureInPicture();
				return;
			case 'slower':
				this.player.setSpeed(slowerSpeed(this.player.speed));
				return;
			case 'faster':
				this.player.setSpeed(fasterSpeed(this.player.speed));
				return;
			default: {
				const unhandled: never = shortcut;
				throw new Error(`Unhandled player shortcut: ${String(unhandled)}`);
			}
		}
	}

	togglePlay(): void {
		this.player.togglePlay();
	}

	/** Sets the volume (kept between 0 and 1), unmuting, and remembers it. */
	setVolume(volume: number): void {
		this.player.setVolume(volume);
		this.#rememberVolume();
	}

	toggleMute(): void {
		this.player.setMuted(!this.player.muted);
		this.#rememberVolume();
	}

	/** Pressing the time: the next mode, remembered. */
	cycleTimeDisplay(): void {
		const hasOutro = this.player.skipSegments.outro.length > 0;
		const mode = nextTimeDisplayMode(this.settings.player.timeDisplay, hasOutro);
		this.settings.update({ timeDisplay: mode });
	}

	/** Skips the part playing: the credits lead to the next episode, when there is one. */
	skip(skip: ActiveSkip): void {
		if (skip.kind === 'outro' && this.item?.next !== undefined) {
			this.playNextEpisode();
			return;
		}
		this.player.seek(skip.end);
	}

	/**
	 * The user's watch-together room went away (left from its panel, or ended): its panel closes
	 * with it, and the focus it held goes to the button that starts a room in its place.
	 */
	roomGone(): void {
		if (this.panel !== 'room') return;
		this.panel = undefined;
		const host = this.#host;
		if (host === undefined) return;
		// Once the button has replaced the panel's trigger.
		void tick().then(() => {
			const start = host.querySelector('[data-player-room] button');
			if (start instanceof HTMLElement) start.focus({ preventScroll: true });
		});
	}

	/** Plays the next episode in place of this one (see `NowPlaying.playEpisode`). */
	playNextEpisode(): void {
		const next = this.item?.next;
		if (next !== undefined) this.nowPlaying.playEpisode(next);
	}

	/** Plays `episode`, chosen in the episode list, in place of this one. */
	playEpisode(episode: Episode): void {
		this.panel = undefined;
		this.nowPlaying.playEpisode(episode);
	}

	/**
	 * A tap on the picture of a touch screen, `x` pixels from the left of a picture `width`
	 * pixels wide: it shows or hides the controls, or seeks after a double tap on a side.
	 */
	tap(x: number, width: number, at: number): void {
		const result = registerTap(this.#taps, { zone: tapZone(x, width), at }, this.seekStep);
		this.#taps = result.state;
		const action = result.action;
		if (action.kind === 'toggleControls') {
			this.nextCard.cancelCountdown();
			this.controls.toggle();
			return;
		}
		this.player.seekBy(action.by);
		this.#tapFeedback = { total: action.total, id: (this.#tapFeedback?.id ?? 0) + 1 };
		clearTimeout(this.#tapFeedbackTimer);
		this.#tapFeedbackTimer = setTimeout(() => {
			this.#tapFeedback = undefined;
		}, TAP_FEEDBACK_DURATION_MS);
	}

	#onPlayerEvent(event: PlayerEvent): void {
		switch (event.type) {
			case 'opened':
				this.subtitles.reset();
				this.nextCard.reset();
				this.#skipped.clear();
				this.#thumbnailsController?.abort();
				this.#thumbnails = undefined;
				this.#setNotice(undefined);
				this.#connectMediaSession();
				this.controls.show();
				return;
			case 'streamStarted':
				if (event.reason === 'fallback') {
					const provider = providerLabel(event.provider, this.player.providers);
					this.#setNotice({ provider });
					this.#announce(m.player_notice_fallback({ provider }));
				}
				this.#loadThumbnails();
				this.#autoPickSubtitles();
				return;
			case 'subtitlesListed':
				this.#autoPickSubtitles();
				return;
			case 'timeUpdated':
				this.#onTimeUpdated(event.position);
				return;
			case 'ended':
				this.nextCard.ended();
				return;
			case 'failed':
				this.#announce(streamsErrorMessage(event.error));
				return;
			case 'pausedBySystem':
				this.controls.show();
				return;
			case 'playing':
			case 'paused':
			case 'closing':
			case 'leftPictureInPicture':
			case 'waitingChanged':
			case 'providersChanged':
				// Vega may answer after the stream started (its last lookups failed): the video
				// turns out to be an anime, whose subtitles follow their own setting.
				if (this.player.stream !== undefined && this.#anime !== this.#pickedForAnime) {
					this.#autoPickSubtitles();
				}
				return;
			default: {
				const unhandled: never = event;
				throw new Error(`Unhandled player event: ${String(unhandled)}`);
			}
		}
	}

	#onTimeUpdated(position: Seconds): void {
		this.#now = Date.now();
		const { player, settings } = this;
		const skip = this.activeSkip;
		const inRoom = this.#inRoom();
		const rules = { skipIntros: settings.player.skipIntros, inRoom, skipped: this.#skipped };
		if (skip !== undefined && skipsAutomatically(skip, rules)) {
			this.#skipped.add(skipKey(skip));
			player.seek(skip.end);
			this.#announce(skip.kind === 'recap' ? m.player_skipped_recap() : m.player_skipped_intro());
			return;
		}
		this.nextCard.update(
			{ position, duration: player.duration, outro: player.skipSegments.outro },
			this.item?.next !== undefined,
			{
				skipOutros: settings.player.skipOutros,
				autoplay: settings.player.autoplayNextEpisode,
				inRoom
			}
		);
		if (this.nextCard.counting) this.#announceCountdown();
		updateMediaSessionPosition(position, player.duration, player.speed, player.paused);
	}

	#announceCountdown(): void {
		const { state } = this.nextCard;
		const next = this.item?.next;
		if (state.kind !== 'shown' || state.secondsLeft === undefined || next === undefined) return;
		const text = m.player_next_announcement({ name: next.name });
		if (this.#announcement.text !== text) this.#announce(text);
	}

	/** The subtitle language the settings prefer for the video: an anime's own, or the other. */
	get preferredSubtitleLanguage(): string | undefined {
		return preferredSubtitleLanguage(this.settings.subtitles, this.#anime);
	}

	/** Whether the video is an anime: Vega (the anime provider) has a stream of it here. */
	get #anime(): boolean {
		return this.player.providers.some(
			(provider) => provider.status === 'playable' && isPreferredProvider(provider)
		);
	}

	#autoPickSubtitles(): void {
		this.#pickedForAnime = this.#anime;
		const language = automaticSubtitleLanguage(
			this.settings.subtitles,
			this.#pickedForAnime,
			this.player.stream,
			this.settings.player.audioLanguage
		);
		this.subtitles.autoPick(this.player.subtitles, language);
	}

	#loadThumbnails(): void {
		this.#thumbnailsController?.abort();
		this.#thumbnails = undefined;
		const stream = this.player.stream;
		if (stream?.thumbnails !== undefined) {
			this.#thumbnails = stream.thumbnails;
			return;
		}
		const indexUrl = stream?.thumbnailsUrl;
		if (stream === undefined || indexUrl === undefined) return;
		const controller = new AbortController();
		this.#thumbnailsController = controller;
		void fetchSeekThumbnails(
			indexUrl,
			stream.headerSet,
			fetchThroughStreamProxy,
			controller.signal
		).then((result) => {
			// Without thumbnails, the seek preview shows the time alone.
			if (!controller.signal.aborted && result.ok) this.#thumbnails = result.value;
		});
	}

	/**
	 * Shows the item open to the system's media controls, replacing the one before, and names the
	 * picture-in-picture window's buttons where the shell draws them (Android, whose WebView has
	 * no Media Session of the system's), its next-episode button doing what the player's does.
	 */
	#connectMediaSession(): void {
		this.#disconnectMediaSession();
		const item = this.item;
		const seekStep = String(this.seekStep);
		this.player.setPictureInPictureControls({
			seekStep: this.seekStep,
			labels: {
				play: m.player_play(),
				pause: m.player_pause(),
				seekBackward: m.player_seek_backward({ seconds: seekStep }),
				seekForward: m.player_seek_forward({ seconds: seekStep })
			},
			nextEpisode:
				item?.next === undefined
					? undefined
					: {
							label: m.player_next_episode(),
							play: () => {
								this.playNextEpisode();
							}
						}
		});
		if (item === undefined) {
			this.#disconnectMediaSession = () => undefined;
			return;
		}
		this.#disconnectMediaSession = connectMediaSession(item, this.episodeLabel, this.seekStep, {
			play: () => {
				this.player.play();
			},
			pause: () => {
				this.player.pause();
			},
			seekBy: (delta) => {
				this.player.seekBy(delta);
			},
			seekTo: (position) => {
				this.player.seek(position);
			},
			nextEpisode:
				item.next === undefined
					? undefined
					: () => {
							this.playNextEpisode();
						}
		});
	}

	#rememberVolume(): void {
		clearTimeout(this.#volumeTimer);
		this.#volumeTimer = setTimeout(() => {
			this.settings.rememberVolume(this.player.volume, this.player.muted);
		}, VOLUME_SAVE_DELAY_MS);
	}

	#setNotice(notice: PlayerNotice | undefined): void {
		clearTimeout(this.#noticeTimer);
		this.#notice = notice;
		if (notice === undefined) return;
		this.#noticeTimer = setTimeout(() => {
			this.#notice = undefined;
		}, NOTICE_DURATION_MS);
	}

	#announce(text: string): void {
		this.#announcement = { text, id: this.#announcement.id + 1 };
	}
}

/** The name of a subtitle file's language. */
export function subtitleLanguageName(language: string): string {
	return formatLanguage(language);
}
