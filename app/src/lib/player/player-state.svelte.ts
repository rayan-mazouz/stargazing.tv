/**
 * The player state class: the one interface everything that drives the player goes through (the
 * controls, keys, the Media Session, solo playback and, later, watch together). It owns the
 * `<video>` element (which lives in the root layout, so picture-in-picture outlives the player's
 * page) and the playback engine; nothing else touches either.
 *
 * It exposes the playback state (position, duration, paused, buffering, ended, speed, volume, the
 * qualities and audio tracks, the providers and the stream playing, skip times and subtitle
 * files), commands (`open`, `play`, `pause`, `seek`, …, `close`) and events. In a watch-together
 * room, the commands that change playback for everyone (play, pause, seek, speed, provider) go to
 * the room instead (`routeCommands`), which applies the room's states through the `apply…`
 * methods: changes the room makes are never mistaken for the user's. Opening a movie or
 * episode looks its streams up (with the skip times and the subtitle list alongside), starts the
 * best stream as soon as the early-start rule allows, and moves to the next provider when one
 * fails to play. While a source is replaced (another provider, or the media source rebuilt after
 * a media error), the position stays where playback is headed: the element's reload to 0 is no
 * move. A pause the player didn't command (`pausedBySystem`) is told apart from the user's.
 * It drives the shell's picture-in-picture window (`#lib/platform/picture-in-picture.ts`): tells
 * it whether the video plays (Android enters it as the user leaves the app only then), pauses the
 * video as the system would when the app stops in it (Android: the window closed), and takes the
 * window's buttons as the user's commands. Closing releases everything: the lookup, the engine and
 * its media source, the wake lock.
 * @module
 */

import { createContext } from 'svelte';
import type {
	PictureInPictureControl,
	PictureInPictureControls,
	PictureInPictureEvent,
	PictureInPictureWindow
} from '#lib/platform/picture-in-picture.ts';
import type { EpisodePlace } from '#lib/catalog/episode-place.ts';
import { finiteSeconds, seconds, type Seconds } from '#lib/seconds.ts';
import type { PlayableStream, PlayableVariant } from '#lib/streams/playable-stream.ts';
import {
	audioVersions,
	shownProvider,
	versionToPlay,
	type PlayableProvider
} from '#lib/streams/provider-versions.ts';
import {
	DEFAULT_AUDIO_LANGUAGE,
	STREAM_AUDIO_LANGUAGES,
	type StreamAudio
} from '#lib/streams/stream-audio.ts';
import {
	NO_SKIP_SEGMENTS,
	playingSkipSegments,
	type SkipSegments
} from '#lib/streams/skip-times.ts';
import type { ProviderState } from '#lib/streams/stream-lookup.ts';
import { sameTitle, type StreamMedia, type TitleNames } from '#lib/streams/stream-media.ts';
import type { StreamsError } from '#lib/streams/streams-error.ts';
import {
	subtitleSources,
	type ListedSubtitle,
	type SubtitleSource
} from '#lib/streams/subtitle-sources.ts';
import { PauseTracker } from './pause-tracker.ts';
import type { AudioTrack, EngineEvent } from './playback-engine.ts';
import { NORMAL_SPEED, type PlaybackSpeed } from './playback-speed.ts';
import type { PlayerServices, PlayerVideo } from './player-services.ts';
import { createPlayerSession, EventListeners, type PlayerSession } from './player-session.ts';
import { clampPosition } from './seeking.ts';

/**
 * Where the player stands: nothing open (`idle`), looking for a stream (`loading`), a stream
 * attached (`playing`, whether paused, buffering or ended), or nothing to play (`failed`, with
 * `error`).
 */
export type PlayerStatus = 'idle' | 'loading' | 'playing' | 'failed';

/** What to play. */
export interface OpenOptions {
	readonly media: StreamMedia;
	/** Its runtime on TMDB, which tells a placeholder from short content. */
	readonly runtime: Seconds | undefined;
	/** For an episode, its place among the series' numbered seasons (see `StreamHints`). */
	readonly episodePlace?: EpisodePlace | undefined;
	/** Its title's names, year and countries (see `StreamHints`). */
	readonly titleNames?: TitleNames | undefined;
	/** Where to start (see `resumePosition`). */
	readonly startPosition: Seconds;
	/** Starts paused (a room that is paused, or a participant paused out of sync with it). */
	readonly paused?: boolean;
}

/**
 * Where the commands that change playback for everyone go while a room controls playback: the
 * user's own, from any input (controls, keys, the Media Session).
 */
export interface CommandRoute {
	play(): void;
	pause(): void;
	/** `position` is kept within the video already. */
	seek(position: Seconds): void;
	setSpeed(speed: PlaybackSpeed): void;
	switchProvider(name: string): void;
}

/** Why a stream started: the first of a video, the next after one failed, or the user's pick. */
export type StreamStartReason = 'first' | 'fallback' | 'chosen';

/** The audio settings a video opens with: "Anime audio" and "Audio language". */
export interface SavedAudio {
	readonly anime: StreamAudio;
	readonly language: string;
}

/** What happens in the player, for those who react to it. */
export type PlayerEvent =
	/** A movie or episode opened: what showed for the one before no longer applies. */
	| { readonly type: 'opened'; readonly media: StreamMedia }
	/** The position moved, as playback goes or after a seek. */
	| { readonly type: 'timeUpdated'; readonly position: Seconds }
	/** The video really plays: its frames move, at the start or after it waited for data. */
	| { readonly type: 'playing' }
	/** The subtitle service's list arrived (the provider's captions come with the stream). */
	| { readonly type: 'subtitlesListed' }
	/** The video paused, whoever paused it. */
	| { readonly type: 'paused' }
	/** The system paused the video (see `pausedBySystem`). */
	| { readonly type: 'pausedBySystem' }
	/** The video played to its end. */
	| { readonly type: 'ended' }
	/** The movie or episode open is closing: the state still shows where it stood. */
	| { readonly type: 'closing'; readonly media: StreamMedia }
	/** A provider's stream started; after a `fallback`, sync with a room may be off. */
	| {
			readonly type: 'streamStarted';
			readonly provider: string;
			readonly reason: StreamStartReason;
	  }
	/** Nothing can play; `error` says why. */
	| { readonly type: 'failed'; readonly error: StreamsError }
	/** The picture-in-picture window closed, or the user asked to go back to the app. */
	| { readonly type: 'leftPictureInPicture' }
	/**
	 * Playback started or stopped waiting for data: the element's `waiting`, until it can play
	 * again (a seek alone doesn't count; see `buffering`, which does).
	 */
	| { readonly type: 'waitingChanged'; readonly waiting: boolean }
	/** A provider answered, or the variants of one were checked (see `providers`). */
	| { readonly type: 'providersChanged' };

/** Loads the app's services, with telescope and hls.js, on first use. */
async function loadPlayerServices(): Promise<PlayerServices> {
	const { createPlayerServices } = await import('./player-services.ts');
	return createPlayerServices();
}

/** The player's state and commands. Create one per app, in the root layout. */
export class PlayerState {
	#status = $state<PlayerStatus>('idle');
	#error = $state.raw<StreamsError | undefined>();
	#media = $state.raw<StreamMedia | undefined>();
	#position = $state(seconds(0));
	#bufferedEnd = $state(seconds(0));
	#duration = $state<Seconds | undefined>();
	#paused = $state(true);
	#buffering = $state(false);
	/** Whether the open movie or episode has shown a frame yet (see {@link pictureShown}). */
	#pictureShown = $state(false);
	#ended = $state(false);
	#pausedBySystem = $state(false);
	#pictureInPicture = $state(false);
	#pictureInPictureWindow = $state.raw<PictureInPictureWindow | undefined>();
	#speed = $state<PlaybackSpeed>(NORMAL_SPEED);
	#volume = $state(1);
	#muted = $state(false);
	#stream = $state.raw<PlayableStream | undefined>();
	readonly #savedAudio: () => SavedAudio;
	/** The audio picked for Vega: the saved one as the video opened, or the one picked since. */
	#audio = $state<StreamAudio>('original');
	/** The "Audio language" setting's language as the video opened, which its lookup is made for. */
	#settingLanguage: string = DEFAULT_AUDIO_LANGUAGE;
	/**
	 * The audio language the user picked in the audio menu, for the title open (its next episodes
	 * keep it; another title forgets it): streams playing it come first, and start on it.
	 */
	#audioLanguage = $state<string | undefined>();
	/**
	 * The provider whose stream played `#audioLanguage` when it was picked: one that declares no
	 * language (Rigel's tracks) is then known to play it, and the next episode's start waits for it.
	 */
	#languageProvider: string | undefined;
	/**
	 * The movie or episode `#audioLanguage` was picked on: opening one of another title forgets it,
	 * however the player got there (a room's switch closes it first).
	 */
	#languageMedia: StreamMedia | undefined;
	/**
	 * The quality picked from another provider's in the quality menu, until that provider's
	 * stream starts (here, or once the room switches to it): it starts on that quality.
	 */
	#wantedQuality: { readonly provider: string; readonly url: string } | undefined;
	#providers = $state.raw<readonly ProviderState[]>([]);
	#qualities = $state.raw<readonly PlayableVariant[]>([]);
	#quality = $state.raw<PlayableVariant | undefined>();
	#audioTracks = $state.raw<readonly AudioTrack[]>([]);
	#audioTrack = $state<number | undefined>();
	#skipSegments = $state.raw<SkipSegments>(NO_SKIP_SEGMENTS);
	#listedSubtitles = $state.raw<readonly ListedSubtitle[]>([]);
	readonly #subtitles = $derived(
		subtitleSources(this.#stream?.captions ?? [], this.#listedSubtitles)
	);

	readonly #loadServices: () => Promise<PlayerServices>;
	#services: Promise<PlayerServices> | undefined;
	#video: PlayerVideo | undefined;
	#session: PlayerSession | undefined;
	readonly #pauses = new PauseTracker();
	/**
	 * Set while the source is replaced, until the new one can play: its pauses are no pauses, and
	 * its positions (the reload's 0, the seek to the start) are no moves.
	 */
	#replacingSource = false;
	#releaseWakeLock: (() => void) | undefined;
	/** Set once the window's connection is asked for, with the element it was asked for. */
	#windowVideo: PlayerVideo | undefined;
	#pictureInPictureControls: PictureInPictureControls | undefined;
	/** Waiting for data (the element's `waiting`), until it can play again. */
	#waiting = false;
	readonly #listeners = new EventListeners<PlayerEvent>();
	#route: CommandRoute | undefined;
	/** The factor the rate is nudged by, around the speed, to catch up with a room (1: none). */
	#nudge = 1;

	/**
	 * `loadServices` replaces the app's services in tests; `savedAudio` reads the audio settings
	 * ("Anime audio" and "Audio language") as each video opens.
	 */
	constructor(
		loadServices: () => Promise<PlayerServices> = loadPlayerServices,
		savedAudio: () => SavedAudio = () => ({ anime: 'original', language: DEFAULT_AUDIO_LANGUAGE })
	) {
		this.#savedAudio = savedAudio;
		this.#loadServices = loadServices;
	}

	get status(): PlayerStatus {
		return this.#status;
	}
	/** Why nothing plays, when `status` is `failed`. */
	get error(): StreamsError | undefined {
		return this.#error;
	}
	/** The movie or episode open. */
	get media(): StreamMedia | undefined {
		return this.#media;
	}
	get position(): Seconds {
		return this.#position;
	}
	/** Where the buffered stretch around the position ends (the position when nothing is). */
	get bufferedEnd(): Seconds {
		return this.#bufferedEnd;
	}
	/** `undefined` until the stream's metadata arrived. */
	get duration(): Seconds | undefined {
		return this.#duration;
	}
	get paused(): boolean {
		return this.#paused;
	}
	/**
	 * Whether the player plays, or is about to: before its first stream starts, `paused` is still
	 * true, though that stream starts playing unless it opened paused (and nothing played it); once
	 * a stream started, the element says, whose `paused` changes as it is played, before the `play`
	 * event that changes `paused` here.
	 */
	get playingOrStarting(): boolean {
		const session = this.#session;
		if (session === undefined) return false;
		if (session.engine === undefined) return !(session.startPaused && this.#paused);
		return this.#video !== undefined && !this.#video.paused;
	}
	/**
	 * Whether the open movie or episode has shown its first frame: until then, the player's page
	 * shows that it loads rather than a black picture. A provider taking over before any frame
	 * keeps it false; a quality switch, after one, keeps it true.
	 */
	get pictureShown(): boolean {
		return this.#pictureShown;
	}
	/** Waiting for data: show that it loads. */
	get buffering(): boolean {
		return this.#buffering;
	}
	get ended(): boolean {
		return this.#ended;
	}
	/**
	 * Paused by the system, not by a command (Android taking the audio focus, headphones unplugged,
	 * the picture-in-picture window closed), until the next play.
	 */
	get pausedBySystem(): boolean {
		return this.#pausedBySystem;
	}
	/** Whether the video plays in the system's picture-in-picture window. */
	get pictureInPicture(): boolean {
		return this.#pictureInPicture;
	}
	/** Whether the shell has a picture-in-picture window (known once the first video opened). */
	get pictureInPictureAvailable(): boolean {
		return this.#pictureInPictureWindow !== undefined;
	}
	/**
	 * Whether the app's whole window is in picture-in-picture (Android's activity), rather than
	 * the video alone: the page then shows the picture alone.
	 */
	get appInPictureInPicture(): boolean {
		return this.#pictureInPicture && this.#pictureInPictureWindow?.holds === 'app';
	}
	get speed(): PlaybackSpeed {
		return this.#speed;
	}
	/** From 0 to 1. */
	get volume(): number {
		return this.#volume;
	}
	get muted(): boolean {
		return this.#muted;
	}
	/** The stream playing (its `provider` names the provider). */
	get stream(): PlayableStream | undefined {
		return this.#stream;
	}
	/** Every provider asked, with its state (the provider menu shows Vega's versions as one). */
	get providers(): readonly ProviderState[] {
		return this.#providers;
	}
	/** The audio the user picked for Vega: its version in it plays first. */
	get audio(): StreamAudio {
		return this.#audio;
	}
	/** The versions of the provider playing that play here, when several: the audio menu. */
	get audioVersions(): readonly PlayableProvider[] {
		const playing = this.#stream?.provider;
		return playing === undefined ? [] : audioVersions(this.#providers, playing);
	}
	/** The qualities the playing stream offers here, best first: the quality menu. */
	get qualities(): readonly PlayableVariant[] {
		return this.#qualities;
	}
	get quality(): PlayableVariant | undefined {
		return this.#quality;
	}
	get audioTracks(): readonly AudioTrack[] {
		return this.#audioTracks;
	}
	get audioTrack(): number | undefined {
		return this.#audioTrack;
	}
	/**
	 * The intro, recap and outro, once known (empty lists until then, or when unknown): TheIntroDB's,
	 * or when it has none, those the playing stream's provider gives for its cut.
	 */
	get skipSegments(): SkipSegments {
		return playingSkipSegments(this.#skipSegments, this.#stream);
	}
	/** The subtitle files offered: the provider's captions first, then the service's. */
	get subtitles(): readonly SubtitleSource[] {
		return this.#subtitles;
	}

	/**
	 * Sends the commands that change playback for everyone to `route` from now on (a room's);
	 * returns the function that stops, after which they act on the player again.
	 */
	routeCommands(route: CommandRoute): () => void {
		this.#route = route;
		return () => {
			if (this.#route !== route) return;
			this.#route = undefined;
			this.nudge(1);
		};
	}

	/** Calls `listener` with each event. Returns the function that stops. */
	onEvent(listener: (event: PlayerEvent) => void): () => void {
		return this.#listeners.add(listener);
	}

	/**
	 * Gives the player its `<video>` element: a Svelte attachment for the root layout's element.
	 * Detaching it closes the player.
	 */
	attach(video: PlayerVideo): () => void {
		this.#video = video;
		video.volume = this.#volume;
		video.muted = this.#muted;
		const handlers: Readonly<Record<string, () => void>> = {
			timeupdate: () => {
				if (this.#replacingSource || this.#session?.engine === undefined) return;
				this.#position = finiteSeconds(video.currentTime) ?? seconds(0);
				this.#bufferedEnd = bufferedEndAt(video.buffered, this.#position);
				this.#emit({ type: 'timeUpdated', position: this.#position });
			},
			progress: () => {
				this.#bufferedEnd = bufferedEndAt(video.buffered, this.#position);
			},
			durationchange: () => {
				// A live stream's `Infinity` has no duration to show.
				this.#duration = finiteSeconds(video.duration);
			},
			play: () => {
				this.#paused = false;
				this.#ended = false;
				this.#pausedBySystem = false;
				if (this.#session !== undefined) this.#session.pausedBySystem = false;
				this.#updateWindow();
			},
			pause: () => {
				this.#onPause(video);
			},
			loadeddata: () => {
				if (this.#session !== undefined) this.#pictureShown = true;
			},
			playing: () => {
				if (this.#session !== undefined) this.#pictureShown = true;
				this.#buffering = false;
				this.#setWaiting(false);
				this.#replacingSource = false;
				this.#holdWakeLock();
				if (this.#session?.engine !== undefined) this.#emit({ type: 'playing' });
			},
			waiting: () => {
				this.#buffering = true;
				this.#setWaiting(true);
			},
			seeking: () => {
				this.#buffering = true;
			},
			seeked: () => {
				this.#buffering = false;
				this.#setWaiting(false);
			},
			canplay: () => {
				this.#buffering = false;
				this.#setWaiting(false);
				this.#replacingSource = false;
			},
			ended: () => {
				this.#ended = true;
				this.#paused = true;
				this.#releaseWakeLockNow();
				if (this.#session !== undefined) this.#emit({ type: 'ended' });
			},
			volumechange: () => {
				this.#volume = video.volume;
				this.#muted = video.muted;
			}
		};
		for (const [type, handler] of Object.entries(handlers)) video.addEventListener(type, handler);
		this.#session?.waiting?.();
		return () => {
			for (const [type, handler] of Object.entries(handlers)) {
				video.removeEventListener(type, handler);
			}
			this.close();
			this.#pictureInPictureWindow?.disconnect();
			this.#pictureInPictureWindow = undefined;
			this.#pictureInPicture = false;
			this.#windowVideo = undefined;
			this.#video = undefined;
		};
	}

	/**
	 * Opens `options.media`, closing whatever was open: looks its streams up and plays the best
	 * one from `options.startPosition`, at normal speed, without a nudge.
	 */
	open(options: OpenOptions): void {
		this.close();
		if (this.#languageMedia !== undefined && !sameTitle(this.#languageMedia, options.media)) {
			this.#audioLanguage = undefined;
			this.#languageProvider = undefined;
			this.#languageMedia = undefined;
		}
		this.#wantedQuality = undefined;
		const session = createPlayerSession(
			options.media,
			{
				runtime: options.runtime,
				episodePlace: options.episodePlace,
				title: options.titleNames
			},
			options.paused ?? false
		);
		this.#session = session;
		this.#status = 'loading';
		const saved = this.#savedAudio();
		this.#audio = saved.anime;
		this.#settingLanguage = saved.language;
		this.#media = options.media;
		this.#position = options.startPosition;
		this.#speed = NORMAL_SPEED;
		this.#nudge = 1;
		this.#updateWindow();
		this.#emit({ type: 'opened', media: options.media });
		void this.#start(session, options.startPosition);
	}

	/** Closes the player: stops the lookup and the engine, releases the media and the wake lock. */
	close(): void {
		const session = this.#session;
		if (session === undefined) return;
		this.#emit({ type: 'closing', media: session.media });
		this.#session = undefined;
		session.controller.abort();
		session.stopListening?.();
		session.engine?.destroy();
		this.#releaseWakeLockNow();
		this.#pauses.reset();
		this.#replacingSource = false;
		this.#status = 'idle';
		this.#error = undefined;
		this.#media = undefined;
		this.#position = seconds(0);
		this.#bufferedEnd = seconds(0);
		this.#duration = undefined;
		this.#paused = true;
		this.#buffering = false;
		this.#pictureShown = false;
		this.#waiting = false;
		this.#nudge = 1;
		this.#ended = false;
		this.#pausedBySystem = false;
		this.#stream = undefined;
		this.#providers = [];
		this.#qualities = [];
		this.#quality = undefined;
		this.#audioTracks = [];
		this.#audioTrack = undefined;
		this.#skipSegments = NO_SKIP_SEGMENTS;
		this.#listedSubtitles = [];
		this.#updateWindow();
	}

	/** Plays, or asks the room to (see `routeCommands`). */
	play(): void {
		if (this.#route === undefined) this.applyPlay();
		else this.#route.play();
	}

	/** Pauses, or asks the room to. */
	pause(): void {
		if (this.#route === undefined) this.applyPause();
		else this.#route.pause();
	}

	/**
	 * Plays (or resumes after a pause the system made), whoever asked. While the next provider is
	 * looked up, the stream it finds plays.
	 */
	applyPlay(): void {
		const video = this.#video;
		if (video === undefined || this.#session === undefined) return;
		this.#session.pausedBySystem = false;
		this.#pausedBySystem = false;
		if (this.#session.engine === undefined) {
			this.#paused = false;
			this.#updateWindow();
			return;
		}
		video.play().catch(() => {
			// Refused (the source changed meanwhile): the video stays paused, as shown.
		});
	}

	/**
	 * Pauses, whoever asked. While the source is replaced (a provider failed and the next is
	 * looked up), the element is already paused, without a `pause` event: the pause is recorded,
	 * and the next stream starts paused.
	 */
	applyPause(): void {
		const video = this.#video;
		if (video === undefined || this.#session === undefined) return;
		if (video.paused) {
			this.#paused = true;
			this.#updateWindow();
			return;
		}
		this.#pauses.expectPause();
		video.pause();
	}

	/** Plays when paused, pauses when playing. */
	togglePlay(): void {
		if (this.#paused) this.play();
		else this.pause();
	}

	/** Moves to `position`, kept within the video, or asks the room to. */
	seek(position: number): void {
		const target = clampPosition(position, this.#duration);
		if (this.#route === undefined) this.applySeek(target);
		else this.#route.seek(target);
	}

	/** Moves to `position`, kept within the video, whoever asked. */
	applySeek(position: number): void {
		const video = this.#video;
		if (video === undefined || this.#session?.engine === undefined) return;
		const target = clampPosition(position, this.#duration);
		video.currentTime = target;
		this.#position = target;
	}

	/** Moves by `delta` seconds (negative: back). */
	seekBy(delta: number): void {
		this.seek(this.#position + delta);
	}

	/** Pops the video out into picture-in-picture, or brings it back. */
	togglePictureInPicture(): void {
		if (this.#session?.services === undefined) return;
		this.#pictureInPictureWindow?.toggle().catch(() => {
			// Refused (no picture yet, or the system's own limits): the video stays where it is.
		});
	}

	/**
	 * Brings the video back from the system's picture-in-picture window, if it is there. A refusal
	 * leaves it where it is.
	 */
	async exitPictureInPicture(): Promise<void> {
		if (!this.#pictureInPicture) return;
		await this.#pictureInPictureWindow?.exit();
	}

	/**
	 * Names the picture-in-picture window's buttons (where the shell draws them), with the seek
	 * step they go by, and what its next-episode button does while there is one.
	 */
	setPictureInPictureControls(controls: PictureInPictureControls): void {
		this.#pictureInPictureControls = controls;
		this.#updateWindow();
	}

	/** Plays at `speed`, for the current video only, or asks the room to. */
	setSpeed(speed: PlaybackSpeed): void {
		if (this.#route === undefined) this.applySpeed(speed);
		else this.#route.setSpeed(speed);
	}

	/** Plays at `speed`, for the current video only, whoever asked. */
	applySpeed(speed: PlaybackSpeed): void {
		this.#speed = speed;
		this.#nudge = 1;
		if (this.#video !== undefined) this.#applySpeed(this.#video);
	}

	/**
	 * Plays `factor` times faster than the speed (below 1: slower), to catch up with a room by
	 * degrees; 1 plays at the speed again. The speed shown stays the room's.
	 */
	nudge(factor: number): void {
		this.#nudge = factor;
		if (this.#video !== undefined) this.#video.playbackRate = this.#speed * factor;
	}

	/** Sets the volume, from 0 to 1. */
	setVolume(volume: number): void {
		if (this.#video === undefined) return;
		this.#video.volume = Math.min(1, Math.max(0, volume));
		if (volume > 0) this.#video.muted = false;
	}

	setMuted(muted: boolean): void {
		if (this.#video !== undefined) this.#video.muted = muted;
	}

	/** Switches to `variant` (one of `qualities`), keeping the position. */
	setQuality(variant: PlayableVariant): void {
		this.#session?.engine?.setQuality(variant);
	}

	/** The audio language the user picked in the audio menu, if any. */
	get audioLanguage(): string | undefined {
		return this.#audioLanguage;
	}

	/**
	 * Plays the stream of the provider `name` (a playable one, which plays `language`) from here,
	 * or asks the room to, on its track in `language`; streams playing `language` come first from
	 * now on. A version of Vega's makes its audio the one picked for Vega too.
	 */
	switchToLanguage(name: string, language: string): void {
		const state = this.#providers.find((provider) => provider.name === name);
		if (state?.status !== 'playable') return;
		this.#audioLanguage = language;
		this.#languageProvider = name;
		this.#languageMedia = this.#media;
		if (state.audio !== undefined) this.#audio = state.audio;
		if (name !== this.#stream?.provider) this.#switchTo(name);
	}

	/**
	 * Plays the stream of the provider `name` (a playable one) from here on its quality `url` (one
	 * of its variants' media playlists), or asks the room to switch to it.
	 */
	switchToQuality(name: string, url: string): void {
		const state = this.#providers.find((provider) => provider.name === name);
		if (state?.status !== 'playable' || name === this.#stream?.provider) return;
		this.#wantedQuality = { provider: name, url };
		this.#switchTo(name);
	}

	/** Switches to the audio track `id` (one of `audioTracks`), in `language` when it names one. */
	setAudioTrack(id: number, language?: string): void {
		if (language !== undefined) {
			this.#audioLanguage = language;
			this.#languageProvider = this.#stream?.provider;
			this.#languageMedia = this.#media;
		}
		this.#session?.engine?.setAudioTrack(id);
	}

	/**
	 * Plays the stream of the provider shown as `shown` (the provider menu's entry: for Vega, its
	 * version in the audio picked) from here, or asks the room to.
	 */
	switchProvider(shown: string): void {
		const version = versionToPlay(this.#providers, shown, this.#audio);
		if (version === undefined) return;
		if (this.#stream !== undefined && shownProvider(version) === this.#shownPlaying()) return;
		this.#switchTo(version.name);
	}

	/**
	 * Plays the version in `audio` of the provider playing (one of `audioVersions`), from here, or
	 * asks the room to; its versions in `audio` play first from now on.
	 */
	switchAudio(audio: StreamAudio): void {
		this.#audio = audio;
		this.#audioLanguage = STREAM_AUDIO_LANGUAGES[audio];
		const version = this.audioVersions.find((each) => each.audio === audio);
		this.#languageProvider = version?.name;
		this.#languageMedia = this.#media;
		if (version !== undefined && version.name !== this.#stream?.provider) {
			this.#switchTo(version.name);
		}
	}

	/** The name the provider playing shows under. */
	#shownPlaying(): string | undefined {
		const playing = this.#providers.find(({ name }) => name === this.#stream?.provider);
		return playing === undefined ? this.#stream?.provider : shownProvider(playing);
	}

	/** Plays the stream of the provider `name` from here, or asks the room to. */
	#switchTo(name: string): void {
		if (this.#route === undefined) this.applyProvider(name);
		else this.#route.switchProvider(name);
	}

	/**
	 * Plays the stream of the provider `name` (a `playable` one of `providers`) from here, whoever
	 * asked; whether it could (the provider has a stream this device plays).
	 */
	applyProvider(name: string): boolean {
		const session = this.#session;
		const state = this.#providers.find((provider) => provider.name === name);
		const wanted = this.#wantedQuality;
		this.#wantedQuality = undefined;
		if (session === undefined || state?.status !== 'playable') return false;
		if (this.#stream?.provider === name) return true;
		session.failed.delete(name);
		const start =
			wanted?.provider === name
				? state.stream.variants.find(({ url }) => url === wanted.url)
				: undefined;
		const stream = start === undefined ? state.stream : { ...state.stream, startVariant: start };
		this.#startStream(session, stream, this.#position, 'chosen');
		return true;
	}

	/** Whether the stream of the provider `name` failed to play here, for the video open. */
	providerFailed(name: string): boolean {
		return this.#session?.failed.has(name) ?? false;
	}

	/** Looks the streams up and starts the first; skip times and subtitles come alongside. */
	async #start(session: PlayerSession, startPosition: Seconds): Promise<void> {
		this.#services ??= this.#loadServices();
		const services = await this.#services;
		if (session !== this.#session) return;
		session.services = services;
		this.#connectWindow(services);
		const { media, controller } = session;
		void services.fetchSkipSegments(media, controller.signal).then((result) => {
			if (session === this.#session && result.ok) this.#skipSegments = result.value;
		});
		void services.fetchListedSubtitles(media, controller.signal).then((result) => {
			if (session !== this.#session || !result.ok) return;
			this.#listedSubtitles = result.value;
			this.#emit({ type: 'subtitlesListed' });
		});
		const source = await services.lookUp(
			media,
			session.hints,
			controller.signal,
			this.#settingLanguage
		);
		if (session !== this.#session) return;
		if (!source.ok) {
			this.#fail(source.error);
			return;
		}
		session.source = source.value;
		this.#providers = source.value.providers;
		session.stopListening = source.value.subscribe(() => {
			if (session !== this.#session) return;
			this.#providers = source.value.providers;
			this.#followVariants(session);
			this.#emit({ type: 'providersChanged' });
		});
		await this.#playNext(session, startPosition, 'first');
	}

	/**
	 * Hands the engine the variants of the stream playing checked since it started (probed in the
	 * background by the lookup), so the quality menu lists them.
	 */
	#followVariants(session: PlayerSession): void {
		const playing = this.#stream;
		const state = this.#providers.find((provider) => provider.name === playing?.provider);
		if (state?.status !== 'playable' || state.stream.playlistUrl !== playing?.playlistUrl) return;
		session.engine?.setVariants(state.stream.variants);
	}

	/** Starts the best stream not yet failed, once the early-start rule allows. */
	async #playNext(
		session: PlayerSession,
		position: Seconds,
		reason: StreamStartReason
	): Promise<void> {
		if (session.source === undefined) return;
		const picked = await session.source.pick(
			session.failed,
			this.#audio,
			this.#audioLanguage,
			this.#languageProvider
		);
		if (session !== this.#session) return;
		if (!picked.ok) {
			if (picked.error.kind !== 'aborted') this.#fail(picked.error);
			return;
		}
		this.#startStream(session, picked.value, position, reason);
	}

	/** Plays `stream` from `position`, replacing the stream playing. */
	#startStream(
		session: PlayerSession,
		stream: PlayableStream,
		position: Seconds,
		reason: StreamStartReason
	): void {
		const video = this.#video;
		const services = session.services;
		if (video === undefined || services === undefined) {
			session.waiting = () => {
				session.waiting = undefined;
				this.#startStream(session, stream, position, reason);
			};
			return;
		}
		const keepPaused = !this.#startsPlaying(session, reason === 'first');
		session.pausedBySystem = false;
		session.engine?.destroy();
		this.#pauses.reset();
		// The element is empty until the new stream's first frame: hide it, so the engine's own
		// placeholder (the "video" logo) never shows over the loading screen.
		this.#pictureShown = false;
		this.#replacingSource = true;
		this.#stream = stream;
		this.#qualities = [];
		this.#quality = undefined;
		this.#audioTracks = [];
		this.#audioTrack = undefined;
		this.#ended = false;
		this.#position = position;
		session.engine = services.startEngine(
			video,
			stream,
			position,
			(event) => {
				if (session === this.#session) this.#onEngineEvent(stream, event);
			},
			this.#audioLanguage
		);
		this.#applySpeed(video);
		this.#status = 'playing';
		this.#emit({ type: 'streamStarted', provider: stream.provider, reason });
		if (!keepPaused) this.applyPlay();
	}

	#onEngineEvent(stream: PlayableStream, event: EngineEvent): void {
		if (stream !== this.#stream) return;
		switch (event.type) {
			case 'qualities':
				this.#qualities = event.options.map((option) => option.variant);
				this.#quality = event.current;
				return;
			case 'audioTracks':
				this.#audioTracks = event.tracks;
				this.#audioTrack = event.current;
				return;
			case 'recovered':
				this.#resumeAfterRecovery();
				return;
			case 'failed':
				this.#streamFailed();
				return;
			default: {
				const unhandled: never = event;
				throw new Error(`Unhandled engine event: ${String(unhandled)}`);
			}
		}
	}

	/**
	 * The engine rebuilt the media source: the element reloaded, paused without a `pause` event,
	 * back at its default speed and at 0. Playback goes on where it stood, at the video's speed,
	 * and plays again unless it was paused.
	 */
	#resumeAfterRecovery(): void {
		const video = this.#video;
		if (video === undefined) return;
		this.#pauses.reset();
		this.#replacingSource = true;
		this.#buffering = true;
		this.#applySpeed(video);
		// Before the metadata loads, this is where the element starts.
		video.currentTime = this.#position;
		if (!this.#paused) this.applyPlay();
	}

	/** The stream playing can't play: the next provider takes over from the same position. */
	#streamFailed(): void {
		const session = this.#session;
		const stream = this.#stream;
		if (session === undefined || stream === undefined || session.failed.has(stream.provider)) {
			return;
		}
		session.failed.add(stream.provider);
		// Tearing the engine down may pause the video: no pause of anyone's.
		this.#replacingSource = true;
		session.engine?.destroy();
		session.engine = undefined;
		this.#status = 'loading';
		void this.#playNext(session, this.#position, 'fallback');
	}

	/** Plays at the video's speed, which an element's reload keeps (`defaultPlaybackRate`). */
	#applySpeed(video: PlayerVideo): void {
		video.defaultPlaybackRate = this.#speed;
		video.playbackRate = this.#speed * this.#nudge;
	}

	#onPause(video: PlayerVideo): void {
		this.#paused = true;
		this.#releaseWakeLockNow();
		this.#updateWindow();
		if (this.#session === undefined) return;
		this.#emit({ type: 'paused' });
		const cause = this.#pauses.classify({
			ended: video.ended,
			replacingSource: this.#replacingSource
		});
		if (cause !== 'uncommanded') return;
		this.#pausedBySystem = true;
		this.#emit({ type: 'pausedBySystem' });
	}

	#fail(error: StreamsError): void {
		this.#status = 'failed';
		this.#error = error;
		this.#updateWindow();
		this.#emit({ type: 'failed', error });
	}

	/**
	 * Whether the next stream of `session` starts playing (`first`: its first, which plays unless
	 * the session starts paused and nothing played it since): not after a pause the system made
	 * meanwhile.
	 */
	#startsPlaying(session: PlayerSession, first: boolean): boolean {
		if (session.pausedBySystem) return false;
		return first ? !(session.startPaused && this.#paused) : !this.#paused;
	}

	/** Connects the element to the shell's picture-in-picture window, once. */
	#connectWindow(services: PlayerServices): void {
		const video = this.#video;
		if (video === undefined || this.#windowVideo !== undefined) return;
		this.#windowVideo = video;
		void services
			.connectPictureInPicture(video, (event) => {
				this.#onWindowEvent(event);
			})
			.then((connected) => {
				if (this.#windowVideo !== video) {
					connected?.disconnect();
					return;
				}
				this.#pictureInPictureWindow = connected;
				this.#updateWindow();
			});
	}

	/**
	 * Tells the window how the video plays: playing or not (nothing plays once every provider
	 * failed), and its buttons while one is open.
	 */
	#updateWindow(): void {
		const open = this.#session !== undefined;
		this.#pictureInPictureWindow?.update({
			playing: open && this.#status !== 'failed' && !this.#paused,
			controls: open ? this.#pictureInPictureControls : undefined
		});
	}

	#onWindowEvent(event: PictureInPictureEvent): void {
		switch (event.type) {
			case 'entered':
				this.#pictureInPicture = true;
				return;
			case 'left':
				this.#pictureInPicture = false;
				this.#emit({ type: 'leftPictureInPicture' });
				return;
			case 'stopped':
				this.#pauseAsSystem();
				return;
			case 'control':
				this.#pressed(event.control);
				return;
			default: {
				const unhandled: never = event;
				throw new Error(`Unhandled picture-in-picture event: ${String(unhandled)}`);
			}
		}
	}

	/**
	 * Pauses as the system would (as Chromium does when its picture-in-picture window closes): a
	 * pause the player didn't command, which in a room stays the participant's own, never a
	 * request.
	 */
	#pauseAsSystem(): void {
		const video = this.#video;
		const session = this.#session;
		if (video === undefined || session === undefined) return;
		if (!video.paused) {
			// Its `pause` event records it, even while the source is replaced (a stream started,
			// or the media source rebuilt, and playing before its first frames).
			this.#pauses.expectSystemPause();
			video.pause();
			return;
		}
		// No stream plays (the lookup, or the next provider's after one failed), so no `pause`
		// comes: the stream to come starts paused, unless it would have anyway.
		if (!this.#startsPlaying(session, this.#stream === undefined)) return;
		session.pausedBySystem = true;
		this.#paused = true;
		this.#pausedBySystem = true;
		this.#updateWindow();
		this.#emit({ type: 'paused' });
		this.#emit({ type: 'pausedBySystem' });
	}

	/** A button of the picture-in-picture window: the user's command, as from the controls. */
	#pressed(control: PictureInPictureControl): void {
		const seekStep = this.#pictureInPictureControls?.seekStep;
		switch (control) {
			case 'play':
				this.play();
				return;
			case 'pause':
				this.pause();
				return;
			case 'seekBackward':
				if (seekStep !== undefined) this.seekBy(seekStep * -1);
				return;
			case 'seekForward':
				if (seekStep !== undefined) this.seekBy(seekStep);
				return;
			case 'nextEpisode':
				this.#pictureInPictureControls?.nextEpisode?.play();
				return;
			default: {
				const unhandled: never = control;
				throw new Error(`Unhandled picture-in-picture control: ${String(unhandled)}`);
			}
		}
	}

	#holdWakeLock(): void {
		const services = this.#session?.services;
		if (services !== undefined) this.#releaseWakeLock ??= services.keepScreenAwake();
	}

	#releaseWakeLockNow(): void {
		this.#releaseWakeLock?.();
		this.#releaseWakeLock = undefined;
	}

	#setWaiting(waiting: boolean): void {
		if (this.#waiting === waiting) return;
		this.#waiting = waiting;
		this.#emit({ type: 'waitingChanged', waiting });
	}

	#emit(event: PlayerEvent): void {
		this.#listeners.emit(event);
	}
}

/** The end of the buffered range holding `position`, or `position` when none holds it. */
export function bufferedEndAt(
	buffered: Pick<TimeRanges, 'length' | 'start' | 'end'>,
	position: Seconds
): Seconds {
	for (let index = 0; index < buffered.length; index++) {
		if (buffered.start(index) <= position && position <= buffered.end(index)) {
			return finiteSeconds(buffered.end(index)) ?? position;
		}
	}
	return position;
}

/** The app's player, provided by the root layout to every page. */
export const [getPlayer, setPlayer] = createContext<PlayerState>();
