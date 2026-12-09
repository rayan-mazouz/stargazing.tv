<!--
@component
Leaving a room by going back (AGENTS.md, Android): in a room, the Back that would leave the
player's page (Android's Back button or gesture, a remote's Back, Escape, a controller's B) asks
first. Confirming leaves the room, then goes back; cancelling stays. Dialogs and menus over the
player, fullscreen and cinema mode take Back before it.
-->
<script lang="ts">
	import { AlertDialog } from 'horizon-design';
	import { getInput } from '#lib/input/input-controller.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getNowPlaying } from '#lib/player/now-playing.svelte.ts';
	import { getTogether } from './together.svelte.ts';

	const input = getInput();
	const nowPlaying = getNowPlaying();
	const together = getTogether();

	let asking = $state(false);

	/** Takes Back while it would leave the player's page in a room. */
	function guardBack(): () => void {
		return input.handle('back', () => {
			if (together.room === undefined || !nowPlaying.onPlayerPage) return false;
			asking = true;
			return true;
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
