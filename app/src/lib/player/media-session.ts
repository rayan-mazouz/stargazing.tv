/**
 * The Media Session (AGENTS.md, Player): what plays (title, episode, artwork) for the system's
 * media controls, the picture-in-picture window and media keys, and its handlers (play, pause,
 * seek, next episode), each a command of the player, so every action goes through the player
 * state class. Absent where the API is, which leaves the player working without it.
 * @module
 */

import { imageUrl } from '#lib/catalog/images.ts';
import type { Seconds } from '#lib/seconds.ts';
import type { WatchItem } from './watch-item.ts';

/** What the system's controls do. */
export interface MediaSessionActions {
	readonly play: () => void;
	readonly pause: () => void;
	readonly seekBy: (delta: number) => void;
	readonly seekTo: (position: number) => void;
	/** Plays the next episode, or `undefined` when there is none. */
	readonly nextEpisode: (() => void) | undefined;
}

function session(): MediaSession | undefined {
	return 'mediaSession' in navigator ? navigator.mediaSession : undefined;
}

/**
 * Shows `item` to the system, as `episodeLabel` names its episode (`undefined` for a movie),
 * with `seekStep` for the system's seek buttons. Returns the function that clears it all.
 */
export function connectMediaSession(
	item: WatchItem,
	episodeLabel: string | undefined,
	seekStep: Seconds,
	actions: MediaSessionActions
): () => void {
	const mediaSession = session();
	if (mediaSession === undefined) return () => undefined;
	const artwork =
		item.posterPath === undefined
			? []
			: [
					{ src: imageUrl(item.posterPath, 'poster', 'w342'), sizes: '342x513', type: 'image/jpeg' }
				];
	mediaSession.metadata = new MediaMetadata({
		title: episodeLabel ?? item.title.name,
		artist: episodeLabel === undefined ? '' : item.title.name,
		artwork
	});
	const { nextEpisode } = actions;
	const handlers: readonly (readonly [MediaSessionAction, MediaSessionActionHandler | null])[] = [
		[
			'play',
			() => {
				actions.play();
			}
		],
		[
			'pause',
			() => {
				actions.pause();
			}
		],
		[
			'seekbackward',
			(details) => {
				actions.seekBy(-(details.seekOffset ?? seekStep));
			}
		],
		[
			'seekforward',
			(details) => {
				actions.seekBy(details.seekOffset ?? seekStep);
			}
		],
		[
			'seekto',
			(details) => {
				if (details.seekTime !== undefined) actions.seekTo(details.seekTime);
			}
		],
		[
			'nexttrack',
			nextEpisode === undefined
				? null
				: () => {
						nextEpisode();
					}
		]
	];
	for (const [action, handler] of handlers) setHandler(mediaSession, action, handler);
	return () => {
		mediaSession.metadata = null;
		mediaSession.playbackState = 'none';
		for (const [action] of handlers) setHandler(mediaSession, action, null);
	};
}

/** Sets one handler; a browser that doesn't know the action refuses it, which changes nothing. */
function setHandler(
	mediaSession: MediaSession,
	action: MediaSessionAction,
	handler: MediaSessionActionHandler | null
): void {
	try {
		mediaSession.setActionHandler(action, handler);
	} catch {
		// An action this browser doesn't support.
	}
}

/** Tells the system where the video stands, for its seek bar. */
export function updateMediaSessionPosition(
	position: Seconds,
	duration: Seconds | undefined,
	speed: number,
	paused: boolean
): void {
	const mediaSession = session();
	if (mediaSession === undefined) return;
	mediaSession.playbackState = paused ? 'paused' : 'playing';
	if (duration === undefined || position > duration) return;
	try {
		mediaSession.setPositionState({ duration, position, playbackRate: speed });
	} catch {
		// A state the browser refuses (a duration still settling): the next update corrects it.
	}
}
