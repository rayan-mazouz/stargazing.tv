/**
 * When installing an Android update interrupts nothing (Android's installation stops the app):
 * never while a watch-together room is open, whose participant it would drop; in front, only while
 * no video is open (the player idle, or failed); a paused video allows it only once the app is in
 * the background, where nobody is about to press play. Pure, so the rule is tested alone; the root
 * layout reads it from the player, the room and the page's visibility.
 * @module
 */

import type { PlayerStatus } from '#lib/player/player-state.svelte.ts';

/** What the rule reads of the player. */
export interface PlayerActivity {
	readonly status: PlayerStatus;
	readonly paused: boolean;
}

/**
 * What the rule reads of the app: the player, whether a room is open (or being created or
 * joined), whether the page is hidden.
 */
export interface AppActivity {
	readonly player: PlayerActivity;
	readonly roomOpen: boolean;
	readonly hidden: boolean;
}

/** Whether installing an update now interrupts nothing. */
export function mayInstallUpdate({ player, roomOpen, hidden }: AppActivity): boolean {
	if (roomOpen) return false;
	switch (player.status) {
		case 'idle':
		case 'failed':
			return true;
		case 'loading':
			return false;
		case 'playing':
			return hidden && player.paused;
		default: {
			const unknown: never = player.status;
			return unknown;
		}
	}
}
