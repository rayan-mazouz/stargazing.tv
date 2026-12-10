<!--
@component
Leaving a room by going back (AGENTS.md, Android): in a room, the Back that would leave the
player's page or the app (Android's Back button or gesture, a remote's Back, Escape, a
controller's B; see `room-back.ts`) asks first (`RoomLeaveDialog`, whose code loads the first
time it asks). Dialogs and menus over the player, fullscreen and cinema mode take Back before
it.
-->
<script lang="ts">
	import { getInput } from '#lib/input/input-controller.ts';
	import { getNowPlaying } from '#lib/player/now-playing.svelte.ts';
	import { backAsksFirst } from './room-back.ts';
	import { getTogether } from './together.svelte.ts';

	const input = getInput();
	const nowPlaying = getNowPlaying();
	const together = getTogether();

	let asking = $state(false);
	/** Whether it asked once: its dialog stays loaded from then on. */
	let asked = $state(false);

	/** Takes Back while it would leave the player's page, or the app, in a room. */
	function guardBack(): () => void {
		return input.handle('back', () => {
			const asks = backAsksFirst({
				inRoom: together.room !== undefined,
				onPlayerPage: nowPlaying.onPlayerPage,
				leavesApp: input.backLeavesApp()
			});
			if (asks) {
				asking = true;
				asked = true;
			}
			return asks;
		});
	}
</script>

<div class="contents" {@attach guardBack}>
	{#if asked}
		{#await import('./RoomLeaveDialog.svelte') then { default: RoomLeaveDialog }}
			<RoomLeaveDialog bind:open={asking} />
		{/await}
	{/if}
</div>
