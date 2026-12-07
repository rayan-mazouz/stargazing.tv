<!--
@component
A series' page on one of its seasons.
-->
<script lang="ts">
	import SeasonEpisodes from '#lib/title/SeasonEpisodes.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<SeasonEpisodes series={data.series} season={data.season} />
