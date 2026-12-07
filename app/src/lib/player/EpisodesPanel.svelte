<!--
@component
The episode list of the player (AGENTS.md, Player): the aired episodes of the season playing, the
one playing marked; choosing another plays it in its place.
-->
<script lang="ts">
	import { iconButtonVariants, Sheet } from 'horizon-design';
	import ListIcon from '~icons/mingcute/playlist-line';
	import TmdbImage from '#lib/catalog/TmdbImage.svelte';
	import { m } from '#lib/i18n/messages/messages.js';
	import type { PlayerScreen } from './player-screen.svelte.ts';
	import { episodeWatchHref } from './watch-links.ts';

	let { screen, triggerClass }: { screen: PlayerScreen; triggerClass: string } = $props();

	const item = $derived(screen.item);
</script>

<Sheet
	title={m.player_episodes()}
	closeLabel={m.action_close()}
	triggerLabel={m.player_episodes()}
	triggerClass={iconButtonVariants({ variant: 'ghost', size: 'lg', className: triggerClass })}
	side="right"
	frosted
	open={screen.panel === 'episodes'}
	onOpenChange={(details: { open: boolean }) => {
		screen.panel = details.open ? 'episodes' : undefined;
	}}
>
	{#snippet triggerIcon()}<ListIcon />{/snippet}
	{#if item !== undefined}
		<ol class="flex flex-col gap-2">
			{#each item.seasonEpisodes as episode (episode.episodeNumber)}
				{@const current = episode.episodeNumber === item.episode?.episodeNumber}
				<li>
					<button
						type="button"
						aria-current={current ? 'true' : undefined}
						class="flex w-full items-center gap-3 rounded-lg p-2 text-start hover:bg-hover focus-visible:outline-2 focus-visible:outline-primary aria-[current=true]:bg-primary-subtle"
						onclick={() => {
							screen.playEpisode(
								episodeWatchHref(episode.seriesId, episode.seasonNumber, episode.episodeNumber)
							);
						}}
					>
						<span class="aspect-video w-24 shrink-0 overflow-hidden rounded-md bg-sunken">
							<TmdbImage
								path={episode.stillPath}
								kind="still"
								alt=""
								sizes="6rem"
								class="size-full object-cover"
							/>
						</span>
						<span class="flex min-w-0 flex-col">
							<span class="text-sm text-muted">
								{m.episode_number({ number: String(episode.episodeNumber) })}
							</span>
							<span class="line-clamp-2 text-md font-medium">{episode.name}</span>
						</span>
					</button>
				</li>
			{/each}
		</ol>
	{/if}
</Sheet>
