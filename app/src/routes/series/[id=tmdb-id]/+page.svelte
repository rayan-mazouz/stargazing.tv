<!--
@component
A series' page on its first season.
-->
<script lang="ts">
	import SeasonEpisodes from '#lib/title/SeasonEpisodes.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

{#if data.season !== undefined}
	<SeasonEpisodes series={data.series} season={data.season} />
{/if}
