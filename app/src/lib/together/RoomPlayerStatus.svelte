<!--
@component
The room's state over the player (AGENTS.md, Pauses the player didn't command): paused out of sync
with the room, with "Catch up"; the connection lost and coming back; or this participant playing
another provider than the room's, which failed here, so sync may be off. Announced through a live
region as it appears.
-->
<script lang="ts">
	import { Button } from 'horizon-design';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getTogether } from './together.svelte.ts';

	const together = getTogether();

	const room = $derived(together.room);
</script>

<div
	role="status"
	class="pointer-events-none absolute inset-x-0 top-16 flex justify-center px-4 sm:top-24"
>
	{#if room !== undefined}
		{#if room.playback.localPause}
			<div
				class="pointer-events-auto flex flex-wrap items-center gap-3 rounded-xl glass px-4 py-3 text-md text-on-art"
			>
				<span>{m.together_local_pause()}</span>
				<Button
					variant="primary"
					size="md"
					onclick={() => {
						room.playback.catchUp();
					}}
				>
					{m.together_catch_up()}
				</Button>
			</div>
		{:else if room.status === 'reconnecting'}
			<p class="rounded-xl glass px-4 py-3 text-md text-on-art">
				{m.together_notice_reconnecting()}
			</p>
		{:else if room.playback.ownProvider !== undefined}
			<p class="rounded-xl glass px-4 py-3 text-md text-on-art">
				{m.together_own_provider({ provider: room.playback.ownProvider })}
			</p>
		{/if}
	{/if}
</div>
