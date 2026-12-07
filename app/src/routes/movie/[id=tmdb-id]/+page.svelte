<!--
@component
A movie's page.
-->
<script lang="ts">
	import TitlePage from '#lib/title/TitlePage.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<TitlePage details={data.movie} catalog={data.services.catalog} />
