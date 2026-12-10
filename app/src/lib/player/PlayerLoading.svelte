<!--
@component
What the player's page shows until the movie or episode's first frame, rather than a black
picture: its backdrop, dimmed, its name, and a spinner that says the stream is being looked for.
Part of the player's place in the root layout, so it shows at once, while the player's view still
loads; the controls draw over it.
-->
<script lang="ts">
	import { Spinner } from 'horizon-design';
	import TmdbImage from '#lib/catalog/TmdbImage.svelte';
	import { m } from '#lib/i18n/messages/messages.js';
	import type { WatchItem } from './watch-item.ts';

	let { item }: { item: WatchItem | undefined } = $props();
</script>

<div class="pointer-events-none absolute inset-0 overflow-hidden">
	{#if item !== undefined}
		<TmdbImage
			path={item.backdropPath}
			kind="backdrop"
			alt=""
			sizes="100vw"
			loading="eager"
			class="absolute inset-0 size-full object-cover opacity-35"
		/>
	{/if}
	<div class="relative flex size-full flex-col items-center justify-center gap-5 p-6 text-center">
		{#if item !== undefined}
			<p class="max-w-2xl text-2xl font-bold text-balance text-on-art sm:text-3xl">
				{item.title.name}
			</p>
		{/if}
		<Spinner size="xl" label={m.player_looking()} class="text-lg text-on-art" />
	</div>
</div>
