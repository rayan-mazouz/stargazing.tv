<!--
@component
Watch together in the app's frame: what went wrong last (over the player on its page, see
`RoomPlayerStatus`), and, while the user is in a room away from its player and from the
watch-together page (which shows it all), a bar with the room's code, who is in it, whether the
player in picture-in-picture couldn't load or play what the room plays (announced as it
happens), the way back to the player and to the room's page. Hidden with the rest of the frame
on the player's page.
-->
<script lang="ts">
	import { buttonVariants } from 'horizon-design';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { formatInteger } from '#lib/i18n/format.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getNowPlaying } from '#lib/player/now-playing.svelte.ts';
	import { getPlayer } from '#lib/player/player-state.svelte.ts';
	import { watchHref } from '#lib/player/watch-links.ts';
	import { getTogether } from './together.svelte.ts';
	import TogetherProblem from './TogetherProblem.svelte';

	const together = getTogether();
	const nowPlaying = getNowPlaying();
	const player = getPlayer();

	const room = $derived(together.room);
	const togetherHref = resolve('/together');
	const onTogetherPage = $derived(page.url.pathname.startsWith(togetherHref));
	/** The player in picture-in-picture couldn't load the room's movie or episode, or play it. */
	const roomMediaFailed = $derived(
		nowPlaying.switching?.error !== undefined || player.status === 'failed'
	);
</script>

{#if !nowPlaying.immersive}
	<!-- Spaced by margins on what isn't empty: the live region is there, empty, without a problem. -->
	<div class="flex flex-col px-4 *:not-empty:mt-2 sm:px-8">
		{#if !onTogetherPage && !nowPlaying.onPlayerPage}
			<!-- Always there away from the player and the room's page, so a problem is announced. -->
			<TogetherProblem />
		{/if}
		{#if room !== undefined && !nowPlaying.onPlayerPage && !onTogetherPage}
			<div
				class="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-border bg-surface px-4 py-2"
			>
				<div class="text-md">
					<p>
						{m.together_banner({
							code: room.displayCode,
							count: formatInteger(room.participants.length)
						})}
					</p>
					<p role="status" class="text-muted">
						{#if roomMediaFailed}{m.together_room_media_failed()}{/if}
					</p>
				</div>
				<div class="ms-auto flex flex-wrap gap-2">
					{#if room.media !== undefined}
						<a
							href={watchHref(room.media)}
							class={buttonVariants({ variant: 'primary', size: 'md' })}
						>
							{m.together_back_to_player()}
						</a>
					{/if}
					<a href={togetherHref} class={buttonVariants({ variant: 'tint', size: 'md' })}>
						{m.together_room_heading()}
					</a>
				</div>
			</div>
		{/if}
	</div>
{/if}
