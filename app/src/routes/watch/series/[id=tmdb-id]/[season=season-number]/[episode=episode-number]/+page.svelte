<!--
@component
The player's page of an episode: the root layout's player plays it above.
-->
<script lang="ts">
	import WatchPage from '#lib/player/WatchPage.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<WatchPage watch={data.watch} />
