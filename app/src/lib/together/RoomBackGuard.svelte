<!--
@component
Leaving a room by going back (AGENTS.md, Android): in a room, the Back that would leave the
player's page or the app (Android's Back button or gesture, a remote's Back, Escape, a
controller's B; see `room-back.ts`) asks first. Confirming leaves the room, then goes back;
cancelling stays. Dialogs and menus over the player, fullscreen and cinema mode take Back before
it.
-->
<script lang="ts">
	import { AlertDialog } from 'horizon-design';
	import { getInput } from '#lib/input/input-controller.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getNowPlaying } from '#lib/player/now-playing.svelte.ts';
	import { backAsksFirst } from './room-back.ts';
	import { getTogether } from './together.svelte.ts';

	const input = getInput();
	const nowPlaying = getNowPlaying();
	const together = getTogether();

	let asking = $state(false);

	/** Takes Back while it would leave the player's page, or the app, in a room. */
	function guardBack(): () => void {
		return input.handle('back', () => {
			const asks = backAsksFirst({
				inRoom: together.room !== undefined,
				onPlayerPage: nowPlaying.onPlayerPage,
				leavesApp: input.backLeavesApp()
			});
			if (asks) asking = true;
			return asks;
		});
	}
</script>

<div class="contents" {@attach guardBack}>
	<AlertDialog
		title={m.together_leave_question()}
		description={m.together_leave_description()}
		cancelLabel={m.together_stay()}
		actionLabel={m.together_leave()}
		open={asking}
		onOpenChange={(details: { open: boolean }) => {
			asking = details.open;
		}}
		onAction={() => {
			together.leave();
			input.goBack();
		}}
	/>
</div>
