/**
 * When installing an Android update interrupts nothing (Android's installation stops the app): in
 * front, only while no video is open (the player idle, or failed); a paused video allows it only
 * once the app is in the background, where nobody is about to press play. Watch together (M10)
 * adds an open room. Pure, so the rule is tested alone; the root layout reads it from the player
 * and the page's visibility.
 * @module
 */

import type { PlayerStatus } from '#lib/player/player-state.svelte.ts';

/** What the rule reads of the player. */
export interface PlayerActivity {
	readonly status: PlayerStatus;
	readonly paused: boolean;
}

/** Whether installing an update now interrupts nothing, for `player`, with the page `hidden` or not. */
export function mayInstallUpdate(player: PlayerActivity, hidden: boolean): boolean {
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
