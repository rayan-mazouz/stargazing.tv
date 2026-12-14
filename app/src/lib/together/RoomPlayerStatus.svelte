<!--
@component
The room's state over the player (AGENTS.md, Pauses the player didn't command): paused out of sync
with the room, with "Catch up"; the connection lost and coming back; or this participant playing
another provider than the room's, which failed here, so sync may be off. Once out of a room, what
went wrong (the room ended, refused this participant, or couldn't be created), with Dismiss: on
the player's page it shows here rather than in the app's frame, which the player's page covers.
Announced through a live region as it appears.
-->
<script lang="ts">
	import { Button } from 'horizon-design';
	import { systemClock } from '#lib/clock.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getNowPlaying } from '#lib/player/now-playing.svelte.ts';
	import { getPlayer } from '#lib/player/player-state.svelte.ts';
	import { providerLabel } from '#lib/player/provider-labels.ts';
	import { problemMessage } from './problem-message.ts';
	import { getTogether } from './together.svelte.ts';

	const together = getTogether();
	const nowPlaying = getNowPlaying();
	const player = getPlayer();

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
				{m.together_own_provider({
					provider: providerLabel(room.playback.ownProvider, player.providers)
				})}
			</p>
		{/if}
	{:else if together.problem !== undefined && nowPlaying.onPlayerPage}
		<div
			class="pointer-events-auto flex max-w-prose flex-wrap items-center gap-3 rounded-xl glass px-4 py-3 text-md text-on-art"
		>
			<span>{problemMessage(together.problem, systemClock.now())}</span>
			<Button
				variant="tint"
				size="md"
				onclick={() => {
					together.dismissProblem();
				}}
			>
				{m.action_dismiss()}
			</Button>
		</div>
	{/if}
</div>
