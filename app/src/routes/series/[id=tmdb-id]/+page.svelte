<!--
@component
A series' page on its first season that has episodes to show, or on its list of seasons alone.
-->
<script lang="ts">
	import SeasonEpisodes from '#lib/title/SeasonEpisodes.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

{#if data.series.seasons.length > 0 || data.series.specials !== undefined}
	<SeasonEpisodes series={data.series} season={data.season} />
{/if}
