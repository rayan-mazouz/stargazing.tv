<!--
@component
The next-episode card (AGENTS.md, Player), in the picture's corner from the credits: the next
episode's still, number and name, the countdown when it counts down, "Play now", and a button that
closes it. Any input stops the countdown; the card stays.
-->
<script lang="ts">
	import { Button, IconButton } from 'horizon-design';
	import CloseIcon from '~icons/mingcute/close-line';
	import TmdbImage from '#lib/catalog/TmdbImage.svelte';
	import { m } from '#lib/i18n/messages/messages.js';
	import type { PlayerScreen } from './player-screen.svelte.ts';

	let { screen }: { screen: PlayerScreen } = $props();

	const next = $derived(screen.item?.next);
	const state = $derived(screen.nextCard.state);
</script>

{#if next !== undefined && state.kind === 'shown'}
	<section
		aria-labelledby="next-episode-heading"
		class="absolute right-4 bottom-32 flex w-80 max-w-[calc(100%-2rem)] flex-col gap-3 rounded-xl border border-border glass p-3 sm:right-8"
	>
		<div class="flex items-start justify-between gap-2">
			<h2 id="next-episode-heading" class="text-sm font-medium text-fg-2">
				{m.player_next_episode()}
			</h2>
			<IconButton
				label={m.action_close()}
				variant="ghost"
				size="lg"
				class="-m-1 size-12"
				onclick={() => {
					screen.nextCard.close();
				}}
			>
				<CloseIcon />
			</IconButton>
		</div>
		<div class="flex gap-3">
			<div class="hidden aspect-video w-28 shrink-0 overflow-hidden rounded-lg bg-sunken sm:block">
				<TmdbImage
					path={next.stillPath}
					kind="still"
					alt=""
					sizes="7rem"
					class="size-full object-cover"
				/>
			</div>
			<p class="min-w-0 text-md leading-snug font-semibold text-fg">
				{m.player_episode_label({
					season: String(next.seasonNumber),
					episode: String(next.episodeNumber),
					name: next.name
				})}
			</p>
		</div>
		<Button
			variant="primary"
			size="lg"
			class="min-h-12"
			onclick={() => {
				screen.nextCard.playNow();
			}}
		>
			{state.secondsLeft === undefined
				? m.player_play_now()
				: m.player_play_in({ seconds: String(state.secondsLeft) })}
		</Button>
	</section>
{/if}
